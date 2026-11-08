"""RunPod Serverless transport only; admission and budget remain server-owned."""
import asyncio
import os
import threading
import bake
import prep
import diagnostics as diag
from entrypoint import run
from engine_cache import EngineCache

_ADMISSION = threading.Lock()
_CACHE = EngineCache()

# Fixed internal codes only. Never stringify an exception: it may contain the
# callback capability, a bank URL, credentials, or an untrusted HTTP response.
_SAFE_FAILURE_CODES = frozenset({
    "invalid_job", "invalid_binding", "invalid_provider_job", "invalid_job_lifetime",
    "invalid_callback", "invalid_release", "release_changed", "invalid_release_path",
    "release_file_changed", "release_mismatch", "invalid_json_file",
    "invalid_bank_download", "invalid_bank_origin", "invalid_bank_cache",
    "invalid_bank_tls", "bank_cache_conflict", "bank_http_rejected",
    "bank_length_mismatch", "bank_bytes_changed", "bank_archive_too_large",
    "bank_not_prepared", "bank_binding_mismatch", "invalid_bank_file_hash",
    "invalid_bank_archive", "bank_file_changed", "bank_sources_changed",
    "bank_geometry_mismatch", "session_not_bound", "worker_below_realtime_limit",
    "frame_plan_length_mismatch", "pcm_exceeds_plan",
}) | bake.FAILURE_CODES | prep.FAILURE_CODES


def _failure_code(error):
    if (type(error) is ValueError and len(error.args) == 1
            and type(error.args[0]) is str and error.args[0] in _SAFE_FAILURE_CODES):
        return error.args[0]
    if isinstance(error, TimeoutError):
        return "moving_worker_timeout"
    if isinstance(error, OSError):
        return "moving_worker_io_failed"
    return "moving_worker_failed"


async def handler(job):
    if not isinstance(job, dict) or "id" not in job or "input" not in job:
        return {"status":"failed","code":"invalid_provider_envelope"}
    if not _ADMISSION.acquire(blocking=False):
        return {"status":"failed","code":"worker_busy"}
    with diag.collect() as diagnostics:
        try:
            # RunPod supplies the job id. No RUNPOD_API_KEY is read by this adapter.
            if bake.requested(job["input"]):
                # A saved take owns the GPU alone: a retained streaming engine stops first.
                await _CACHE.close()
                result = await bake.run({"id":job["id"],"input":job["input"]},
                                        os.environ.get("MOVING_BANK_STORE","/banks"))
            elif prep.requested(job["input"]):
                # Bank preparation also owns the GPU alone; its builder runs in its own process group.
                await _CACHE.close()
                result = await prep.run({"id":job["id"],"input":job["input"]})
            else:
                result = {"status": await run({"id":job["id"],"input":job["input"]},
                                   os.environ.get("MOVING_BANK_STORE","/banks"),
                                    os.environ.get("MOVING_CALLBACK_ORIGIN",""), _CACHE)}
            diag.record(outcome=result["status"])
        except asyncio.CancelledError:
            # run() closes the owned subprocess before cancellation reaches the SDK.
            diag.record(outcome="cancelled")
            raise
        except BaseException as error:
            diag.record(outcome="failed")
            result = {"status":"failed","code":_failure_code(error)}
        finally:
            # Admission is released before best-effort telemetry, including cancel.
            _ADMISSION.release()
            diag.resources()
            snapshot = diagnostics.snapshot()
            diag.emit(snapshot)
        return {**result, "diagnostics": snapshot}


def start(sdk=None):
    os.environ["RUNPOD_LOG_LEVEL"] = "ERROR"
    if sdk is None:
        import runpod as sdk
    try:
        sdk.serverless.start({"handler":handler,"concurrency_modifier":lambda current:1})
    finally:
        _CACHE.close_sync()


if __name__ == "__main__":
    start()
