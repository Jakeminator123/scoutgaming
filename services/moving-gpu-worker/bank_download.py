"""Fetch a job-bound bank capability; no storage keys, proxies or redirects."""
import asyncio
import hashlib
import os
from pathlib import Path
import re
import ssl
import stat
import tempfile
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
import diagnostics as diag

MAX_ARCHIVE_BYTES = 1024 ** 3
MAX_RECEIPT_BYTES = 128 * 1024
# 10 Nov 2026: 60 s failed a 342 MB bank at 58 s on a distant worker. A session job's own
# ttlSeconds (at most 180) bounds the whole job around this as well; bake passes its own ttl.
DOWNLOAD_SECONDS = 180
IO_SECONDS = 15
# A bake job's bank (no callback): one presigned GET each from the dealer's private Blob store,
# under the same moving-bank folder the engine's manifest check allows.
BLOB_HOST = re.compile(r"[a-z0-9]{1,64}\.private\.blob\.vercel-storage\.com")
BLOB_PORTS = (None, 443)
CACHE_ROOT = Path(tempfile.gettempdir()) / "croupier-moving-banks"
FRAMING_HEADERS = {"content-length", "transfer-encoding", "content-encoding"}
MAX_CHUNK_LINE_BYTES = 8192
MAX_TRAILER_BYTES = 32768


def _items(descriptor, binding):
    """Exact shape, sizes and the binding's own hashes; the origin rule is the caller's."""
    if (not isinstance(descriptor, dict) or set(descriptor) != {"schemaVersion", "archive", "receipt"}
            or type(descriptor["schemaVersion"]) is not int or descriptor["schemaVersion"] != 1):
        raise ValueError("invalid_bank_download")
    for kind, key, limit in (("archive", "avatarSha256", MAX_ARCHIVE_BYTES),
                              ("receipt", "bankReceiptSha256", MAX_RECEIPT_BYTES)):
        item = descriptor[kind]
        if (not isinstance(item, dict) or set(item) != {"url", "sha256", "bytes"}
                or not isinstance(item["sha256"], str) or not re.fullmatch(r"[a-f0-9]{64}", item["sha256"])
                or item["sha256"] != binding[key]
                or type(item["bytes"]) is not int or not 0 < item["bytes"] <= limit
                or not isinstance(item["url"], str) or not 1 <= len(item["url"]) <= 4096
                or any(ord(c) < 33 or ord(c) > 126 for c in item["url"])):
            raise ValueError("invalid_bank_download")
        yield item, urlsplit(item["url"])


def validate_bank_download(descriptor, callback_url, binding):
    callback = urlsplit(callback_url)
    callback_port = 443 if callback.port is None else callback.port
    for _, url in _items(descriptor, binding):
        port = 443 if url.port is None else url.port
        if (callback.scheme != "wss" or not callback.hostname or callback.username or callback.password
                or url.scheme != "https" or url.hostname != callback.hostname
                or not 1 <= port <= 65535 or port != callback_port
                or url.username or url.password or url.fragment or not url.path.startswith("/")):
            raise ValueError("invalid_bank_origin")
    return descriptor


def validate_blob_bank_download(descriptor, binding):
    """bake: a presigned GET of the dealer's own bank archive and receipt in private Blob."""
    folder = "/croupier/media/dealers/" + binding["dealerId"] + "/runtime/moving-bank/"
    for _, url in _items(descriptor, binding):
        if (url.scheme != "https" or not url.hostname or not BLOB_HOST.fullmatch(url.hostname)
                or url.port not in BLOB_PORTS or url.username or url.password or url.fragment
                or not url.path.startswith(folder) or not re.fullmatch(r"[A-Za-z0-9._/-]+", url.path)
                or ".." in url.path.split("/") or "//" in url.path
                or "vercel-blob-signature" not in parse_qs(url.query)):
            raise ValueError("invalid_bank_origin")
    return descriptor


def _cached(path, item):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size != item["bytes"]:
        raise ValueError("bank_cache_conflict")
    with path.open("rb") as source:
        actual = hashlib.file_digest(source, "sha256").hexdigest()
    if actual != item["sha256"]:
        raise ValueError("bank_cache_conflict")
    return True


def _cache_directory(root):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or (os.name == "posix" and
            (info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) & 0o077)):
        raise ValueError("invalid_bank_cache")


def _header(line):
    name, separator, value = line.partition(":")
    name = name.lower()
    if (not separator or not re.fullmatch(r"[a-z0-9!#$%&'*+.^_`|~-]+", name)
            or any((ord(c) < 32 and c != "\t") or ord(c) == 127 for c in value)):
        raise ValueError("bank_http_rejected")
    return name, value.strip(" \t")


async def _chunk_line(reader):
    try:
        line = await asyncio.wait_for(reader.readuntil(b"\r\n"), IO_SECONDS)
    except asyncio.LimitOverrunError:
        raise ValueError("bank_http_rejected") from None
    if len(line) > MAX_CHUNK_LINE_BYTES:
        raise ValueError("bank_http_rejected")
    return line


async def _chunked_body(reader, expected_bytes):
    """Decode HTTP framing; only decoded bytes count toward the signed size/hash."""
    received = 0
    try:
        while True:
            line = await _chunk_line(reader)
            size_text, separator, extension = line[:-2].partition(b";")
            if (not re.fullmatch(rb"[0-9a-fA-F]+", size_text.rstrip(b" \t"))
                    or (separator and (not extension.strip(b" \t")
                                       or any((c < 32 and c != 9) or c == 127 for c in extension)))):
                raise ValueError("bank_http_rejected")
            size = int(size_text, 16)
            if size == 0:
                trailer_bytes = 0
                while True:
                    line = await _chunk_line(reader)
                    trailer_bytes += len(line)
                    if trailer_bytes > MAX_TRAILER_BYTES:
                        raise ValueError("bank_http_rejected")
                    if line == b"\r\n":
                        return
                    name, _ = _header(line[:-2].decode("iso-8859-1"))
                    # Discard optional metadata; it cannot redefine framing or identity.
                    if name in FRAMING_HEADERS:
                        raise ValueError("bank_http_rejected")
            if size > expected_bytes - received:
                raise ValueError("bank_length_mismatch")
            remaining = size
            while remaining:
                data = await asyncio.wait_for(reader.readexactly(min(65536, remaining)), IO_SECONDS)
                remaining -= len(data)
                received += len(data)
                yield data
            if await asyncio.wait_for(reader.readexactly(2), IO_SECONDS) != b"\r\n":
                raise ValueError("bank_http_rejected")
    except asyncio.IncompleteReadError:
        raise ValueError("bank_bytes_changed") from None


async def _download(item, target, tls):
    url = urlsplit(item["url"])
    part = target.with_name("." + target.name + "." + uuid4().hex + ".part")
    writer = None
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(
            url.hostname, url.port or 443, ssl=tls, server_hostname=url.hostname,
            ssl_handshake_timeout=IO_SECONDS, limit=32768), IO_SECONDS)
        request_path = url.path + ("?" + url.query if url.query else "")
        request = ("GET " + request_path + " HTTP/1.1\r\nHost: " + url.netloc
                   + "\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n")
        writer.write(request.encode("ascii"))
        await asyncio.wait_for(writer.drain(), IO_SECONDS)
        raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), IO_SECONDS)
        lines = raw.decode("iso-8859-1").split("\r\n")
        if not re.fullmatch(r"HTTP/1[.][01] 200(?: .*)?", lines[0]):
            raise ValueError("bank_http_rejected")
        headers = {}
        for line in lines[1:-2]:
            name, value = _header(line)
            if name in headers and name in FRAMING_HEADERS:
                raise ValueError("bank_http_rejected")
            headers[name] = value
        chunked = headers.get("transfer-encoding", "").lower() == "chunked"
        if "content-encoding" in headers:
            raise ValueError("bank_length_mismatch")
        if "transfer-encoding" in headers:
            if not chunked or "content-length" in headers or not lines[0].startswith("HTTP/1.1 "):
                raise ValueError("bank_length_mismatch")
        elif headers.get("content-length") != str(item["bytes"]):
            raise ValueError("bank_length_mismatch")
        count, sha256 = 0, hashlib.sha256()
        with part.open("xb") as output:
            os.chmod(part, 0o600)
            if chunked:
                async for data in _chunked_body(reader, item["bytes"]):
                    count += len(data)
                    sha256.update(data)
                    output.write(data)
            else:
                while True:
                    data = await asyncio.wait_for(reader.read(min(65536, item["bytes"] - count + 1)), IO_SECONDS)
                    if not data:
                        break
                    count += len(data)
                    if count > item["bytes"]:
                        raise ValueError("bank_length_mismatch")
                    sha256.update(data)
                    output.write(data)
        if count != item["bytes"] or sha256.hexdigest() != item["sha256"]:
            raise ValueError("bank_bytes_changed")
        # Link is atomic and never overwrites an existing cache entry.
        try:
            os.link(part, target)
        except FileExistsError:
            _cached(target, item)
    finally:
        part.unlink(missing_ok=True)
        if writer is not None:
            writer.close()
            try:
                await asyncio.wait_for(writer.wait_closed(), 1)
            except asyncio.CancelledError:
                writer.transport.abort()
                raise
            except Exception:
                writer.transport.abort()


async def fetch_bank_download(descriptor, callback_url, binding, *, cache_root=CACHE_ROOT, tls=None):
    """Return a hash-addressed ephemeral store; every cache hit is reverified."""
    validate_bank_download(descriptor, callback_url, binding)
    return await _fetch(descriptor, cache_root, tls, DOWNLOAD_SECONDS)


async def fetch_blob_bank_download(descriptor, binding, *, seconds=DOWNLOAD_SECONDS, cache_root=CACHE_ROOT, tls=None):
    """The same verified, hash-addressed fetch for a bake job's presigned Blob reads."""
    validate_blob_bank_download(descriptor, binding)
    return await _fetch(descriptor, cache_root, tls, seconds)


async def _fetch(descriptor, cache_root, tls, seconds):
    root = Path(cache_root)
    _cache_directory(root)
    tls = tls or ssl.create_default_context()
    if not tls.check_hostname or tls.verify_mode != ssl.CERT_REQUIRED:
        raise ValueError("invalid_bank_tls")
    async with asyncio.timeout(seconds):
        for kind, suffix in (("receipt", ".json"), ("archive", ".tar")):
            item = descriptor[kind]
            target = root / (item["sha256"] + suffix)
            label = "bankReceipt" if kind == "receipt" else "bankArchive"
            with diag.phase(label + "CacheVerifyMs"):
                cached = _cached(target, item)
            diag.record(**{label + "Cache": "hit" if cached else "miss"})
            if not cached:
                with diag.phase(label + "FetchMs"):
                    await _download(item, target, tls)
    return root
