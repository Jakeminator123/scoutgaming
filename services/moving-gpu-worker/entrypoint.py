#!/usr/bin/env python3
"""Portable single-job entrypoint; no provider SDK, keys or TTS calls.

stdin: {"id": "<actual provider job id>", "input": <job contract>}
stdout: one redacted result. The trusted launcher supplies id from the provider
envelope. A RunPod Serverless launcher can call handler(job) inside its SDK;
this image itself runs a job on a pod/container without provider credentials.
"""
import asyncio
import contextlib
import json
import os
from pathlib import Path
import signal
import sys
import tempfile
import diagnostics as diag
from contracts import validate_job, verify_bank, verify_release
from engine import ProcessEngine
from bank_download import fetch_bank_download
from fetch_models import verify as verify_models
from session import serve

ROOT = Path(__file__).resolve().parent


async def run(job, bank_store, allowed_origin, cache=None):
    temporary = engine = deadline = None
    prepared = serving = False
    try:
        # The code identity is checked on every job; a changed release also changes the cache key.
        with diag.phase("releaseVerifyMs"):
            release_sha = verify_release(ROOT)
        diag.record(releaseSha256=release_sha)
        attestation = validate_job(job["input"], release_sha, allowed_origin, job["id"])
        binding = job["input"]["binding"]
        async with asyncio.timeout(job["input"]["ttlSeconds"]) as deadline:
            mapping = None
            if cache is not None:
                await cache.check(binding)
                # A live engine for exactly this release, dealer, profile, bank archive, receipt and
                # source set was spawned after this process verified that bank and the models, and it
                # holds them in memory. Hashing the disk copies again proves nothing about what renders.
                mapping = cache.verified_bank(binding)
            else:
                diag.record(modelCache="not_requested")
            if mapping is not None:
                diag.record(bankVerify="memo", modelsVerify="memo")
                destination = None
            else:
                if "bankDownload" in job["input"]:
                    bank_store = await fetch_bank_download(job["input"]["bankDownload"],
                                                           job["input"]["callbackUrl"], binding)
                else:
                    diag.record(bankArchiveCache="not_requested", bankReceiptCache="not_requested")
                # A new engine verifies everything first; the cache keeps this directory with it.
                temporary = tempfile.TemporaryDirectory(prefix="moving-worker-")
                destination = Path(temporary.name) / "avatars"
                bank_store = Path(bank_store)
                # Hash validation and extraction intentionally remain one operation.
                with diag.phase("bankExtractVerifyMs"):
                    mapping = verify_bank(
                        bank_store / (binding["avatarSha256"] + ".tar"),
                        bank_store / (binding["bankReceiptSha256"] + ".json"),
                        destination, binding)
                with diag.phase("modelsVerifyMs"):
                    verify_models("/workspace/MuseTalk/models")
                diag.record(bankVerify="verified", modelsVerify="verified")
            if cache is not None:
                engine = await cache.acquire(binding, temporary,
                    lambda: ProcessEngine(destination, binding["workerAvatar"]), verified=mapping)
                if engine.retained_temporary:
                    temporary = None
            else:
                with diag.phase("engineSpawnMs"):
                    engine = ProcessEngine(destination, binding["workerAvatar"])
            with diag.phase("enginePrepareMs"):
                await engine.prepare()
            prepared = True
            import websockets
            # allowlisted TLS origin; proxy discovery is disabled. Never log
            # callbackUrl: its token is a one-use transport capability.
            async with contextlib.AsyncExitStack() as connection:
                with diag.phase("callbackConnectMs"):
                    socket = await connection.enter_async_context(websockets.connect(
                        job["input"]["callbackUrl"], proxy=None, open_timeout=15, close_timeout=2,
                        max_size=65536, max_queue=4, write_limit=65536, compression=None))
                serving = True
                outcome = await serve(socket, engine, attestation, mapping, retain_engine=cache is not None)
            # Callback closure and session task cleanup must succeed before idle.
            if cache is not None and outcome == "complete":
                if temporary is not None:
                    temporary.cleanup()
                    temporary = None
                await engine.finish()
                diag.record(engineAfterJob="kept")
            return outcome
    except BaseException as error:
        if cache is not None:
            # Outside the block the job's own deadline is a TimeoutError, not a CancelledError;
            # it stops the engine like a cancel. The callback's own open_timeout does not.
            expired = deadline is not None and deadline.expired()
            await _settle(cache, engine, error, prepared and not serving and not expired)
        raise
    finally:
        if cache is None and engine is not None:
            with diag.phase("engineStopMs"):
                await engine.close()
            diag.record(engineAfterJob="stopped")
        if temporary is not None:
            temporary.cleanup()


async def _settle(cache, lease, error, before_session):
    """After a failed job: keep an engine that is drained and idle, stop everything else.

    serve() has already ended its own use of the engine (returned it idle, or stopped it). A
    prepared engine whose callback never opened (refused, or its own open_timeout) has nothing
    to stop and goes back as well. A cancelled job, the job's deadline, an engine or
    verification fault and an identity change stop the process."""
    if lease is not None and getattr(lease, "returned", False):
        return
    if (before_session and lease is not None and not isinstance(error, asyncio.CancelledError)
            and cache.active is lease):
        try:
            with diag.phase("engineAbortMs"):
                await lease.abort()
            diag.record(engineAfterJob="kept")
            return
        except asyncio.CancelledError:
            await cache.close()
            raise
        except BaseException:
            pass
    had_engine = cache.engine is not None
    await cache.close()
    if had_engine:
        diag.record(engineAfterJob="stopped")


def handler(job):
    # Caller-owned journal must finalize every result, timeout or process loss.
    # A worker result never releases the server's reservation by itself.
    if not isinstance(job, dict) or set(job) != {"id", "input"}:
        return {"status": "failed", "code": "invalid_provider_envelope"}
    with diag.collect() as diagnostics:
        try:
            with contextlib.redirect_stdout(sys.stderr):
                outcome = asyncio.run(run(job, os.environ.get("MOVING_BANK_STORE", "/banks"),
                                          os.environ.get("MOVING_CALLBACK_ORIGIN", "")))
            result = {"status": outcome}
        except BaseException as error:
            # Deliberately omit arbitrary exception strings and provider payloads.
            known = {"release_mismatch", "bank_bytes_changed", "bank_binding_mismatch",
                     "session_not_bound", "worker_below_realtime_limit",
                     "frame_plan_length_mismatch", "pcm_exceeds_plan"}
            code = error.args[0] if type(error) is ValueError and len(error.args) == 1 and type(error.args[0]) is str and error.args[0] in known else "moving_worker_failed"
            result = {"status": "failed", "code": code}
        diag.record(outcome=result["status"])
        diag.resources()
        result["diagnostics"] = diagnostics.snapshot()
        diag.emit(result["diagnostics"])
        return result


def main():
    def interrupted(_signum, _frame):
        raise KeyboardInterrupt()
    signal.signal(signal.SIGTERM, interrupted)
    raw = sys.stdin.buffer.read(65537)
    if len(raw) > 65536:
        print('{"status":"failed","code":"job_too_large"}')
        return 1
    try:
        job = json.loads(raw)
    except (ValueError, UnicodeError):
        print('{"status":"failed","code":"invalid_job_json"}')
        return 1
    result = handler(job)
    print(json.dumps(result))
    return 0 if result["status"] in ("complete", "cancelled") else 1


if __name__ == "__main__":
    raise SystemExit(main())
