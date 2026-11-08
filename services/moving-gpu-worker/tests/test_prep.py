"""Bank preparation (op "prep") on CPU: no GPU, network, Blob or RunPod.

The builder is stubbed with a bank shaped like the real one (test_contracts.make_bank), so the
worker's own checks run for real: job contract, presigned URL scope, pool archive members,
receipt binding, the renderer's verify_bank on the output and the upload order.
"""
import asyncio
import base64
import copy
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import socket
import sys
import tarfile
import tempfile
import threading
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import prep
import serverless
from contracts import digest
from test_contracts import H, make_bank

STORE = "abcdefghij123456"
DEALER = "dragan"
POOL_URL = (f"https://{STORE.lower()}.private.blob.vercel-storage.com/croupier/media/dealers/{DEALER}/runtime/"
            "moving-bank-input/u/pool.tar?vercel-blob-delegation=d&vercel-blob-signature=s")


def put_url(pathname, **extra):
    query = {"pathname": pathname, "vercel-blob-add-random-suffix": "false",
             "vercel-blob-allow-overwrite": "false", "vercel-blob-delegation": "d", "vercel-blob-signature": "s",
             **extra}
    from urllib.parse import urlencode
    return "https://vercel.com/api/blob/?" + urlencode(query)


def pool_tar(root, source_set, *, extra=None, avatar=DEALER):
    """A CPU pool as Dealer Factory packs it: bank-receipt.json + <avatar>/{pool.mp4,takes.json,sources.json}."""
    files = {f"{avatar}/pool.mp4": b"pool", f"{avatar}/takes.json": b"{}", f"{avatar}/sources.json": b"{}"}
    receipt = {"status": "pool-only", "dealerId": DEALER, "workerAvatar": avatar, "sourceSetSha256": source_set,
               "clips": 1, "poolFrames": 2, "visualApproval": False,
               "files": {name.split("/", 1)[1]: hashlib.sha256(v).hexdigest() for name, v in files.items()}}
    files["bank-receipt.json"] = json.dumps(receipt).encode()
    files.update(extra or {})
    path = root / "pool.tar"
    with tarfile.open(path, "w") as tar:
        for name, value in files.items():
            member = tarfile.TarInfo(name)
            member.size = len(value)
            tar.addfile(member, io.BytesIO(value))
    return path, hashlib.sha256(files["bank-receipt.json"]).hexdigest()


class PrepJob(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / "bank").mkdir()
        self.bank_archive, self.bank_receipt, expected = make_bank(self.root / "bank")
        self.source_set = expected["sourceSetSha256"]
        self.pool, self.pool_receipt_sha = pool_tar(self.root, self.source_set)
        self.uploads = []

    def tearDown(self):
        self.temp.cleanup()

    def job_input(self, **changes):
        folder = f"croupier/media/dealers/{DEALER}/runtime/moving-bank-prep/u/"
        value = {"schemaVersion": 1, "op": "prep", "ttlSeconds": 900,
                 "binding": {"schemaVersion": 1, "releaseSha256": H, "dealerId": DEALER, "workerAvatar": DEALER,
                             "sourceSetSha256": self.source_set, "poolReceiptSha256": self.pool_receipt_sha,
                             "requestId": "dragan-prep-1"},
                 "pool": {"url": POOL_URL, "sha256": digest(self.pool), "bytes": self.pool.stat().st_size},
                 "upload": {"storeId": STORE,
                            "archive": {"url": put_url(folder + "archive.bin"), "pathname": folder + "archive.bin",
                                        "contentType": "application/octet-stream"},
                            "receipt": {"url": put_url(folder + "receipt.json"), "pathname": folder + "receipt.json",
                                        "contentType": "application/json"}}}
        value.update(changes)
        return value

    def fetch(self, url, destination, sha256, size, *, abort=None):
        self.assertIsInstance(abort, prep.Abort)
        self.assertEqual(url, POOL_URL)
        shutil.copyfile(self.pool, destination)
        if digest(destination) != sha256 or Path(destination).stat().st_size != size:
            raise ValueError("prep_pool_bytes_changed")

    def put(self, target, store_id, path, *, abort=None):
        self.assertIsInstance(abort, prep.Abort)
        self.assertEqual(store_id, STORE)
        self.uploads.append((target["pathname"], Path(path).read_bytes()))

    def builder_writing(self, mutate_receipt=None):
        async def builder(pool_dir, receipt_sha, output_dir):
            # The real builder copies the verified pool and adds the prepared files; here a ready bank stands in.
            self.assertEqual(receipt_sha, self.pool_receipt_sha)
            self.assertTrue((pool_dir / "bank-receipt.json").is_file())
            self.assertTrue((pool_dir / DEALER / "pool.mp4").is_file())
            output_dir.mkdir()
            shutil.copyfile(self.bank_archive, output_dir / f"{DEALER}.tar")
            receipt = json.loads(self.bank_receipt.read_text())
            receipt["inputReceiptSha256"] = receipt_sha
            if mutate_receipt:
                mutate_receipt(receipt)
            (output_dir / "bank-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
        return builder

    async def run_job(self, job_input=None, builder=None, job_id="runpod-job-1"):
        with patch.object(prep, "verify_release", return_value=H), patch.object(prep, "verify_models", return_value=1):
            return await prep.run({"id": job_id, "input": job_input or self.job_input()},
                                  fetch=self.fetch, put=self.put, builder=builder or self.builder_writing())

    async def test_prepares_verifies_and_uploads_archive_then_receipt(self):
        result = await self.run_job()
        self.assertEqual(result["status"], "complete")
        self.assertEqual([name.rsplit("/", 1)[1] for name, _ in self.uploads], ["archive.bin", "receipt.json"])
        archive_bytes, receipt_bytes = self.uploads[0][1], self.uploads[1][1]
        receipt = json.loads(receipt_bytes)
        self.assertEqual(hashlib.sha256(archive_bytes).hexdigest(), receipt["avatarSha256"])
        self.assertEqual(base64.b64decode(result["receipt"]["base64"]), receipt_bytes)
        attestation = result["attestation"]
        self.assertEqual(attestation["jobId"], "runpod-job-1")
        self.assertEqual(attestation["avatarSha256"], receipt["avatarSha256"])
        self.assertEqual(attestation["bankReceiptSha256"], hashlib.sha256(receipt_bytes).hexdigest())
        self.assertEqual(attestation["archiveBytes"], len(archive_bytes))
        self.assertEqual(attestation["poolReceiptSha256"], self.pool_receipt_sha)
        self.assertEqual(result["uploads"]["receipt"]["bytes"], len(receipt_bytes))
        self.assertNotIn("url", json.dumps(result["uploads"]))

    async def test_contract_rejects_other_hosts_overwrite_and_foreign_paths(self):
        valid = self.job_input()
        folder = f"croupier/media/dealers/{DEALER}/runtime/x/"

        def with_upload(kind, **target):
            changed = copy.deepcopy(valid)
            changed["upload"][kind].update(target)
            return changed

        bad = [
            {**valid, "op": "bake"},
            {**valid, "ttlSeconds": 5},
            {**valid, "ttlSeconds": 3600},
            {**valid, "extra": 1},
            {**valid, "pool": {**valid["pool"], "url": POOL_URL.replace(".private.", ".public.")}},
            {**valid, "pool": {**valid["pool"], "url": POOL_URL.replace("https://", "http://")}},
            {**valid, "pool": {**valid["pool"], "url": POOL_URL.split("?")[0]}},
            {**valid, "pool": {**valid["pool"], "url": POOL_URL.replace(".com/", ".com:8443/")}},
            {**valid, "pool": {**valid["pool"], "bytes": 0}},
            with_upload("archive", url=put_url(folder + "a.bin", **{"vercel-blob-allow-overwrite": "true"}),
                        pathname=folder + "a.bin"),
            with_upload("archive", url=put_url(folder + "a.bin", **{"vercel-blob-add-random-suffix": "true"}),
                        pathname=folder + "a.bin"),
            with_upload("archive", url=put_url(folder + "a.bin").replace("vercel.com", "evil.example"),
                        pathname=folder + "a.bin"),
            with_upload("archive", url=put_url(folder + "a.bin"), pathname=folder + "b.bin"),
            with_upload("archive", url=put_url("croupier/media/dealers/other/runtime/a.bin"),
                        pathname="croupier/media/dealers/other/runtime/a.bin"),
            with_upload("archive", url=put_url(folder + "../a.bin"), pathname=folder + "../a.bin"),
            with_upload("archive", contentType="application/json"),
            with_upload("receipt", url=valid["upload"]["archive"]["url"], pathname=valid["upload"]["archive"]["pathname"]),
            {**valid, "upload": {**valid["upload"], "storeId": "store_with_underscore"}},
            {**valid, "binding": {**valid["binding"], "dealerId": "Dragan"}},
            {**valid, "binding": {**valid["binding"], "poolReceiptSha256": "x"}},
        ]
        for job_input in bad:
            with self.subTest(job_input=json.dumps(job_input)[:160]), self.assertRaises(ValueError):
                prep.validate_job(job_input, H, "job-1")
        with self.assertRaisesRegex(ValueError, "release_mismatch"):
            prep.validate_job({**valid, "binding": {**valid["binding"], "releaseSha256": "b" * 64}}, H, "job-1")
        prep.validate_job(valid, H, "job-1")

    async def test_pool_archive_must_hold_exactly_the_pool_files(self):
        for extra in ({"dragan/prep/latents.pt": b"pickle"}, {"../escape": b"x"}):
            with self.subTest(extra=list(extra)):
                self.pool, self.pool_receipt_sha = pool_tar(self.root, self.source_set, extra=extra)
                with self.assertRaisesRegex(ValueError, "invalid_prep_pool_archive"):
                    await self.run_job()
        self.assertEqual(self.uploads, [])

    async def test_pool_receipt_must_match_the_binding(self):
        job_input = self.job_input()
        job_input["binding"]["poolReceiptSha256"] = "c" * 64
        with self.assertRaisesRegex(ValueError, "prep_pool_receipt_mismatch"):
            await self.run_job(job_input)
        job_input = self.job_input()
        job_input["binding"]["sourceSetSha256"] = "d" * 64
        with self.assertRaisesRegex(ValueError, "prep_pool_receipt_mismatch"):
            await self.run_job(job_input)
        self.assertEqual(self.uploads, [])

    async def test_output_must_be_a_verified_prepared_bank_before_any_upload(self):
        mutations = [
            lambda r: r.update(status="pool-only"),
            lambda r: r.update(visualApproval=True),
            lambda r: r.update(inputReceiptSha256="e" * 64),
            lambda r: r.update(avatarSha256="f" * 64),
            lambda r: r["files"].update({"pool.mp4": "0" * 64}),
        ]
        for mutate in mutations:
            with self.subTest(), self.assertRaises(ValueError):
                await self.run_job(builder=self.builder_writing(mutate))
        self.assertEqual(self.uploads, [])

    async def test_failed_builder_uploads_nothing(self):
        async def builder(pool_dir, receipt_sha, output_dir):
            prep.fail("prep_builder_failed")
        with self.assertRaisesRegex(ValueError, "prep_builder_failed"):
            await self.run_job(builder=builder)
        self.assertEqual(self.uploads, [])

    async def test_builder_command_is_the_pinned_script_with_the_reviewed_renderer(self):
        captured = {}

        class Process:
            returncode = 0
            pid = 1

            async def wait(self):
                return 0

        async def exec_(*args, **kwargs):
            captured["args"], captured["kwargs"] = args, kwargs
            return Process()
        with patch.object(prep.asyncio, "create_subprocess_exec", exec_):
            await prep.run_builder(Path("/tmp/pool"), "a" * 64, Path("/tmp/out"))
        args = captured["args"]
        self.assertEqual(args[1:3], ("-I", str(prep.BUILDER)))
        self.assertIn("--prepare-with", args)
        self.assertEqual(args[args.index("--prepare-with") + 1], str(prep.ROOT / "vendor"))
        self.assertEqual(args[args.index("--expected-receipt-sha256") + 1], "a" * 64)
        self.assertTrue(captured["kwargs"]["start_new_session"])

    async def test_serverless_routes_prep_and_closes_a_retained_stream_engine(self):
        calls = []

        async def prep_run(job):
            calls.append(("prep", job["id"]))
            return {"status": "complete", "attestation": {}}

        async def close():
            calls.append(("close",))
        with patch.object(serverless.prep, "run", prep_run), patch.object(serverless._CACHE, "close", close):
            result = await serverless.handler({"id": "job-7", "input": {"op": "prep"}})
        self.assertEqual(calls, [("close",), ("prep", "job-7")])
        self.assertEqual(result["status"], "complete")

        async def failing(job):
            prep.fail("prep_upload_rejected")
        with patch.object(serverless.prep, "run", failing), patch.object(serverless._CACHE, "close", close):
            result = await serverless.handler({"id": "job-8", "input": {"op": "prep"}})
        self.assertEqual({k: v for k, v in result.items() if k != "diagnostics"},
                         {"status": "failed", "code": "prep_upload_rejected"})


class PrepTransfer(unittest.IsolatedAsyncioTestCase):
    @unittest.skipIf(sys.platform == "win32", "Windows wakes a blocked recv only on close; the worker image is Linux")
    async def test_a_timeout_stops_the_transfer_thread_before_it_returns(self):
        """asyncio.timeout around asyncio.to_thread would leave the thread reading; in_thread shuts the socket."""
        left, right = socket.socketpair()
        finished = threading.Event()

        def transfer(*, abort):
            abort.attach(types.SimpleNamespace(sock=left))
            try:
                while left.recv(1024):  # blocks: the peer never sends
                    pass
            finally:
                finished.set()
        try:
            with self.assertRaises(TimeoutError):
                async with asyncio.timeout(0.2):
                    await prep.in_thread(transfer)
            self.assertTrue(finished.is_set())
        finally:
            left.close()
            right.close()

    async def test_an_aborted_transfer_never_starts_after_the_abort(self):
        abort = prep.Abort()
        abort()
        with self.assertRaises(TimeoutError):
            abort.attach(types.SimpleNamespace(sock=None))

    def test_connections_send_in_one_mebibyte_blocks(self):
        connection = prep._connection(prep.urlsplit(POOL_URL))  # no abort: connects lazily, no network here
        self.assertEqual(connection.blocksize, 1 << 20)

    def test_the_put_names_its_size_up_front(self):
        sent = {}

        class Connection:
            sock = None

            def request(self, method, target, body=None, headers=None):
                sent.update(method=method, target=target, headers=headers, body=body.read())

            def getresponse(self):
                return types.SimpleNamespace(status=200, read=lambda _n: json.dumps({"pathname": "a/b.bin"}).encode())

            def close(self):
                pass
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "archive.tar"
            path.write_bytes(b"x" * 1234)
            with patch.object(prep, "_connection", lambda _url, _abort=None: Connection()):
                prep.http_put_file({"url": put_url("a/b.bin"), "pathname": "a/b.bin",
                                    "contentType": "application/octet-stream"}, STORE, path, abort=prep.Abort())
        self.assertEqual(sent["method"], "PUT")
        self.assertEqual((sent["headers"]["Content-Length"], sent["headers"]["x-content-length"]), ("1234", "1234"))
        self.assertEqual(len(sent["body"]), 1234)


class PrepReadme(unittest.TestCase):
    def test_the_readme_prep_example_is_a_complete_job(self):
        text = (ROOT / "README.md").read_text(encoding="utf-8")
        section = text[text.index("## Bankförberedelse"):]
        example = json.loads(re.search(r"```json\n(.*?)\n```", section, re.S).group(1))
        self.assertEqual(set(example), prep.JOB_KEYS)
        self.assertEqual(set(example["binding"]), prep.BINDING_KEYS)
        self.assertEqual(set(example["pool"]), {"url", "sha256", "bytes"})
        self.assertEqual(set(example["upload"]), prep.UPLOAD_KEYS)
        for kind in ("archive", "receipt"):
            self.assertEqual(set(example["upload"][kind]), prep.TARGET_KEYS)


class PrepSources(unittest.TestCase):
    def test_copied_builder_and_helper_match_their_lock_and_repo_originals(self):
        repo = ROOT.parents[1]
        for entry in json.loads((ROOT / "prep-sources.lock.json").read_text()):
            copied = ROOT / entry["file"]
            self.assertEqual(hashlib.sha256(copied.read_bytes()).hexdigest(), entry["sha256"], entry["file"])
            original = repo / entry["copiedFrom"]
            if original.is_file():  # Not in the image: only this directory is the build context.
                self.assertEqual(original.read_bytes().replace(b"\r\n", b"\n"), copied.read_bytes(), entry["file"])

    def test_prep_models_and_wheels_match_the_separate_prep_image(self):
        repo = ROOT.parents[1]
        prep_dir = repo / "services" / "moving-gpu-prep"
        if not prep_dir.is_dir():
            self.skipTest("only the worker directory is present")
        for ours, theirs in (("prep-models.lock.json", "models.lock.json"), ("prep-wheels.lock", "wheels.lock"),
                             ("prep-requirements.lock", "requirements.lock")):
            self.assertEqual((ROOT / ours).read_bytes().replace(b"\r\n", b"\n"),
                             (prep_dir / theirs).read_bytes().replace(b"\r\n", b"\n"), ours)

    def test_sealed_release_covers_the_prep_files(self):
        files = json.loads((ROOT / "release.json").read_text())["files"]
        for name in ("prep.py", "prep/build-moving-speech-bank.py", "vendor/preprocessing_mp.py",
                     "prep-wheels.lock", "prep-models.lock.json", "prep-sources.lock.json"):
            self.assertIn(name, files)


if __name__ == "__main__":
    unittest.main()
