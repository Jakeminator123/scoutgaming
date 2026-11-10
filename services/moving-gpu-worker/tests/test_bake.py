"""Saved-take bake: contract, audio timeline, bank/plan checks, transport and composition.

Contract tests are stdlib-only. Composition tests need NumPy, OpenCV, ffmpeg and
ffprobe (the locked image has them) and run the real vendor Motor.utterance with
a stubbed model: no weights, CUDA or lip-sync quality is involved or proven.
"""
import asyncio
import base64
import contextlib
import copy
import hashlib
import importlib.util
import json
import math
import multiprocessing
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import bake
import engine
import serverless
from contracts import canonical
from frame_contract import pcm_frames
from test_contracts import H, TAKE, make_bank


def tone(samples, rate=24000, hz=440.0, level=12000):
    return b"".join(struct.pack("<h", int(level * math.sin(2 * math.pi * hz * i / rate))) for i in range(samples))


def audio_of(pcm):
    return {"encoding": "s16le", "rate": 24000, "channels": 1,
            "sha256": hashlib.sha256(pcm).hexdigest(), "base64": base64.b64encode(pcm).decode()}


def bake_binding(**changes):
    return {"schemaVersion": 1, "releaseSha256": H, "dealerId": "dragan", "workerAvatar": "dragan",
            "sourceSetSha256": H, "avatarSha256": H, "bankReceiptSha256": H, "requestId": "vera-placebets-1", **changes}


def bake_job(pcm=b"\0\0", rows=None, **binding):
    total = pcm_frames(len(pcm))
    return {"schemaVersion": 1, "op": "bake", "ttlSeconds": 600, "binding": bake_binding(**binding),
            "karta": rows if rows is not None else [["vila", 0, total]], "audio": audio_of(pcm)}


def blob_bank(avatar=H, receipt=H, dealer="dragan"):
    folder = ("https://store1.private.blob.vercel-storage.com/croupier/media/dealers/" + dealer
              + "/runtime/moving-bank/11111111-2222-3333-4444-555555555555/")
    return {"schemaVersion": 1,
            "archive": {"url": folder + avatar + ".bin?vercel-blob-delegation=d&vercel-blob-signature=s",
                        "sha256": avatar, "bytes": 594432000},
            "receipt": {"url": folder + receipt + ".json?vercel-blob-delegation=d&vercel-blob-signature=s",
                        "sha256": receipt, "bytes": 1045}}


def probe_json(total, width=1080, height=1920):
    return {"streams": [
        {"index": 0, "id": "0x1", "codec_type": "video", "codec_name": "h264", "width": width, "height": height,
         "r_frame_rate": "24/1", "nb_read_frames": str(total)},
        {"index": 1, "id": "0x2", "codec_type": "audio", "codec_name": "aac", "sample_rate": "48000", "channels": 1}]}


class Contract(unittest.TestCase):
    def test_exact_job_binds_audio_plan_and_provider_job(self):
        pcm = tone(6000)
        attestation, decoded, rows, total = bake.validate_job(bake_job(pcm), H, "runpod-job-1")
        self.assertEqual(decoded, pcm)
        self.assertEqual(total, 24)
        self.assertEqual(rows, [["vila", 0, 24]])
        self.assertEqual(attestation, {**bake_binding(), "jobId": "runpod-job-1",
                                       "pcmSha256": hashlib.sha256(pcm).hexdigest(),
                                       "planSha256": hashlib.sha256(canonical(rows).encode()).hexdigest(),
                                       "frameCount": 24})
        self.assertTrue(bake.requested(bake_job()))
        self.assertFalse(bake.requested({"schemaVersion": 1, "binding": {}}))
        self.assertFalse(bake.requested(None))

    def test_every_malformed_or_changed_field_is_rejected_with_a_fixed_code(self):
        pcm = tone(6000)
        valid = bake_job(pcm)
        def mutated(change):
            job = copy.deepcopy(valid)
            change(job)
            return job
        cases = [
            (mutated(lambda j: j.update(extra=1)), "invalid_bake_job"),
            (mutated(lambda j: j.update(op="lipsync")), "invalid_bake_job"),
            (mutated(lambda j: j.update(schemaVersion=True)), "invalid_bake_job"),
            (mutated(lambda j: j["binding"].update(releaseSha256="b" * 64)), "release_mismatch"),
            (mutated(lambda j: j["binding"].update(nonce=H)), "invalid_bake_binding"),
            (mutated(lambda j: j["binding"].update(dealerId="Vera")), "invalid_bake_binding"),
            (mutated(lambda j: j["binding"].update(requestId="")), "invalid_bake_binding"),
            (mutated(lambda j: j.update(ttlSeconds=0)), "invalid_job_lifetime"),
            (mutated(lambda j: j.update(ttlSeconds=901)), "invalid_job_lifetime"),
            (mutated(lambda j: j["audio"].update(sha256="b" * 64)), "audio_bytes_changed"),
            (mutated(lambda j: j["audio"].update(base64="not base64!")), "invalid_audio"),
            (mutated(lambda j: j["audio"].update(rate=16000)), "invalid_audio"),
            (mutated(lambda j: j["audio"].update(base64=base64.b64encode(b"\0\0\0").decode(),
                                                 sha256=hashlib.sha256(b"\0\0\0").hexdigest())), "invalid_audio"),
            (mutated(lambda j: j.update(karta=[["vila", 0, 23]])), "frame_plan_length_mismatch"),
            (mutated(lambda j: j.update(karta=[["vila", 0, 25]])), "frame_plan_length_mismatch"),
            (mutated(lambda j: j.update(karta=[["vila", 0, 24, 1]])), "invalid_frame_plan"),
            (mutated(lambda j: j.update(karta=[[1, 0, 24]])), "invalid_frame_plan"),
            (mutated(lambda j: j.update(karta=[])), "invalid_frame_plan"),
        ]
        for job, code in cases:
            with self.subTest(code=code):
                with self.assertRaisesRegex(ValueError, "^" + code + "$"):
                    bake.validate_job(job, H, "runpod-job-1")
        with self.assertRaisesRegex(ValueError, "invalid_provider_job"):
            bake.validate_job(valid, H, "bad id")

    def test_optional_bank_download_is_a_signed_read_of_exactly_the_bound_bank(self):
        pcm = tone(6000)
        valid = {**bake_job(pcm), "bankDownload": blob_bank()}
        self.assertEqual(bake.validate_job(valid, H, "runpod-job-1")[0]["avatarSha256"], H)
        for change, code in (
                (lambda d: d["archive"].update(sha256="b" * 64), "invalid_bank_download"),
                (lambda d: d["receipt"].update(url=d["receipt"]["url"].replace("/dragan/", "/vera-v1/")), "invalid_bank_origin"),
                (lambda d: d["archive"].update(url="https://engine.example/api/moving-speech/bank/" + H + "/archive"), "invalid_bank_origin"),
                (lambda d: d.update(extra=1), "invalid_bank_download")):
            job = copy.deepcopy(valid)
            change(job["bankDownload"])
            with self.subTest(code=code), self.assertRaisesRegex(ValueError, "^" + code + "$"):
                bake.validate_job(job, H, "runpod-job-1")
        self.assertTrue({"invalid_bank_download", "invalid_bank_origin", "bank_http_rejected"} <= bake.FAILURE_CODES)

    def test_audio_track_is_the_renderer_timeline_cut_to_the_last_frame(self):
        for size, frames in [(2, 18), (25998, 30), (26000, 31), (64000, 50), (57600, 46)]:
            with self.subTest(size=size):
                pcm = bytes(range(256)) * (size // 256) + bytes(size % 256)
                self.assertEqual(pcm_frames(len(pcm)), frames)
                track = bake.track_audio(pcm, frames)
                self.assertEqual(len(track), frames * 1000 * 2)
                self.assertEqual(track[:5280 * 2], bytes(5280 * 2))
                kept = min(len(pcm), len(track) - 5280 * 2)
                self.assertEqual(track[5280 * 2:5280 * 2 + kept], pcm[:kept])
                self.assertEqual(track[5280 * 2 + len(pcm):], bytes(len(track) - 5280 * 2 - len(pcm)))
        with self.assertRaisesRegex(ValueError, "frame_plan_length_mismatch"):
            bake.track_audio(b"\0\0", 19)

    def test_plan_must_start_and_end_on_the_rest_frame(self):
        mapping = {"vila": 0, "takes": {TAKE: [0, 1]}}
        plan = bake.check_plan(mapping, [[TAKE, 0, 2], ["vila", 0, 15], [TAKE, 0, 1]], 18)
        self.assertEqual([entry[2] for entry in plan[:2]], [0, 1])
        for rows in ([[TAKE, 1, 1], ["vila", 0, 17]], [["vila", 0, 17], [TAKE, 1, 1]]):
            with self.subTest(rows=rows), self.assertRaisesRegex(ValueError, "bake_edges_not_rest"):
                bake.check_plan(mapping, rows, 18)
        with self.assertRaisesRegex(ValueError, "invalid_frame_plan"):
            bake.check_plan(mapping, [[TAKE, 1, 2], ["vila", 0, 16]], 18)

    def test_output_probe_must_match_tracks_size_rate_and_frame_count(self):
        self.assertEqual(bake.check_probe(probe_json(46), 46),
                         {"frameCount": 46, "fps": 24, "width": 1080, "height": 1920,
                          "videoTrackId": 1, "audioTrackId": 2, "audioSampleRate": 48000})
        for change in (lambda p: p["streams"][0].update(nb_read_frames="45"),
                       lambda p: p["streams"][0].update(width=720),
                       lambda p: p["streams"][0].update(r_frame_rate="25/1"),
                       lambda p: p["streams"][0].update(id="0x2"),
                       lambda p: p["streams"][1].update(sample_rate="24000"),
                       lambda p: p["streams"][1].update(channels=2),
                       lambda p: p["streams"].reverse(),
                       lambda p: p["streams"].pop()):
            probe = probe_json(46)
            change(probe)
            with self.assertRaisesRegex(ValueError, "bake_output_invalid"):
                bake.check_probe(probe, 46)

    def test_streaming_recipe_is_unchanged_and_shared(self):
        self.assertEqual(engine.RENDER_ENVIRONMENT, dict(
            TRADAR="4", MIN_RUTOR="30", DEL="12", JAMNA="0.3", LAPP_CRF="20", OMP_NUM_THREADS="4",
            OPENBLAS_NUM_THREADS="4", MKL_NUM_THREADS="4", TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD="1",
            HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1"))
        self.assertIs(bake.RENDER_ENVIRONMENT, engine.RENDER_ENVIRONMENT)


class BankAndResult(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        root = Path(self.temporary.name)
        archive, receipt, expected = make_bank(root)
        self.store = root / "store"
        self.store.mkdir()
        shutil.copyfile(archive, self.store / (expected["avatarSha256"] + ".tar"))
        shutil.copyfile(receipt, self.store / (expected["bankReceiptSha256"] + ".json"))
        self.binding = {key: expected[key] for key in ("sourceSetSha256", "avatarSha256", "bankReceiptSha256")}
        self.pcm = tone(2)

    def tearDown(self):
        self.temporary.cleanup()

    def job(self, rows):
        return {"id": "runpod-job-1", "input": bake_job(self.pcm, rows, **self.binding)}

    async def run_bake(self, rows, render):
        with patch.object(bake, "verify_release", return_value=H), patch.object(bake, "verify_models", return_value=1):
            return await bake.run(self.job(rows), self.store, render=render)

    async def test_verified_bank_plan_and_output_return_the_bound_take(self):
        rows = [[TAKE, 0, 2], ["vila", 0, 15], [TAKE, 0, 1]]
        seen = []
        async def render(bank_root, avatar, plan_rows, pcm, out_dir):
            self.assertTrue((Path(bank_root) / "dragan" / "takes.json").is_file())
            seen.append((avatar, plan_rows, pcm))
            (Path(out_dir) / "take.mp4").write_bytes(b"synthetic-mp4")
            return probe_json(18), {"rutor_per_s": 41.5, "ms": 430}
        result = await self.run_bake(rows, render)
        self.assertEqual(seen, [("dragan", rows, self.pcm)])
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["attestation"]["jobId"], "runpod-job-1")
        self.assertEqual(result["attestation"]["frameCount"], 18)
        self.assertEqual(result["attestation"]["avatarSha256"], self.binding["avatarSha256"])
        video = result["video"]
        self.assertEqual(base64.b64decode(video.pop("base64")), b"synthetic-mp4")
        self.assertEqual(video, {"schemaVersion": 1, "frameCount": 18, "fps": 24, "width": 1080, "height": 1920,
                                 "videoTrackId": 1, "audioTrackId": 2, "audioSampleRate": 48000,
                                 "sha256": hashlib.sha256(b"synthetic-mp4").hexdigest(), "bytes": 13})
        json.dumps(result)

    async def test_a_cloud_bake_fetches_its_bank_and_verifies_it_like_a_mounted_one(self):
        rows = [[TAKE, 0, 2], ["vila", 0, 15], [TAKE, 0, 1]]
        job = self.job(rows)
        job["input"]["bankDownload"] = blob_bank(self.binding["avatarSha256"], self.binding["bankReceiptSha256"])
        fetched = []
        async def fetch(descriptor, binding, *, seconds):
            fetched.append((descriptor, binding["avatarSha256"], seconds))
            return self.store
        async def render(bank_root, avatar, plan_rows, pcm, out_dir):
            self.assertTrue((Path(bank_root) / "dragan" / "takes.json").is_file())
            (Path(out_dir) / "take.mp4").write_bytes(b"synthetic-mp4")
            return probe_json(18), {"rutor_per_s": 41.5, "ms": 430}
        with patch.object(bake, "verify_release", return_value=H), patch.object(bake, "verify_models", return_value=1):
            result = await bake.run(job, "/no-mounted-bank", render=render, fetch=fetch)
            self.assertEqual(result["status"], "complete")
            self.assertEqual(fetched, [(job["input"]["bankDownload"], self.binding["avatarSha256"], 600)])
            # The fetched bytes still pass the full bank verification: a changed archive never renders.
            (self.store / (self.binding["avatarSha256"] + ".tar")).write_bytes(b"changed")
            async def never(*args):
                raise AssertionError("render must not start")
            with self.assertRaisesRegex(ValueError, "bank_bytes_changed"):
                await bake.run(job, "/no-mounted-bank", render=never, fetch=fetch)

    async def test_plan_errors_stop_before_any_render(self):
        async def render(*args):
            raise AssertionError("render must not start")
        for rows, code in (([[TAKE, 1, 1], ["vila", 0, 17]], "bake_edges_not_rest"),
                           ([["clip-missing", 0, 18]], "invalid_frame_plan")):
            with self.subTest(code=code), self.assertRaisesRegex(ValueError, code):
                await self.run_bake(rows, render)
        self.binding["avatarSha256"] = "c" * 64
        with self.assertRaises(FileNotFoundError):
            await self.run_bake([["vila", 0, 18]], render)

    async def test_wrong_or_oversized_output_is_not_returned(self):
        async def short(bank_root, avatar, rows, pcm, out_dir):
            (Path(out_dir) / "take.mp4").write_bytes(b"x")
            return probe_json(17), {}
        with self.assertRaisesRegex(ValueError, "bake_output_invalid"):
            await self.run_bake([["vila", 0, 18]], short)
        async def large(bank_root, avatar, rows, pcm, out_dir):
            (Path(out_dir) / "take.mp4").write_bytes(bytes(bake.MAX_VIDEO_BYTES + 1))
            return probe_json(18), {}
        with self.assertRaisesRegex(ValueError, "bake_output_too_large"):
            await self.run_bake([["vila", 0, 18]], large)


class Transport(unittest.IsolatedAsyncioTestCase):
    async def test_serverless_routes_bake_after_stopping_a_retained_stream_engine(self):
        calls = []
        async def bake_run(job, store):
            calls.append(("bake", job["id"], store))
            return {"status": "complete", "video": {"sha256": H}}
        async def stream_run(*args):
            calls.append(("stream",))
            return "complete"
        async def close():
            calls.append(("close",))
        with patch.object(serverless.bake, "run", bake_run), patch.object(serverless, "run", stream_run), \
                patch.object(serverless._CACHE, "close", close):
            result = await serverless.handler({"id": "job-1", "input": bake_job()})
            self.assertEqual(result["status"], "complete")
            self.assertEqual(result["video"], {"sha256": H})
            self.assertEqual(result["diagnostics"]["outcome"], "complete")
            self.assertEqual(calls, [("close",), ("bake", "job-1", "/banks")])
            calls.clear()
            await serverless.handler({"id": "job-2", "input": {"schemaVersion": 1}})
            self.assertEqual(calls, [("stream",)])

    async def test_bake_failures_keep_fixed_codes_and_redact_everything_else(self):
        for error, code in ((ValueError("bake_edges_not_rest"), "bake_edges_not_rest"),
                            (ValueError("audio_bytes_changed"), "audio_bytes_changed"),
                            (ValueError("private /banks path"), "moving_worker_failed")):
            async def failed(*args, error=error):
                raise error
            async def close():
                return None
            with self.subTest(code=code), patch.object(serverless.bake, "run", failed), \
                    patch.object(serverless._CACHE, "close", close):
                result = await serverless.handler({"id": "job", "input": bake_job()})
                self.assertEqual({k: v for k, v in result.items() if k != "diagnostics"}, {"status": "failed", "code": code})
        self.assertFalse(serverless._ADMISSION.locked())

    def test_container_wrapper_rejects_envelopes_and_redacts(self):
        self.assertEqual(bake.handle({"id": "x"}, "/banks"), {"status": "failed", "code": "invalid_provider_envelope"})
        async def failed(*args):
            raise RuntimeError("private")
        with patch.object(bake, "run", failed):
            result = bake.handle({"id": "x", "input": {}}, "/banks")
        self.assertEqual(result["code"], "moving_worker_failed")
        self.assertNotIn("private", json.dumps(result))


def tools():
    try:
        import numpy  # noqa: F401
        import cv2  # noqa: F401
    except ImportError:
        return None
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    return (ffmpeg, ffprobe) if ffmpeg and ffprobe else None


class Composition(unittest.TestCase):
    """Real vendor Motor.utterance and compose with a stubbed model, real ffmpeg mux and probe."""
    W, H = 64, 96
    REGION = [40, 80, 88, 128]          # 2x coordinates, multiples of four → 1x rect 20,40 24x24

    @classmethod
    def setUpClass(cls):
        found = tools()
        if not found:
            raise unittest.SkipTest("NumPy, OpenCV, ffmpeg and ffprobe are required")
        cls.ffmpeg, cls.ffprobe = found
        import numpy as np
        import cv2
        cls.np, cls.cv2 = np, cv2
        backend = ModuleType("rorlig")
        backend.PAD_BEFORE_S, backend.FPS = 0.22, 24
        backend.SHARP, backend.SHARP_SIGMA = 1.5, 1.0
        def paste_small(face, mm, region2x):
            xs, ys, xe, ye = mm["region"]
            return cv2.resize(face.astype(np.float32), ((xe - xs) // 2, (ye - ys) // 2), interpolation=cv2.INTER_AREA)
        def bgr_to_yuv(bgr):
            b, g, r = bgr[..., 0], bgr[..., 1], bgr[..., 2]
            yl = 0.2126 * r + 0.7152 * g + 0.0722 * b
            h, w = yl.shape
            U = (128.0 + (b - yl) / 1.8556 * (224.0 / 255.0)).reshape(h // 2, 2, w // 2, 2).mean((1, 3))
            V = (128.0 + (r - yl) / 1.5748 * (224.0 / 255.0)).reshape(h // 2, 2, w // 2, 2).mean((1, 3))
            return 16.0 + yl * (219.0 / 255.0), U, V
        def ramp(i, n):   # rorlig.ramp: two pure frames in, one out
            return 0.0 if i < 2 or i >= n - 1 else 1.0
        backend.paste_small, backend.bgr_to_yuv, backend.ramp = paste_small, bgr_to_yuv, ramp
        backend.talvikt = lambda y, rate, total: np.ones(total)
        backend.generate = lambda latents, chunks: iter([np.full((256, 256, 3), 250 - k, np.uint8) for k in range(len(chunks))])
        torch = ModuleType("torch")
        torch.stack = lambda values: np.stack(values)
        spec = importlib.util.spec_from_file_location("moving_motor_bake_test", ROOT / "vendor/motor.py")
        cls.motor = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"rorlig": backend, "torch": torch}), patch.object(sys, "path", sys.path.copy()):
            spec.loader.exec_module(cls.motor)

    def avatar(self, count=12):
        np = self.np
        A = self.motor.Avatar.__new__(self.motor.Avatar)
        A.info = {"vila": 0, "takes": {"clip-idle": list(range(count))}}
        A.takes = A.info["takes"]
        A.w, A.h = self.W, self.H
        A.frames = [(np.full((self.H, self.W), 60 + 10 * i, np.uint8), np.full((self.H // 2, self.W // 2), 100 + i, np.uint8),
                     np.full((self.H // 2, self.W // 2), 150 - i, np.uint8)) for i in range(count)]
        A.meta = [{"region": list(self.REGION), "bbox": list(self.REGION)} for _ in range(count)]
        mask = np.zeros((24, 24), np.float32)
        mask[4:20, 4:20] = 1.0
        A.mask = [mask] * count
        A._bias = [np.zeros((24, 24, 3), np.float32)] * count
        A._reg = [np.zeros((48, 48, 3), np.uint8)] * count
        A.lat = np.zeros((count, 1))
        return A

    def renderer(self, A, pool):
        renderer = self.motor.Motor.__new__(self.motor.Motor)
        renderer.av = {"vera": A}
        renderer.pool = pool
        return renderer

    def test_full_size_composition_is_vendor_compose_before_its_patch_resize(self):
        np, cv2 = self.np, self.cv2
        A = self.avatar()
        face = np.random.default_rng(7).integers(0, 255, (256, 256, 3)).astype(np.float32)
        raw, rect = self.motor.compose(A, 3, face, 0.8)
        planes, full_rect = bake.make_compose_full(self.motor)(A, 3, face, 0.8)
        self.assertEqual(full_rect, rect)
        Yl = cv2.resize(planes[0], (256, 256), interpolation=cv2.INTER_LINEAR)
        Ul = cv2.resize(planes[1], (128, 128), interpolation=cv2.INTER_LINEAR)
        Vl = cv2.resize(planes[2], (128, 128), interpolation=cv2.INTER_LINEAR)
        self.assertEqual(raw[:256 * 256], Yl.tobytes())
        self.assertEqual(raw[256 * 512:256 * 512 + 128 * 128], Ul.tobytes())
        self.assertEqual(raw[256 * 512 + 256 * 128:256 * 512 + 256 * 128 + 128 * 128], Vl.tobytes())

    def test_paste_changes_only_the_mouth_region(self):
        np = self.np
        A = self.avatar()
        planes = (np.full((24, 24), 7, np.uint8), np.full((12, 12), 8, np.uint8), np.full((12, 12), 9, np.uint8))
        out = np.frombuffer(bake.paste(A.frames[2], planes, [20, 40, 24, 24]), np.uint8)
        Y = out[:self.W * self.H].reshape(self.H, self.W)
        base = A.frames[2][0]
        self.assertTrue((Y[40:64, 20:44] == 7).all())
        Y = Y.copy()
        Y[40:64, 20:44] = base[40:64, 20:44]
        self.assertTrue((Y == base).all())
        self.assertEqual(bake.paste(A.frames[2]), A.frames[2][0].tobytes() + A.frames[2][1].tobytes() + A.frames[2][2].tobytes())
        with self.assertRaisesRegex(ValueError, "bake_render_failed"):
            bake.paste(A.frames[2], planes, [21, 40, 24, 24])

    def decode(self, path):
        np = self.np
        raw = subprocess.run([self.ffmpeg, "-v", "error", "-i", str(path), "-map", "0:v:0", "-f", "rawvideo",
                              "-pix_fmt", "yuv420p", "-"], check=True, capture_output=True).stdout
        size = self.W * self.H * 3 // 2
        frames = [raw[i:i + size] for i in range(0, len(raw), size)]
        audio = np.frombuffer(subprocess.run([self.ffmpeg, "-v", "error", "-i", str(path), "-map", "0:a:0", "-f", "s16le",
                                              "-ac", "1", "-ar", "48000", "-"], check=True, capture_output=True).stdout, np.int16)
        return frames, audio.astype(np.float64)

    def test_real_utterance_writes_rest_edged_full_frames_with_the_exact_audio(self):
        np = self.np
        A = self.avatar()
        pcm = tone(6000)                       # 0.25 s line → 24 frames with 0.22 s lead
        total = pcm_frames(len(pcm))
        self.assertEqual(total, 24)
        rows = [["clip-idle", 0, 12]] + [["clip-idle", frame, 1] for frame in range(11, -1, -1)]
        lossless = lambda path, w, h: subprocess.Popen(
            [self.ffmpeg, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{w}x{h}", "-r", "24",
             "-i", "-", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv420p", str(path)],
            stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
        with tempfile.TemporaryDirectory() as directory, ThreadPoolExecutor(4) as pool, \
                patch.object(self.motor, "audio_chunks", return_value=(np.zeros(1), np.zeros((total, 1)))):
            compose_before, encode_before = self.motor.compose, self.motor.encode
            probed, measurement = bake.render_take(self.motor, self.renderer(A, pool), "vera", rows, pcm, directory,
                                                   open_encoder=lossless, ffmpeg=self.ffmpeg, ffprobe=self.ffprobe)
            self.assertIs(self.motor.compose, compose_before)
            self.assertIs(self.motor.encode, encode_before)
            self.assertEqual(bake.check_probe(probed, total, self.W, self.H)["frameCount"], 24)
            self.assertIsNotNone(measurement["ms"])
            frames, audio = self.decode(Path(directory) / "take.mp4")
        self.assertEqual(len(frames), total)
        plan = list(range(12)) + list(range(11, -1, -1))
        # Seams: the first and last frame are the bank's rest frame, and the renderer
        # leaves the first two and the last frame untouched (exact bank bytes).
        self.assertEqual(frames[0], bake.paste(A.frames[0]))
        self.assertEqual(frames[total - 1], bake.paste(A.frames[0]))
        self.assertEqual(frames[1], bake.paste(A.frames[plan[1]]))
        for k in range(2, total - 1):
            base = np.frombuffer(bake.paste(A.frames[plan[k]]), np.uint8)
            got = np.frombuffer(frames[k], np.uint8)
            Y, Yb = got[:self.W * self.H].reshape(self.H, self.W), base[:self.W * self.H].reshape(self.H, self.W)
            self.assertFalse((Y[44:60, 24:40] == Yb[44:60, 24:40]).all(), k)   # mouth blended in
            outside = Y.copy()
            outside[40:64, 20:44] = Yb[40:64, 20:44]
            self.assertTrue((outside == Yb).all(), k)                          # nothing else changes
        # Audio: exactly as long as the video (one AAC frame tolerance), silent lead, line at 0.22 s.
        self.assertLessEqual(abs(len(audio) - 48000 * total / 24), 1024)
        rms = lambda a, b: float(np.sqrt(np.mean(audio[int(a * 48000):int(b * 48000)] ** 2)))
        self.assertLess(rms(0.0, 0.18), 200)
        self.assertGreater(rms(0.26, 0.44), 4000)
        self.assertLess(rms(0.52, 0.95), 200)

    def test_vendor_utterance_aborts_at_its_next_chunk_and_the_same_motor_renders_the_next_one(self):
        """The streaming child (engine.serve_engine) around the real vendor Motor.utterance: an abort stops
        the render at its next chunk, the GPU thread and pool are drained, and the same Motor renders again."""
        np = self.np
        A = self.avatar()
        frames_of = lambda pcm16, rate: (np.zeros(1), np.zeros((pcm_frames(len(pcm16)), 1)))
        fast = self.motor.R.generate
        def slow(latents, chunks):
            for face in fast(latents, chunks):
                time.sleep(.01)
                yield face
        parent, child = multiprocessing.Pipe()
        stop = threading.Event()
        pcm = tone(48000)                      # 66 frames: six chunks
        rows = [["clip-idle", 0, 12]] * 5 + [["clip-idle", 0, 6]]
        with ThreadPoolExecutor(4) as pool, patch.object(self.motor, "audio_chunks", side_effect=frames_of), \
                patch.object(self.motor, "encode", lambda raws: b"h264" * len(raws)), \
                patch.object(self.motor.R, "generate", slow):
            renderer = self.renderer(A, pool)
            def child_loop():
                with contextlib.suppress(EOFError, OSError):
                    engine.serve_engine(child, renderer, "vera", SimpleNamespace(cuda=SimpleNamespace(is_initialized=lambda: False)),
                                        {"rutor_per_s": 45, "forsta_bit_ms": 20}, stop, alive=lambda: None)
            server = threading.Thread(target=child_loop, daemon=True)
            server.start()
            try:
                self.assertEqual(parent.recv()[1], "ready")
                parent.send((0, "render", ({"karta": rows, "fran_ruta": 0}, pcm)))
                generation, meta, _ = parent.recv()
                self.assertEqual((generation, meta["t"], meta["fran"]), (0, "lapp", 0))
                stop.set()
                seen = 1
                while (message := parent.recv())[1]["t"] == "lapp":
                    seen += 1
                self.assertEqual(message[1]["t"], "aborted")
                self.assertLess(seen, 6, "the rest of the utterance is not rendered")
                self.assertFalse([t for t in threading.enumerate() if t.name.endswith("(gpu)") and t.is_alive()])
                parent.send((0, "release", None))
                self.assertEqual(parent.recv(), (0, "idle", None))
                stop.clear()                   # ProcessEngine.begin clears it before every render
                parent.send((1, "prepare", None))
                generation, kind, measurement = parent.recv()
                self.assertEqual((generation, kind), (1, "ready"))
                self.assertGreater(measurement["rutor_per_s"], 0)
                parent.send((1, "render", ({"karta": rows, "fran_ruta": 0}, pcm)))
                starts = []
                while (message := parent.recv())[1]["t"] == "lapp":
                    starts.append(message[1]["fran"])
                self.assertEqual(starts, [0, 12, 24, 36, 48, 60])
                self.assertEqual((message[0], message[1]["t"], message[1]["rutor"]), (1, "done", 66))
            finally:
                parent.close()
                server.join(5)

    def test_renderer_failure_or_short_output_never_returns_a_take(self):
        np = self.np
        A = self.avatar()
        pcm = tone(6000)
        rows = [["clip-idle", 0, 24]]
        with tempfile.TemporaryDirectory() as directory, ThreadPoolExecutor(2) as pool, \
                patch.object(self.motor, "audio_chunks", return_value=(np.zeros(1), np.zeros((24, 1)))):
            with self.assertRaises(ValueError):   # 12-frame take cannot carry a 24-frame plan
                bake.render_take(self.motor, self.renderer(A, pool), "vera", rows, pcm, directory,
                                 open_encoder=lambda *a: (_ for _ in ()).throw(AssertionError("no encoder")),
                                 ffmpeg=self.ffmpeg, ffprobe=self.ffprobe)
            self.assertFalse((Path(directory) / "take.mp4").exists())


if __name__ == "__main__":
    unittest.main()
