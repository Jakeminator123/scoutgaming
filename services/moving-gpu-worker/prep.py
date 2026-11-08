"""Bank preparation for one dealer: CPU pool in, GPU-prepared bank out (job input ``op: "prep"``).

The caller (Dealer Factory, ``cli.py speech-bank --endpoint``) builds the CPU pool from the
dealer's Admin clips, uploads it to its private Blob store and sends three job-bound
capabilities: one presigned GET for exactly that pool archive and one presigned PUT each for
exactly one archive and one receipt pathname (no overwrite, no random suffix, fixed type and
size). The worker holds no Blob or provider key. It downloads and hash-checks the pool, runs the
pinned bank builder (prep/build-moving-speech-bank.py, the same code as the local prep image)
with the reviewed renderer in vendor/, verifies the result with the renderer's own bank check
and uploads the archive and receipt. The response carries the receipt bytes, so the caller
compares sha256 and size of both uploaded files before it writes any bank manifest.

No TTS, callback, registry write or general network access happens here.
"""
import asyncio
import base64
import contextlib
import hashlib
import http.client
import json
import os
from pathlib import Path, PurePosixPath
import re
import signal
import socket
import ssl
import sys
import tarfile
import tempfile
import threading
from urllib.parse import parse_qs, urlsplit
import diagnostics as diag
from contracts import IDENTITY, OPAQUE, digest, fail, identifier, read_json, sha, verify_bank, verify_release
from fetch_models import verify as verify_models

ROOT = Path(__file__).resolve().parent
OP = "prep"
BUILDER = ROOT / "prep" / "build-moving-speech-bank.py"
JOB_KEYS = {"schemaVersion", "op", "ttlSeconds", "binding", "pool", "upload"}
BINDING_KEYS = {"schemaVersion", "releaseSha256", "dealerId", "workerAvatar",
                "sourceSetSha256", "poolReceiptSha256", "requestId"}
UPLOAD_KEYS = {"storeId", "archive", "receipt"}
TARGET_KEYS = {"url", "pathname", "contentType"}
CONTENT_TYPES = {"archive": "application/octet-stream", "receipt": "application/json"}
MAX_TTL_SECONDS = 1800
MAX_POOL_BYTES = 1024 ** 3
MAX_ARCHIVE_BYTES = 1024 ** 3          # the same ceiling as bankDownload
MAX_RECEIPT_BYTES = 128 * 1024         # the engine's manifest limit for the receipt
IO_SECONDS = 30
SEND_BLOCK_BYTES = 1 << 20             # http.client sends a file body in blocks of this size (default 8 KiB)
POOL_FILES = ("pool.mp4", "takes.json", "sources.json")
POOL_HOST = re.compile(r"[a-z0-9]{1,64}\.private\.blob\.vercel-storage\.com")
STORE_ID = re.compile(r"[A-Za-z0-9]{1,64}")
UPLOAD_HOST, UPLOAD_PATH = "vercel.com", "/api/blob/"
BLOB_API_VERSION = "12"
FAILURE_CODES = frozenset({
    "invalid_prep_job", "invalid_prep_binding", "invalid_provider_job", "invalid_job_lifetime",
    "invalid_prep_pool", "invalid_prep_upload", "prep_pool_http_rejected", "prep_pool_length_mismatch",
    "prep_pool_bytes_changed", "invalid_prep_pool_archive", "prep_pool_receipt_mismatch",
    "prep_builder_failed", "prep_output_invalid", "prep_output_too_large", "prep_upload_rejected",
    "model_missing_or_changed", "model_hash_mismatch", "invalid_model_lock",
    "bank_not_prepared", "bank_bytes_changed", "bank_binding_mismatch", "invalid_bank_archive",
    "bank_file_changed", "bank_sources_changed", "bank_geometry_mismatch", "invalid_bank_file_hash",
    "bank_rest_mismatch", "bank_takes_mismatch", "bank_archive_too_large",
})


def requested(job_input):
    return isinstance(job_input, dict) and job_input.get("op") == OP


# ------------------------------------------------------------------ contract ---
def _plain_url(value):
    return (isinstance(value, str) and 1 <= len(value) <= 8192
            and not any(ord(c) < 33 or ord(c) > 126 for c in value))


def _dealer_pathname(value, dealer_id):
    path = PurePosixPath(value) if isinstance(value, str) else None
    return bool(path and 1 <= len(value) <= 512 and not path.is_absolute()
                and ".." not in path.parts and "\\" not in value and "//" not in value
                and value.startswith(f"croupier/media/dealers/{dealer_id}/runtime/")
                and re.fullmatch(r"[A-Za-z0-9._/-]+", value))


def validate_pool(pool):
    if (not isinstance(pool, dict) or set(pool) != {"url", "sha256", "bytes"} or not sha(pool["sha256"])
            or type(pool["bytes"]) is not int or not 0 < pool["bytes"] <= MAX_POOL_BYTES
            or not _plain_url(pool["url"])):
        fail("invalid_prep_pool")
    url = urlsplit(pool["url"])
    # Only a presigned read of the caller's private store: no other host, port or credentials.
    if (url.scheme != "https" or not url.hostname or not POOL_HOST.fullmatch(url.hostname)
            or url.port not in (None, 443) or url.username or url.password or url.fragment
            or not url.path.startswith("/") or "vercel-blob-signature" not in parse_qs(url.query)):
        fail("invalid_prep_pool")
    return pool


def validate_upload(upload, dealer_id):
    if not isinstance(upload, dict) or set(upload) != UPLOAD_KEYS or not identifier(upload["storeId"], STORE_ID):
        fail("invalid_prep_upload")
    pathnames = set()
    for kind in ("archive", "receipt"):
        target = upload[kind]
        if (not isinstance(target, dict) or set(target) != TARGET_KEYS
                or target["contentType"] != CONTENT_TYPES[kind] or not _plain_url(target["url"])
                or not _dealer_pathname(target["pathname"], dealer_id)):
            fail("invalid_prep_upload")
        url = urlsplit(target["url"])
        query = parse_qs(url.query, keep_blank_values=True)
        # A presigned control-plane PUT for exactly this pathname that can neither overwrite
        # an existing blob nor pick another name.
        if (url.scheme != "https" or url.hostname != UPLOAD_HOST or url.port not in (None, 443)
                or url.username or url.password or url.fragment or url.path != UPLOAD_PATH
                or query.get("pathname") != [target["pathname"]]
                or query.get("vercel-blob-allow-overwrite") != ["false"]
                or query.get("vercel-blob-add-random-suffix") != ["false"]
                or len(query.get("vercel-blob-signature", [])) != 1
                or len(query.get("vercel-blob-delegation", [])) != 1):
            fail("invalid_prep_upload")
        pathnames.add(target["pathname"])
    if len(pathnames) != 2:
        fail("invalid_prep_upload")
    return upload


def validate_job(job_input, release_sha, job_id):
    """Exact prep job → attestation base. No network, file or GPU is touched."""
    if not isinstance(job_input, dict) or set(job_input) != JOB_KEYS or job_input.get("op") != OP:
        fail("invalid_prep_job")
    if type(job_input["schemaVersion"]) is not int or job_input["schemaVersion"] != 1:
        fail("invalid_prep_job")
    binding = job_input["binding"]
    if not isinstance(binding, dict) or set(binding) != BINDING_KEYS:
        fail("invalid_prep_binding")
    if type(binding["schemaVersion"]) is not int or binding["schemaVersion"] != 1:
        fail("invalid_prep_binding")
    for name in ("releaseSha256", "sourceSetSha256", "poolReceiptSha256"):
        if not sha(binding[name]):
            fail("invalid_prep_binding")
    for name in ("dealerId", "workerAvatar"):
        if not identifier(binding[name], IDENTITY):
            fail("invalid_prep_binding")
    if not identifier(binding["requestId"], OPAQUE):
        fail("invalid_prep_binding")
    if binding["releaseSha256"] != release_sha:
        fail("release_mismatch")
    if not identifier(job_id, OPAQUE):
        fail("invalid_provider_job")
    if type(job_input["ttlSeconds"]) is not int or not 60 <= job_input["ttlSeconds"] <= MAX_TTL_SECONDS:
        fail("invalid_job_lifetime")
    validate_pool(job_input["pool"])
    validate_upload(job_input["upload"], binding["dealerId"])
    return {**binding, "jobId": job_id}


# ---------------------------------------------------------------------- HTTP ---
class Abort:
    """Stops a blocking transfer from the event loop: the job's timeout or cancel shuts the socket down, so the
    worker thread's next read or send fails at once and nothing is written after the job's directory is gone."""

    def __init__(self):
        self._lock = threading.Lock()
        self._connections = []
        self.aborted = False

    def attach(self, connection):
        with self._lock:
            self._connections.append(connection)
        self.check()

    def check(self):
        if self.aborted:
            raise TimeoutError("moving_worker_timeout")

    def __call__(self):
        with self._lock:
            self.aborted = True
            connections = list(self._connections)
        for connection in connections:
            sock = connection.sock
            if sock is not None:
                # The plain socket's shutdown: the file descriptor stops at once while the other thread may still
                # be inside SSL read/write (SSLSocket.shutdown would also drop its TLS object under that thread).
                with contextlib.suppress(OSError):
                    socket.socket.shutdown(sock, socket.SHUT_RDWR)


async def in_thread(call, *args):
    """``call(*args, abort=...)`` in a worker thread. On timeout or cancel its socket is shut down and the thread is
    awaited before the cancellation goes on: asyncio.timeout alone would leave the thread transferring."""
    abort = Abort()
    task = asyncio.ensure_future(asyncio.to_thread(call, *args, abort=abort))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        abort()
        with contextlib.suppress(BaseException):
            await task
        raise


def _connection(url, abort=None):
    # Default TLS verification; http.client never follows redirects or reads proxy settings.
    connection = http.client.HTTPSConnection(url.hostname, 443, timeout=IO_SECONDS,
                                             context=ssl.create_default_context(), blocksize=SEND_BLOCK_BYTES)
    if abort is not None:
        abort.attach(connection)
        connection.connect()
        abort.check()  # an abort during connect() found no socket to shut down
    return connection


def _target(url):
    return url.path + ("?" + url.query if url.query else "")


def http_get_to_file(url_text, destination, sha256, size, *, abort=None):
    """Stream exactly ``size`` verified bytes to a new file; anything else fails closed."""
    url = urlsplit(url_text)
    connection = _connection(url, abort)
    try:
        connection.request("GET", _target(url), headers={"Accept-Encoding": "identity"})
        response = connection.getresponse()
        length = response.getheader("Content-Length")
        if response.status != 200 or response.getheader("Content-Encoding") not in (None, "identity"):
            fail("prep_pool_http_rejected")
        if length is not None and (not length.isdigit() or int(length) != size):
            fail("prep_pool_length_mismatch")
        checksum, total = hashlib.sha256(), 0
        with Path(destination).open("xb") as output:
            while chunk := response.read(1024 * 1024):
                if abort is not None:
                    abort.check()
                total += len(chunk)
                if total > size:
                    fail("prep_pool_length_mismatch")
                checksum.update(chunk)
                output.write(chunk)
        if total != size:
            fail("prep_pool_length_mismatch")
        if checksum.hexdigest() != sha256:
            fail("prep_pool_bytes_changed")
    finally:
        connection.close()


def http_put_file(target, store_id, path, *, abort=None):
    """One presigned PUT of an exact local file; the store's answer must name the same pathname.

    A single request, like @vercel/blob 2.8.0's own put() without ``multipart`` (the SDK has no client-side size cap
    for it; the signed token caps the archive at 1 GiB). ``x-content-length`` is what the SDK sends with upload
    progress, so the store knows the size before the body."""
    url = urlsplit(target["url"])
    size = Path(path).stat().st_size
    connection = _connection(url, abort)
    try:
        with Path(path).open("rb") as body:
            connection.request("PUT", _target(url), body=body, headers={
                "Content-Length": str(size), "x-content-length": str(size), "x-api-version": BLOB_API_VERSION,
                "x-vercel-blob-access": "private", "x-content-type": target["contentType"],
                "x-vercel-blob-store-id": store_id})
        if abort is not None:
            abort.check()
        response = connection.getresponse()
        raw = response.read(65537)
        if response.status != 200 or len(raw) > 65536:
            fail("prep_upload_rejected")
        try:
            answer = json.loads(raw)
        except (ValueError, UnicodeError):
            fail("prep_upload_rejected")
        if not isinstance(answer, dict) or answer.get("pathname") != target["pathname"]:
            fail("prep_upload_rejected")
    finally:
        connection.close()


# ---------------------------------------------------------------------- pool ---
def extract_pool(archive, destination, binding):
    """Exactly bank-receipt.json and <avatar>/{pool.mp4,takes.json,sources.json}, regular files only."""
    avatar = binding["workerAvatar"]
    expected = {"bank-receipt.json", *(f"{avatar}/{name}" for name in POOL_FILES)}
    try:
        tar = tarfile.open(archive, "r:")
    except (tarfile.TarError, OSError):
        fail("invalid_prep_pool_archive")
    with tar:
        try:
            members = tar.getmembers()
        except tarfile.TarError:
            fail("invalid_prep_pool_archive")
        if (len(members) != len(expected) or {m.name for m in members} != expected
                or any(not m.isfile() or m.issym() or m.islnk() or m.size <= 0 for m in members)
                or sum(m.size for m in members) > MAX_POOL_BYTES):
            fail("invalid_prep_pool_archive")
        (destination / avatar).mkdir(parents=True)
        for member in members:
            with tar.extractfile(member) as source, (destination / member.name).open("xb") as output:
                while chunk := source.read(1024 * 1024):
                    output.write(chunk)
    receipt_path = destination / "bank-receipt.json"
    if digest(receipt_path) != binding["poolReceiptSha256"]:
        fail("prep_pool_receipt_mismatch")
    receipt = read_json(receipt_path, MAX_RECEIPT_BYTES)
    if receipt.get("status") != "pool-only" or any(
            receipt.get(key) != binding[key] for key in ("dealerId", "workerAvatar", "sourceSetSha256")):
        fail("prep_pool_receipt_mismatch")
    return receipt


# ------------------------------------------------------------------- builder ---
def _kill(process):
    if process.returncode is None:
        with contextlib.suppress(ProcessLookupError):
            if hasattr(os, "killpg"):
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()


async def run_builder(pool_dir, receipt_sha256, output_dir):
    """The pinned builder in its own process group; killed on timeout or cancel. Codes only."""
    process = await asyncio.create_subprocess_exec(
        sys.executable, "-I", str(BUILDER), "--pool", str(pool_dir),
        "--expected-receipt-sha256", receipt_sha256, "--prepare-with", str(ROOT / "vendor"),
        "--output", str(output_dir),
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
        start_new_session=True)
    try:
        code = await process.wait()
    finally:
        _kill(process)
        with contextlib.suppress(ProcessLookupError):
            await process.wait()
    if code != 0:
        fail("prep_builder_failed")


def check_output(output_dir, binding):
    """The new bank must pass the same verification the stream and the bake run on every job."""
    receipt_path = output_dir / "bank-receipt.json"
    archive = output_dir / (binding["workerAvatar"] + ".tar")
    for path in (receipt_path, archive):
        if path.is_symlink() or not path.is_file():
            fail("prep_output_invalid")
    if receipt_path.stat().st_size > MAX_RECEIPT_BYTES or archive.stat().st_size > MAX_ARCHIVE_BYTES:
        fail("prep_output_too_large")
    receipt = read_json(receipt_path, MAX_RECEIPT_BYTES)
    avatar_sha, receipt_sha = digest(archive), digest(receipt_path)
    if (receipt.get("status") != "prepared" or receipt.get("visualApproval") is not False
            or receipt.get("inputReceiptSha256") != binding["poolReceiptSha256"]
            or receipt.get("avatarSha256") != avatar_sha
            or any(receipt.get(key) != binding[key] for key in ("dealerId", "workerAvatar", "sourceSetSha256"))):
        fail("prep_output_invalid")
    bank_binding = {key: binding[key] for key in ("dealerId", "workerAvatar", "sourceSetSha256")}
    bank_binding.update(avatarSha256=avatar_sha, bankReceiptSha256=receipt_sha)
    with tempfile.TemporaryDirectory(prefix="moving-prep-verify-") as scratch:
        verify_bank(archive, receipt_path, Path(scratch) / "avatars", bank_binding)
    return receipt, archive, receipt_path


# ----------------------------------------------------------------------- job ---
async def run(job, *, fetch=http_get_to_file, put=http_put_file, builder=run_builder,
              models="/workspace/MuseTalk/models"):
    with diag.phase("releaseVerifyMs"):
        release_sha = verify_release(ROOT)
    diag.record(releaseSha256=release_sha)
    attestation = validate_job(job["input"], release_sha, job["id"])
    job_input = job["input"]
    binding, pool, upload = job_input["binding"], job_input["pool"], job_input["upload"]
    async with asyncio.timeout(job_input["ttlSeconds"]):
        with tempfile.TemporaryDirectory(prefix="moving-prep-") as temporary:
            work = Path(temporary)
            with diag.phase("modelsVerifyMs"):
                verify_models(models)
                verify_models(models, "prep-models.lock.json")
            with diag.phase("bankArchiveFetchMs"):
                await in_thread(fetch, pool["url"], work / "pool.tar", pool["sha256"], pool["bytes"])
            extract_pool(work / "pool.tar", work / "pool", binding)
            (work / "pool.tar").unlink()
            with diag.phase("renderWallMs"):
                await builder(work / "pool", binding["poolReceiptSha256"], work / "prepared")
            with diag.phase("bankExtractVerifyMs"):
                receipt, archive, receipt_path = check_output(work / "prepared", binding)
            receipt_bytes = receipt_path.read_bytes()
            archive_bytes = archive.stat().st_size
            with diag.phase("bankUploadMs"):
                # Archive first: a stored receipt always names an archive that is already stored.
                await in_thread(put, upload["archive"], upload["storeId"], archive)
                await in_thread(put, upload["receipt"], upload["storeId"], receipt_path)
    diag.record(renderFrames=receipt["poolFrames"], encodedBytes=archive_bytes)
    return {"status": "complete",
            "attestation": {**attestation, "avatarSha256": receipt["avatarSha256"],
                            "bankReceiptSha256": hashlib.sha256(receipt_bytes).hexdigest(),
                            "archiveBytes": archive_bytes, "receiptBytes": len(receipt_bytes),
                            "poolFrames": receipt["poolFrames"]},
            "uploads": {"archive": {"pathname": upload["archive"]["pathname"], "bytes": archive_bytes},
                        "receipt": {"pathname": upload["receipt"]["pathname"], "bytes": len(receipt_bytes)}},
            "receipt": {"sha256": hashlib.sha256(receipt_bytes).hexdigest(), "bytes": len(receipt_bytes),
                        "base64": base64.b64encode(receipt_bytes).decode("ascii")}}
