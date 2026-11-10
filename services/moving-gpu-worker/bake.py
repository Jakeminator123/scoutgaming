"""File output for one recorded speech take: the streaming renderer, written to an MP4.

Job input ``op: "bake"``: the dealer's verified bank binding, an exact frame plan
over the bank's own takes (the talbas; its first and last frame must be the rest
frame) and 24 kHz mono s16le PCM. Result: one MP4 whose frames are the plan's
bank frames at full size (1080x1920, 24 fps) with the renderer's mouth blended
in, video track 1 and the PCM as AAC track 2 (48 kHz mono). The audio carries
the renderer's own lead and trail silence and is exactly as long as the video.

The renderer is vendor/motor.py unchanged: Motor.utterance plans the frames,
audio features, smoothing, ramp and composition futures exactly as for the live
stream. Only its last two steps are swapped inside the bake process: the 256 px
patch resize (compose_full keeps the full-size mouth region) and the per-chunk
H.264 patch encoding (the planes are written onto the bank frame instead).

No TTS, provider key, upload or registry write happens here. The bank comes from
MOVING_BANK_STORE (default /banks), or, for a job without a mounted bank (a cloud
bake), from the job's optional bankDownload: one presigned private-Blob GET each for
exactly the bound archive and receipt in the dealer's own moving-bank folder, fetched
into the same hash-addressed cache as a session's bank and verified the same way.
"""
import asyncio
import base64
import binascii
import contextlib
import hashlib
import json
import multiprocessing
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import wave
import diagnostics as diag
from bank_download import fetch_blob_bank_download, validate_blob_bank_download
from contracts import IDENTITY, OPAQUE, MAX_FRAMES, MAX_PCM_BYTES, canonical, fail, identifier, sha, verify_bank, verify_release
from engine import RENDER_ENVIRONMENT
from fetch_models import verify as verify_models
from frame_contract import FPS, LEAD_SAMPLES, PCM_RATE, SAMPLES_PER_FRAME, TRAIL_SAMPLES, pcm_frames, resolve_plan

ROOT = Path(__file__).resolve().parent
OP = "bake"
JOB_KEYS = {"schemaVersion", "op", "ttlSeconds", "binding", "karta", "audio"}
BINDING_KEYS = {"schemaVersion", "releaseSha256", "dealerId", "workerAvatar",
                "sourceSetSha256", "avatarSha256", "bankReceiptSha256", "requestId"}
AUDIO_KEYS = {"encoding", "rate", "channels", "sha256", "base64"}
MAX_TTL_SECONDS = 900
MAX_STDIN_BYTES = 4 * 1024 * 1024
MAX_VIDEO_BYTES = 10 * 1024 * 1024
WIDTH, HEIGHT = 1080, 1920
VIDEO_CRF = 16
AUDIO_RATE = 48000
VIDEO_TRACK_ID, AUDIO_TRACK_ID = 1, 2
FAILURE_CODES = frozenset({
    "invalid_bake_job", "invalid_bake_binding", "invalid_provider_job", "invalid_job_lifetime",
    "invalid_audio", "audio_bytes_changed", "invalid_frame_plan", "frame_plan_length_mismatch",
    "bake_edges_not_rest", "bake_render_failed", "bake_output_invalid", "bake_output_too_large",
    "model_missing_or_changed", "model_hash_mismatch", "bank_rest_mismatch", "bank_takes_mismatch",
    # bankDownload (the same codes as a session's bank fetch)
    "invalid_bank_download", "invalid_bank_origin", "invalid_bank_cache", "invalid_bank_tls",
    "bank_cache_conflict", "bank_http_rejected", "bank_length_mismatch",
})


def requested(job_input):
    return isinstance(job_input, dict) and job_input.get("op") == OP


# ------------------------------------------------------------------ contract ---
def validate_job(job_input, release_sha, job_id):
    """Exact bake job → (attestation, pcm, rows, total). No bank or GPU is touched."""
    if (not isinstance(job_input, dict) or set(job_input) not in (JOB_KEYS, JOB_KEYS | {"bankDownload"})
            or job_input.get("op") != OP):
        fail("invalid_bake_job")
    if type(job_input["schemaVersion"]) is not int or job_input["schemaVersion"] != 1:
        fail("invalid_bake_job")
    binding = job_input["binding"]
    if not isinstance(binding, dict) or set(binding) != BINDING_KEYS:
        fail("invalid_bake_binding")
    if type(binding["schemaVersion"]) is not int or binding["schemaVersion"] != 1:
        fail("invalid_bake_binding")
    for name in ("releaseSha256", "sourceSetSha256", "avatarSha256", "bankReceiptSha256"):
        if not sha(binding[name]):
            fail("invalid_bake_binding")
    for name in ("dealerId", "workerAvatar"):
        if not identifier(binding[name], IDENTITY):
            fail("invalid_bake_binding")
    if not identifier(binding["requestId"], OPAQUE):
        fail("invalid_bake_binding")
    if binding["releaseSha256"] != release_sha:
        fail("release_mismatch")
    if not identifier(job_id, OPAQUE):
        fail("invalid_provider_job")
    if type(job_input["ttlSeconds"]) is not int or not 1 <= job_input["ttlSeconds"] <= MAX_TTL_SECONDS:
        fail("invalid_job_lifetime")
    if "bankDownload" in job_input:
        # Shape, sizes, the binding's own archive and receipt hashes, and the dealer's Blob folder.
        validate_blob_bank_download(job_input["bankDownload"], binding)
    pcm = decode_audio(job_input["audio"])
    rows = job_input["karta"]
    total = plan_total(rows)
    if total != pcm_frames(len(pcm)):
        # The caller plans exactly the renderer's frame count; nothing is cut or held.
        fail("frame_plan_length_mismatch")
    attestation = {**binding, "jobId": job_id, "pcmSha256": hashlib.sha256(pcm).hexdigest(),
                   "planSha256": hashlib.sha256(canonical(rows).encode()).hexdigest(), "frameCount": total}
    return attestation, pcm, rows, total


def decode_audio(audio):
    if (not isinstance(audio, dict) or set(audio) != AUDIO_KEYS or audio["encoding"] != "s16le"
            or audio["rate"] != PCM_RATE or type(audio["rate"]) is not int
            or audio["channels"] != 1 or type(audio["channels"]) is not int
            or not sha(audio["sha256"]) or not isinstance(audio["base64"], str)
            or len(audio["base64"]) > (MAX_PCM_BYTES + 2) // 3 * 4):
        fail("invalid_audio")
    try:
        pcm = base64.b64decode(audio["base64"].encode("ascii"), validate=True)
    except (binascii.Error, UnicodeError, ValueError):
        fail("invalid_audio")
    if not pcm or len(pcm) % 2 or len(pcm) > MAX_PCM_BYTES:
        fail("invalid_audio")
    if hashlib.sha256(pcm).hexdigest() != audio["sha256"]:
        fail("audio_bytes_changed")
    return pcm


def plan_total(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_FRAMES:
        fail("invalid_frame_plan")
    total = 0
    for row in rows:
        if not isinstance(row, list) or len(row) != 3:
            fail("invalid_frame_plan")
        take, first, count = row
        if (not isinstance(take, str) or len(take) > 64 or type(first) is not int or first < 0
                or type(count) is not int or count < 1):
            fail("invalid_frame_plan")
        total += count
    if not 1 <= total <= MAX_FRAMES:
        fail("invalid_frame_plan")
    return total


def check_plan(mapping, rows, total):
    """Resolve against the verified bank; a saved take starts and ends on the rest frame."""
    plan = resolve_plan(mapping, rows, total)
    if plan[0][2] != mapping["vila"] or plan[-1][2] != mapping["vila"]:
        fail("bake_edges_not_rest")
    return plan


def track_audio(pcm, total):
    """The renderer's PCM timeline: 220 ms lead, the line, then trail silence cut to the last frame."""
    samples = LEAD_SAMPLES * 2 * b"\0" + pcm + TRAIL_SAMPLES * 2 * b"\0"
    length = total * SAMPLES_PER_FRAME * 2
    if len(samples) < length:
        fail("frame_plan_length_mismatch")
    return samples[:length]


def write_wav(path, pcm):
    with wave.open(str(path), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(PCM_RATE)
        output.writeframes(pcm)


def check_probe(probe, total, width=WIDTH, height=HEIGHT):
    """ffprobe -show_streams JSON of the finished take against the exact contract."""
    streams = probe.get("streams") if isinstance(probe, dict) else None
    if not isinstance(streams, list) or len(streams) != 2:
        fail("bake_output_invalid")
    video, audio = streams
    expected_video = {"codec_type": "video", "codec_name": "h264", "width": width, "height": height,
                      "r_frame_rate": "24/1", "nb_read_frames": str(total), "id": hex(VIDEO_TRACK_ID)}
    expected_audio = {"codec_type": "audio", "codec_name": "aac", "sample_rate": str(AUDIO_RATE),
                      "channels": 1, "id": hex(AUDIO_TRACK_ID)}
    for stream, expected in ((video, expected_video), (audio, expected_audio)):
        if not isinstance(stream, dict) or any(stream.get(key) != value for key, value in expected.items()):
            fail("bake_output_invalid")
    return {"frameCount": total, "fps": FPS, "width": width, "height": height,
            "videoTrackId": VIDEO_TRACK_ID, "audioTrackId": AUDIO_TRACK_ID, "audioSampleRate": AUDIO_RATE}


# ------------------------------------------------------------------ composition ---
def make_compose_full(motor):
    """vendor motor.compose without its final 256 px patch resize (same math, same order)."""
    R, cv2, np = motor.R, motor.cv2, motor.np

    def compose_full(A, i, face, a_scale):
        mm = A.meta[i]
        xs, ys, xe, ye = mm["region"]
        small = R.paste_small(face, mm, A.reg2x(i))
        small += A.bias_of(i)
        small += R.SHARP * (small - cv2.GaussianBlur(small, (0, 0), R.SHARP_SIGMA))
        alpha = A.mask[i] * a_scale
        Yn, Un, Vn = R.bgr_to_yuv(np.clip(small, 0, 255))
        Y, U, V = A.frames[i]
        X0, Y0, X1, Y1 = xs // 2, ys // 2, xe // 2, ye // 2
        a2 = alpha.reshape(alpha.shape[0] // 2, 2, alpha.shape[1] // 2, 2).mean((1, 3))
        Yr = np.clip(np.round(alpha * Yn + (1 - alpha) * Y[Y0:Y1, X0:X1]), 0, 255).astype(np.uint8)
        Ur = np.clip(np.round(a2 * Un + (1 - a2) * U[Y0 // 2:Y1 // 2, X0 // 2:X1 // 2]), 0, 255).astype(np.uint8)
        Vr = np.clip(np.round(a2 * Vn + (1 - a2) * V[Y0 // 2:Y1 // 2, X0 // 2:X1 // 2]), 0, 255).astype(np.uint8)
        return (Yr, Ur, Vr), [X0, Y0, X1 - X0, Y1 - Y0]

    return compose_full


def paste(frame, planes=None, rect=None):
    """One yuv420p frame: the bank frame, with the full-size mouth region written over it."""
    Y, U, V = frame
    if planes is None:
        return Y.tobytes() + U.tobytes() + V.tobytes()
    Yr, Ur, Vr = planes
    x, y, w, h = rect
    if x % 2 or y % 2 or w % 2 or h % 2 or Yr.shape != (h, w) or Ur.shape != (h // 2, w // 2) or Vr.shape != Ur.shape:
        fail("bake_render_failed")
    Y, U, V = Y.copy(), U.copy(), V.copy()
    Y[y:y + h, x:x + w] = Yr
    U[y // 2:(y + h) // 2, x // 2:(x + w) // 2] = Ur
    V[y // 2:(y + h) // 2, x // 2:(x + w) // 2] = Vr
    return Y.tobytes() + U.tobytes() + V.tobytes()


@contextlib.contextmanager
def swapped(module, **names):
    previous = {name: getattr(module, name) for name in names}
    for name, value in names.items():
        setattr(module, name, value)
    try:
        yield
    finally:
        for name, value in previous.items():
            setattr(module, name, value)


def render_take(motor, renderer, avatar, rows, pcm, out_dir, *, open_encoder, ffmpeg, ffprobe):
    """Motor.utterance → full frames → H.264 → mux with the exact audio → probe. Returns the probe."""
    out_dir = Path(out_dir)
    A = renderer.av[avatar]
    total = pcm_frames(len(pcm))
    plan = A.resolve(rows, total)
    video = out_dir / "video.mp4"
    encoder = open_encoder(video, A.w, A.h)
    written = 0

    def emit(meta, payloads):
        nonlocal written
        if meta.get("t") != "lapp" or meta["fran"] != written or len(payloads) != meta["till"] - meta["fran"]:
            fail("bake_render_failed")
        for offset, cell in enumerate(meta["rutor"]):
            frame = A.frames[plan[written][2]]
            encoder.stdin.write(paste(frame, payloads[offset], cell["rect"]) if cell else paste(frame))
            written += 1

    try:
        with swapped(motor, compose=make_compose_full(motor), encode=list):
            measurement = renderer.utterance(avatar, pcm, PCM_RATE, rows, emit, 0)
    finally:
        encoder.stdin.close()
        status = encoder.wait()
    if status != 0 or written != total or measurement.get("rutor") != total:
        fail("bake_render_failed")
    wav = out_dir / "audio.wav"
    write_wav(wav, track_audio(pcm, total))
    take = out_dir / "take.mp4"
    subprocess.run([ffmpeg, "-y", "-v", "error", "-nostdin", "-i", str(video), "-i", str(wav),
                    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "128k", "-ar", str(AUDIO_RATE), "-ac", "1",
                    "-movflags", "+faststart", str(take)],
                   check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return probe(ffprobe, take), {"rutor_per_s": measurement.get("rutor_per_s"), "ms": measurement.get("ms")}


def probe(ffprobe, path):
    result = subprocess.run([ffprobe, "-v", "error", "-count_frames",
                             "-show_entries", "stream=index,id,codec_type,codec_name,width,height,"
                             "r_frame_rate,nb_read_frames,sample_rate,channels",
                             "-of", "json", str(path)],
                            check=True, capture_output=True, stdin=subprocess.DEVNULL)
    return json.loads(result.stdout)


# ------------------------------------------------------------------ bake process ---
def _child(connection, bank_root, avatar, rows, pcm, out_dir):
    """Own process group; the parent kills it on timeout or cancel. Codes only, never text."""
    sys.stdout = sys.stderr
    if hasattr(os, "setsid"):
        os.setsid()
    if hasattr(os, "sched_getaffinity"):
        os.sched_setaffinity(0, sorted(os.sched_getaffinity(0))[:4])
    os.environ.update(AVATAR_DIR=bank_root, **RENDER_ENVIRONMENT)
    try:
        sys.path.insert(0, str(ROOT / "vendor"))
        import motor
        import torch
        torch.set_num_threads(4)
        renderer = motor.Motor([avatar])
        R = motor.R
        result = render_take(motor, renderer, avatar, rows, pcm, out_dir,
                             open_encoder=lambda path, w, h: R.encoder(str(path), w, h, VIDEO_CRF),
                             ffmpeg=R.FFMPEG, ffprobe=R.FFPROBE)
        connection.send(("done", result))
    except BaseException as error:
        code = failure_code(error)
        try:
            connection.send(("error", code if code in FAILURE_CODES else "bake_render_failed"))
        except (OSError, EOFError):
            pass
    finally:
        connection.close()


def _stop(process):
    if process.is_alive():
        try:
            if hasattr(os, "getpgid") and os.getpgid(process.pid) == process.pid:
                os.killpg(process.pid, signal.SIGKILL)
            else:
                process.kill()
        except ProcessLookupError:
            pass
    process.join(5)


async def render_in_child(bank_root, avatar, rows, pcm, out_dir):
    context = multiprocessing.get_context("spawn")
    connection, child = context.Pipe(duplex=False)
    process = context.Process(target=_child, args=(child, str(bank_root), avatar, rows, pcm, str(out_dir)), daemon=True)
    process.start()
    child.close()
    try:
        try:
            kind, payload = await asyncio.to_thread(connection.recv)
        except EOFError:
            fail("bake_render_failed")
        if kind != "done":
            fail(payload if payload in FAILURE_CODES else "bake_render_failed")
        return payload
    finally:
        await asyncio.to_thread(_stop, process)
        connection.close()


async def run(job, bank_store, *, render=render_in_child, models="/workspace/MuseTalk/models",
              fetch=fetch_blob_bank_download):
    with diag.phase("releaseVerifyMs"):
        release_sha = verify_release(ROOT)
    diag.record(releaseSha256=release_sha)
    attestation, pcm, rows, total = validate_job(job["input"], release_sha, job["id"])
    binding = job["input"]["binding"]
    async with asyncio.timeout(job["input"]["ttlSeconds"]):
        if "bankDownload" in job["input"]:
            # Bounded by this job's own ttl; the fetched bytes still go through verify_bank below.
            bank_store = await fetch(job["input"]["bankDownload"], binding, seconds=job["input"]["ttlSeconds"])
        else:
            diag.record(bankArchiveCache="not_requested", bankReceiptCache="not_requested")
        with tempfile.TemporaryDirectory(prefix="moving-bake-") as temporary:
            destination = Path(temporary) / "avatars"
            store = Path(bank_store)
            with diag.phase("bankExtractVerifyMs"):
                mapping = verify_bank(store / (binding["avatarSha256"] + ".tar"),
                                      store / (binding["bankReceiptSha256"] + ".json"), destination, binding)
            check_plan(mapping, rows, total)
            with diag.phase("modelsVerifyMs"):
                verify_models(models)
            out_dir = Path(temporary) / "out"
            out_dir.mkdir()
            with diag.phase("renderWallMs"):
                probed, measurement = await render(destination, binding["workerAvatar"], rows, pcm, out_dir)
            video = check_probe(probed, total)
            data = (out_dir / "take.mp4").read_bytes()
    if len(data) > MAX_VIDEO_BYTES:
        fail("bake_output_too_large")
    diag.record(renderFrames=total, renderFps=measurement.get("rutor_per_s"), renderMs=measurement.get("ms"),
                encodedBytes=len(data))
    return {"status": "complete", "attestation": attestation,
            "video": {"schemaVersion": 1, **video, "sha256": hashlib.sha256(data).hexdigest(),
                      "bytes": len(data), "base64": base64.b64encode(data).decode("ascii")}}


def failure_code(error):
    if type(error) is ValueError and len(error.args) == 1 and type(error.args[0]) is str:
        code = error.args[0]
        if code in FAILURE_CODES or code in {"release_mismatch", "bank_bytes_changed", "bank_binding_mismatch",
                                             "bank_not_prepared", "invalid_bank_archive", "bank_file_changed",
                                             "bank_sources_changed", "bank_geometry_mismatch", "invalid_bank_file_hash"}:
            return code
    if isinstance(error, TimeoutError):
        return "moving_worker_timeout"
    if isinstance(error, OSError):
        return "moving_worker_io_failed"
    return "moving_worker_failed"


def handle(job, bank_store):
    """Synchronous one-job wrapper for a GPU container without the RunPod SDK."""
    if not isinstance(job, dict) or set(job) != {"id", "input"}:
        return {"status": "failed", "code": "invalid_provider_envelope"}
    with diag.collect() as diagnostics:
        try:
            with contextlib.redirect_stdout(sys.stderr):
                result = asyncio.run(run(job, bank_store))
        except BaseException as error:
            result = {"status": "failed", "code": failure_code(error)}
        diag.record(outcome="complete" if result["status"] == "complete" else "failed")
        diag.resources()
        result["diagnostics"] = diagnostics.snapshot()
        diag.emit(result["diagnostics"])
        return result


def main():
    """stdin: {"id", "input"} with op "bake"; stdout: one result JSON (the MP4 is base64 inside)."""
    raw = sys.stdin.buffer.read(MAX_STDIN_BYTES + 1)
    if len(raw) > MAX_STDIN_BYTES:
        print('{"status":"failed","code":"job_too_large"}')
        return 1
    try:
        job = json.loads(raw)
    except (ValueError, UnicodeError):
        print('{"status":"failed","code":"invalid_job_json"}')
        return 1
    result = handle(job, os.environ.get("MOVING_BANK_STORE", "/banks"))
    print(json.dumps(result))
    return 0 if result["status"] == "complete" else 1


if __name__ == "__main__":
    raise SystemExit(main())
