"""Dealer Factory's bank prep on RunPod (cli.py speech-bank --endpoint) without GPU, network, Blob or keys.

The caller's job runs through the worker's real contract (services/moving-gpu-worker/prep.py): the pool tar the
caller packs is the one the worker extracts, the worker's answer is the one the caller verifies. Only the network
(presigned GET/PUT), the GPU builder, RunPod and the Node Blob helper are stubs. Run by runpod-bake.test.mjs.
"""
import asyncio
import hashlib
import io
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import types
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

REPO = Path(__file__).resolve().parents[4]
WORKER = REPO / "services" / "moving-gpu-worker"
sys.path.insert(0, str(WORKER / "tests"))
sys.path.insert(0, str(WORKER))
sys.path.insert(0, str(REPO / "services" / "studio-worker" / "dealer-factory"))
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:
        sys.modules["requests"] = types.ModuleType("requests")

import prep as worker_prep  # noqa: E402
from test_contracts import H, make_bank  # noqa: E402
from dealer_factory import bank_runpod as br  # noqa: E402
from dealer_factory import speech_series as ss  # noqa: E402
from dealer_factory.runpod_bake import read_bank  # noqa: E402

DEALER = "dragan"
STORE = "abcdefghij123456"


def put_url(pathname):
    return "https://vercel.com/api/blob/?" + urlencode({
        "pathname": pathname, "vercel-blob-add-random-suffix": "false", "vercel-blob-allow-overwrite": "false",
        "vercel-blob-delegation": "d", "vercel-blob-signature": "s"})


def make_pool(root):
    """A CPU pool (status pool-only) whose source set is the one in test_contracts.make_bank's prepared bank."""
    archive, receipt_path, _ = make_bank(root)
    pool = root / "pool"
    (pool / DEALER).mkdir(parents=True)
    with tarfile.open(archive) as tar:
        for name in br.POOL_FILES:
            (pool / DEALER / name).write_bytes(tar.extractfile(f"{DEALER}/{name}").read())
    prepared = json.loads(receipt_path.read_text())
    receipt = {"status": "pool-only", "dealerId": DEALER, "workerAvatar": DEALER,
               "sourceSetSha256": prepared["sourceSetSha256"], "clips": 1, "poolFrames": 2, "visualApproval": False,
               "files": {name: prepared["files"][name] for name in br.POOL_FILES}}
    (pool / "bank-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    return pool, archive, receipt_path


class FakeStore:
    """Stands in for both the presigned URLs (worker side) and moving_bank_blob.mjs (caller side)."""

    def __init__(self, root):
        self.root, self.objects, self.calls = root, {}, []

    # caller side ----------------------------------------------------------
    def check(self):
        pass

    def call(self, command, payload):
        self.calls.append(command)
        if command == "stage":
            data = Path(payload["poolTar"]).read_bytes()
            assert hashlib.sha256(data).hexdigest() == payload["poolSha256"]
            folder = f"croupier/media/dealers/{payload['dealerId']}/runtime/moving-bank-prep/u/"
            self.objects["input"] = data
            return {"ok": True, "staged": {"input": f"croupier/media/dealers/{DEALER}/runtime/moving-bank-input/u/p.tar",
                                           "archive": folder + "archive.bin", "receipt": folder + "receipt.json"},
                    "pool": {"url": f"https://{STORE}.private.blob.vercel-storage.com/x/p.tar?vercel-blob-signature=s",
                             "sha256": payload["poolSha256"], "bytes": payload["poolBytes"]},
                    "upload": {"storeId": STORE,
                               "archive": {"url": put_url(folder + "archive.bin"), "pathname": folder + "archive.bin",
                                           "contentType": "application/octet-stream"},
                               "receipt": {"url": put_url(folder + "receipt.json"), "pathname": folder + "receipt.json",
                                           "contentType": "application/json"}}}
        if command == "finish":
            archive, receipt = self.objects[payload["staged"]["archive"]], self.objects[payload["staged"]["receipt"]]
            assert hashlib.sha256(archive).hexdigest() == payload["archiveSha256"] and len(archive) == payload["archiveBytes"]
            assert hashlib.sha256(receipt).hexdigest() == payload["receiptSha256"]
            out = Path(payload["localDir"])
            out.mkdir()
            (out / f"{DEALER}.tar").write_bytes(archive)
            (out / "bank-receipt.json").write_bytes(receipt)
            record = {"provider": "vercel-blob", "pathname": f"croupier/media/dealers/{DEALER}/runtime/moving-bank/f/m.json",
                      "contentType": "application/json", "size": 10, "sha256": "e" * 64}
            return {"ok": True, "record": record, "bankHash": payload["archiveSha256"],
                    "receiptSha256": payload["receiptSha256"], "manifestSha256": "e" * 64, "folder": "f/", "frames": 2,
                    "bytes": len(archive)}
        if command == "cleanup":
            return {"ok": True, "deleted": len(payload["pathnames"])}
        raise AssertionError(command)

    # worker side ----------------------------------------------------------
    def fetch(self, url, destination, sha256, size):
        Path(destination).write_bytes(self.objects["input"])

    def put(self, target, store_id, path):
        self.objects[target["pathname"]] = Path(path).read_bytes()


class WorkerEndpoint:
    """RunPodEndpoint.prep, but the job runs in the worker's own prep.run (builder and network stubbed)."""

    endpoint = "ep-1"

    def __init__(self, store, prepared_archive, prepared_receipt, tamper=None):
        self.store, self.archive, self.receipt, self.tamper, self.jobs = store, prepared_archive, prepared_receipt, tamper, []

    def check(self):
        return "RunPod-endpoint ep-1"

    def prep(self, job, key, known_job_id=None):
        self.jobs.append(json.loads(json.dumps(job)))

        async def builder(pool_dir, receipt_sha, output_dir):
            output_dir.mkdir()
            shutil.copyfile(self.archive, output_dir / f"{DEALER}.tar")
            receipt = json.loads(self.receipt.read_text())
            receipt["inputReceiptSha256"] = receipt_sha
            (output_dir / "bank-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")

        with patch.object(worker_prep, "verify_release", return_value=H), \
                patch.object(worker_prep, "verify_models", return_value=1):
            output = asyncio.run(worker_prep.run({"id": "job-1", "input": job}, fetch=self.store.fetch,
                                                 put=self.store.put, builder=builder))
        if self.tamper:
            self.tamper(output)
        return "job-1", output, {"executionTime": 1}


class BankOnRunPod(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.pool, self.archive, self.prepared_receipt = make_pool(self.root)
        self.store = FakeStore(self.root)
        self.journal = ss.Journal(self.root / "bank_journal.jsonl")
        self.target = self.root / "speech-bank" / DEALER

    def tearDown(self):
        self.temporary.cleanup()

    def preparer(self, pay=True, tamper=None):
        self.endpoint = WorkerEndpoint(self.store, self.archive, self.prepared_receipt, tamper)
        return br.RunPodBankPrep(endpoint=self.endpoint, blob=self.store, journal=self.journal, release_sha256=H,
                                 admin_id=DEALER, work=self.root / "work", pay_runpod=pay, log=lambda _m: None)

    def test_pool_job_worker_and_caller_agree_end_to_end(self):
        receipt_sha = hashlib.sha256((self.pool / "bank-receipt.json").read_bytes()).hexdigest()
        self.preparer().prep(self.pool, receipt_sha, self.target)
        bank = read_bank(self.target)  # what speech-series reads afterwards
        self.assertEqual(bank["receipt"]["inputReceiptSha256"], receipt_sha)
        self.assertEqual(self.store.calls, ["stage", "finish"])
        job = self.endpoint.jobs[0]
        self.assertEqual(job["binding"]["poolReceiptSha256"], receipt_sha)
        self.assertEqual(job["op"], "prep")
        record = json.loads((self.target / br.RECORD_NAME).read_text())
        self.assertEqual(record["bankHash"], bank["receipt"]["avatarSha256"])
        self.assertEqual(list(record["env"]["CROUPIER_MOVING_SPEECH_BANK_RECORDS"]), [DEALER])
        self.assertEqual(self.journal.last(ss.PREP_STEP, DEALER, "-")["status"], "complete")
        state = (self.root / "work" / "prep-state.json")
        self.assertFalse(state.exists())

    def test_pool_tar_is_deterministic_and_exactly_what_the_worker_accepts(self):
        first = br.pack_pool(self.pool, self.root / "a.tar")
        second = br.pack_pool(self.pool, self.root / "b.tar")
        self.assertEqual(first[:2], second[:2])
        with tarfile.open(self.root / "a.tar") as tar:
            self.assertEqual(sorted(m.name for m in tar.getmembers()),
                             sorted(["bank-receipt.json", *(f"{DEALER}/{n}" for n in br.POOL_FILES)]))
        binding = {"workerAvatar": DEALER, "dealerId": DEALER, "sourceSetSha256": first[2]["sourceSetSha256"],
                   "poolReceiptSha256": hashlib.sha256((self.pool / "bank-receipt.json").read_bytes()).hexdigest()}
        worker_prep.extract_pool(self.root / "a.tar", self.root / "x", binding)

    def test_without_pay_flag_nothing_is_written_or_sent(self):
        receipt_sha = hashlib.sha256((self.pool / "bank-receipt.json").read_bytes()).hexdigest()
        with self.assertRaises(br.PlanOnly):
            self.preparer(pay=False).prep(self.pool, receipt_sha, self.target)
        self.assertEqual((self.store.calls, self.endpoint.jobs), ([], []))

    def test_an_uncertain_earlier_job_is_never_resent(self):
        self.journal.write(step=ss.PREP_STEP, line=DEALER, language="-", status="uncertain", reason="ReadTimeout")
        with self.assertRaises(ss.UncertainCall):
            self.preparer().prep(self.pool, "0" * 64, self.target)
        self.assertEqual(self.store.calls, [])

    def test_a_tampered_answer_writes_no_manifest(self):
        def tamper(output):
            output["attestation"]["avatarSha256"] = "f" * 64
        receipt_sha = hashlib.sha256((self.pool / "bank-receipt.json").read_bytes()).hexdigest()
        with self.assertRaises(ValueError):
            self.preparer(tamper=tamper).prep(self.pool, receipt_sha, self.target)
        self.assertNotIn("finish", self.store.calls)
        self.assertFalse((self.target / br.RECORD_NAME).exists())


class Http:
    def __init__(self):
        self.posts = []

    def post(self, url, json=None, **kwargs):
        self.posts.append((url, json))
        return types.SimpleNamespace(status_code=200, ok=True, json=lambda: {"id": "job-9"})

    def get(self, url, **kwargs):
        return types.SimpleNamespace(ok=True, json=lambda: {"status": "COMPLETED", "output": {"status": "complete"}})


class EndpointPrep(unittest.TestCase):
    def test_prep_job_carries_its_own_execution_timeout_and_is_journaled(self):
        with tempfile.TemporaryDirectory() as directory:
            journal = ss.Journal(Path(directory) / "j.jsonl")
            http = Http()
            endpoint = ss.RunPodEndpoint("ep-1", "rp-key", journal, http=http, poll_seconds=0)
            job_id, output, _ = endpoint.prep({"ttlSeconds": 900, "binding": {"requestId": "r-1"}}, DEALER)
            self.assertEqual((job_id, output), ("job-9", {"status": "complete"}))
            url, body = http.posts[0]
            self.assertTrue(url.endswith("/ep-1/run"))
            self.assertEqual(body["policy"]["executionTimeout"], 1020 * 1000)
            self.assertEqual([r["status"] for r in journal.rows()], ["submitting", "submitted"])
            self.assertEqual(journal.last(ss.PREP_STEP, DEALER, "-")["jobId"], "job-9")


if __name__ == "__main__":
    unittest.main()
