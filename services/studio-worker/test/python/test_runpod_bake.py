"""Dealer Factory's RunPod bake caller against the real worker contract, without GPU, network or keys.

The worker modules (services/moving-gpu-worker) are imported directly: the caller's
job must pass the worker's validator, a synthetic prepared bank must pass the
worker's verify_bank, and the worker's own result must pass the caller's checks.
Run by runpod-bake.test.mjs (python -B -m unittest discover -s services/studio-worker/test/python).
"""
import asyncio
import base64
import copy
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import types
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[4]
WORKER = REPO / "services" / "moving-gpu-worker"
FACTORY = REPO / "services" / "studio-worker" / "dealer-factory"
sys.path.insert(0, str(WORKER))
sys.path.insert(0, str(FACTORY))
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:   # speech.py imports requests at module level; no call is made here
        sys.modules["requests"] = types.ModuleType("requests")

import bake as worker_bake  # noqa: E402
import frame_contract  # noqa: E402
import contracts as worker_contracts  # noqa: E402
from dealer_factory import runpod_bake as caller  # noqa: E402
from dealer_factory import speech  # noqa: E402

RELEASE = "e" * 64
VIDEO_ID = "11111111-2222-3333-4444-555555555555"
TAKE = "clip-" + VIDEO_ID


def make_prepared_bank(directory, frames=30, rest=0, avatar="vera-v1"):
    """A synthetic prepared bank in the GPU prep's output layout, valid for the worker's verify_bank."""
    canonical = worker_contracts.canonical
    source = {"schemaVersion": 1, "dealerId": avatar, "workerAvatar": avatar,
              "clips": [{"videoId": VIDEO_ID, "take": TAKE, "sha256": "a" * 64, "bytes": 100,
                         "fps": 24, "frameCount": frames, "width": 1080, "height": 1920}],
              "rest": {"videoId": VIDEO_ID, "frame": rest}}
    source["sourceSetSha256"] = hashlib.sha256(canonical(source).encode()).hexdigest()
    mapping = {"pool": frames, "vila": rest, "segs": [frames], "takes": {TAKE: list(range(frames))},
               "sourceSetSha256": source["sourceSetSha256"]}
    meta = {"frames": frames, "size": [1080, 1920], "missing": 0, "per_frame": [{}] * frames}
    files = {"pool.mp4": b"synthetic", "sources.json": canonical(source).encode(), "takes.json": canonical(mapping).encode(),
             "prep/meta.json": canonical(meta).encode(), "prep/latents.pt": b"never-loaded",
             "prep/masks.npz": b"synthetic", "prep/bias.npz": b"synthetic"}
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / f"{avatar}.tar"
    with tarfile.open(archive, "w") as tar:
        for name, value in files.items():
            member = tarfile.TarInfo(f"{avatar}/{name}")
            member.size = len(value)
            tar.addfile(member, io.BytesIO(value))
    receipt = {"status": "prepared", "dealerId": avatar, "workerAvatar": avatar,
               "sourceSetSha256": source["sourceSetSha256"], "avatarSha256": worker_contracts.digest(archive),
               "poolFrames": frames, "clips": 1, "visualApproval": False,
               "files": {name: hashlib.sha256(value).hexdigest() for name, value in files.items()}}
    (directory / "bank-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return directory


def worker_store(bank_dir, store):
    """The same two files under the worker's hash names (MOVING_BANK_STORE)."""
    bank = caller.read_bank(bank_dir)
    store.mkdir(exist_ok=True)
    shutil.copyfile(bank_dir / bank["files"]["archive"], store / (bank["receipt"]["avatarSha256"] + ".tar"))
    shutil.copyfile(bank_dir / bank["files"]["receipt"], store / (bank["receiptSha256"] + ".json"))
    return bank


def pcm_of(samples):
    return bytes(range(256)) * (samples * 2 // 256) + bytes(samples * 2 % 256)


class FrameContract(unittest.TestCase):
    def test_caller_mirrors_the_worker_frame_contract(self):
        self.assertEqual((caller.PCM_RATE, caller.FPS, caller.LEAD_SAMPLES, caller.TRAIL_SAMPLES, caller.SAMPLES_PER_FRAME),
                         (frame_contract.PCM_RATE, frame_contract.FPS, frame_contract.LEAD_SAMPLES,
                          frame_contract.TRAIL_SAMPLES, frame_contract.SAMPLES_PER_FRAME))
        self.assertEqual((caller.MAX_FRAMES, caller.MAX_PCM_BYTES), (worker_contracts.MAX_FRAMES, worker_contracts.MAX_PCM_BYTES))
        self.assertEqual((caller.WIDTH, caller.HEIGHT, caller.AUDIO_RATE, caller.VIDEO_TRACK_ID, caller.AUDIO_TRACK_ID),
                         (worker_bake.WIDTH, worker_bake.HEIGHT, worker_bake.AUDIO_RATE,
                          worker_bake.VIDEO_TRACK_ID, worker_bake.AUDIO_TRACK_ID))
        for size in (2, 25998, 26000, 26002, 57600, 64000, 1_200_000):
            self.assertEqual(caller.pcm_frames(size), frame_contract.pcm_frames(size))
        self.assertEqual(caller.canonical([["clip-å", 0, 1]]), worker_contracts.canonical([["clip-å", 0, 1]]))


class Talbas(unittest.TestCase):
    sources = {"rest": {"videoId": VIDEO_ID, "frame": 0}, "clips": [{"videoId": VIDEO_ID, "frameCount": 168}]}

    def test_pingpong_starts_and_ends_on_rest_and_never_jumps(self):
        for total in (18, 46, 47, 114, 335):
            with self.subTest(total=total):
                rows = caller.talbas_rows(self.sources, total)
                frames = caller.expand_rows(self.sources, rows)
                self.assertEqual(len(frames), total)
                self.assertEqual(frames[0], (TAKE, 0))
                self.assertEqual(frames[-1], (TAKE, 0))
                steps = {b[1] - a[1] for a, b in zip(frames, frames[1:])}
                self.assertLessEqual(steps, {-1, 0, 1})
                self.assertEqual(sum(1 for a, b in zip(frames, frames[1:]) if a == b), 1 - total % 2)
        self.assertEqual(caller.talbas_rows(self.sources, 6), [[TAKE, 0, 3], [TAKE, 2, 1], [TAKE, 1, 1], [TAKE, 0, 1]])

    def test_late_rest_frame_runs_backwards_and_too_long_lines_fail(self):
        late = {"rest": {"videoId": VIDEO_ID, "frame": 167}, "clips": [{"videoId": VIDEO_ID, "frameCount": 168}]}
        frames = caller.expand_rows(late, caller.talbas_rows(late, 46))
        self.assertEqual((frames[0][1], frames[-1][1], min(f for _, f in frames)), (167, 167, 145))
        with self.assertRaisesRegex(ValueError, "talbas_too_short"):
            caller.talbas_rows(self.sources, 338)
        with self.assertRaisesRegex(ValueError, "talbas_too_long"):
            caller.talbas_rows(self.sources, 601)
        self.assertEqual(caller.talbas_rows(self.sources, 46, "vila"), [["vila", 0, 46]])
        with self.assertRaisesRegex(ValueError, "invalid_talbas_mode"):
            caller.talbas_rows(self.sources, 46, "loop")


class RoundTrip(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bank_dir = make_prepared_bank(self.root / "prepared")
        self.bank = worker_store(self.bank_dir, self.root / "store")
        self.pcm = pcm_of(28800)                          # 1,2 s line → 46 frames

    def tearDown(self):
        self.temporary.cleanup()

    def job(self, rows=None):
        total = caller.pcm_frames(len(self.pcm))
        rows = rows or caller.talbas_rows(self.bank["sources"], total)
        return caller.build_job(self.bank, RELEASE, rows, self.pcm, request_id="vera-v1-placebets-1")

    async def worker_result(self, job_input, job_id="runpod-1", mp4=b"synthetic-mp4"):
        async def render(bank_root, avatar, rows, pcm, out_dir):
            (Path(out_dir) / "take.mp4").write_bytes(mp4)
            total = worker_bake.plan_total(rows)
            return {"streams": [
                {"index": 0, "id": "0x1", "codec_type": "video", "codec_name": "h264", "width": 1080, "height": 1920,
                 "r_frame_rate": "24/1", "nb_read_frames": str(total)},
                {"index": 1, "id": "0x2", "codec_type": "audio", "codec_name": "aac", "sample_rate": "48000", "channels": 1}]}, {}
        with patch.object(worker_bake, "verify_release", return_value=RELEASE), \
                patch.object(worker_bake, "verify_models", return_value=1):
            return await worker_bake.run({"id": job_id, "input": job_input}, self.root / "store", render=render)

    async def test_caller_job_passes_the_worker_and_the_worker_result_passes_the_caller(self):
        job_input = self.job()
        self.assertEqual(json.loads(json.dumps(job_input)), job_input)
        attestation, pcm, rows, total = worker_bake.validate_job(job_input, RELEASE, "runpod-1")
        self.assertEqual((pcm, total), (self.pcm, 46))
        self.assertEqual(attestation, caller.expected_attestation(job_input, "runpod-1"))
        output = await self.worker_result(job_input)
        data, video = caller.verify_result(json.loads(json.dumps(output)), job_input, "runpod-1")
        self.assertEqual(data, b"synthetic-mp4")
        self.assertEqual(video["frameCount"], 46)
        self.assertEqual(video["sha256"], hashlib.sha256(b"synthetic-mp4").hexdigest())

    async def test_worker_rejects_a_caller_plan_that_leaves_the_rest_frame(self):
        rows = [["vila", 0, 45], [TAKE, 5, 1]]
        with self.assertRaisesRegex(ValueError, "bake_edges_not_rest"):
            await self.worker_result(self.job(rows))

    async def test_caller_refuses_any_result_not_bound_to_its_job(self):
        job_input = self.job()
        output = await self.worker_result(job_input)
        for change, message in ((lambda o: o["attestation"].update(jobId="other"), "attestering"),
                                (lambda o: o["attestation"].update(pcmSha256="0" * 64), "attestering"),
                                (lambda o: o["attestation"].update(avatarSha256="0" * 64), "attestering"),
                                (lambda o: o["video"].update(base64=base64.b64encode(b"other").decode()), "kontraktet"),
                                (lambda o: o["video"].update(frameCount=45), "kontraktet"),
                                (lambda o: o["video"].update(base64="!!"), "base64"),
                                (lambda o: o.update(status="failed", code="bake_render_failed"), "bake_render_failed")):
            changed = copy.deepcopy(output)
            change(changed)
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                caller.verify_result(changed, job_input, "runpod-1")
        with self.assertRaisesRegex(RuntimeError, "attestering"):
            caller.verify_result(output, job_input, "runpod-2")

    def test_bank_reader_rejects_changed_or_unprepared_banks(self):
        archive = self.bank_dir / "vera-v1.tar"
        receipt = json.loads((self.bank_dir / "bank-receipt.json").read_text())
        (self.bank_dir / "bank-receipt.json").write_text(json.dumps({**receipt, "status": "pool-only"}))
        with self.assertRaisesRegex(ValueError, "bank_not_prepared"):
            caller.read_bank(self.bank_dir)
        (self.bank_dir / "bank-receipt.json").write_text(json.dumps(receipt))
        archive.write_bytes(archive.read_bytes() + bytes(512))
        with self.assertRaisesRegex(ValueError, "bank_bytes_changed"):
            caller.read_bank(self.bank_dir)


class Declaration(unittest.TestCase):
    def test_declaration_is_embedded_av_pending_and_bound_to_the_take(self):
        decl = caller.declaration(admin_id="vera-v1", line="placebets", text=speech.SWEDISH_LINES["placebets"],
                                  video_sha256="b" * 64, frame_count=46, language="sv")
        self.assertEqual(decl, {"schemaVersion": 2, "sourceKind": "embedded-mp4-av", "dealerId": "vera-v1",
                                "lineId": "placebets", "takeId": "take-1", "language": "sv",
                                "exactText": "Lägg era insatser, tack.", "videoSha256": "b" * 64, "fps": 24,
                                "frameCount": 46, "videoTrackId": 1, "audioTrackId": 2, "entryPose": "VILA",
                                "exitPose": "VILA", "source": {"status": "pending"}, "review": {"status": "pending"}})


def ffmpeg_tools():
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    return (ffmpeg, ffprobe) if ffmpeg and ffprobe else None


@unittest.skipUnless(ffmpeg_tools(), "ffmpeg and ffprobe are required")
class EndToEndWithoutGpu(unittest.TestCase):
    """TTS and RunPod stubbed; ffmpeg makes real audio, a real 1080x1920 MP4 and the local checks."""

    def test_one_line_is_baked_written_declared_and_journaled(self):
        ffmpeg, ffprobe = ffmpeg_tools()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            bank_dir = make_prepared_bank(root / "prepared", frames=60)
            worker_store(bank_dir, root / "store")
            dealer_dir = root / "dealer_outputs" / "vera"
            dealer_dir.mkdir(parents=True)

            def tts(api_key, voice_id, text, dst, model_id, voice_settings):
                self.assertEqual((api_key, voice_id, model_id, voice_settings["stability"]),
                                 ("test-key", "voice-1", "eleven_multilingual_v2", 0.6))
                subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i",
                                "sine=frequency=330:sample_rate=44100:duration=1.2,adelay=300:all=1,apad=pad_dur=0.3",
                                "-ac", "1", "-c:a", "libmp3lame", "-b:a", "128k", str(dst)], check=True)
                return dst

            async def render(bank_root, avatar, rows, pcm, out_dir):
                total = worker_bake.plan_total(rows)
                wav = Path(out_dir) / "audio.wav"
                worker_bake.write_wav(wav, worker_bake.track_audio(pcm, total))
                take = Path(out_dir) / "take.mp4"
                subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=1080x1920:r=24",
                                "-i", str(wav), "-map", "0:v:0", "-map", "1:a:0", "-frames:v", str(total),
                                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                                "-c:a", "aac", "-ar", "48000", "-ac", "1", "-movflags", "+faststart", str(take)], check=True)
                return worker_bake.probe(ffprobe, take), {"rutor_per_s": 40.0, "ms": 1000}

            def submit(job_input):
                with patch.object(worker_bake, "verify_release", return_value=RELEASE), \
                        patch.object(worker_bake, "verify_models", return_value=1):
                    output = asyncio.run(worker_bake.run({"id": "runpod-9", "input": job_input}, root / "store", render=render))
                return "runpod-9", json.loads(json.dumps(output)), {"executionTime": 1234, "delayTime": 50, "workerId": "w"}

            with patch.object(speech, "elevenlabs_tts", tts):
                result = caller.bake_line(dealer_dir=dealer_dir, name="vera", line="placebets", bank_dir=bank_dir,
                                          release_sha256=RELEASE, admin_id="vera-v1", elevenlabs_key="test-key",
                                          voice_id="voice-1", model_id="eleven_multilingual_v2",
                                          voice_settings=caller.PROVEN_VOICE_SETTINGS, submit=submit, log=lambda _: None)
            out = dealer_dir / "generated" / "speech-runpod"
            take = out / "vera_placebets-sv-1.mp4"
            self.assertEqual(result["status"], "done")
            self.assertTrue(take.is_file())
            sha = hashlib.sha256(take.read_bytes()).hexdigest()
            declarations = json.loads((out / "speech_declarations.json").read_text(encoding="utf-8"))
            self.assertEqual(declarations["vera_placebets-sv-1.mp4"]["videoSha256"], sha)
            frames = declarations["vera_placebets-sv-1.mp4"]["frameCount"]
            # 1,2 s tone after silence trimming + 0,75 s worker padding → about 47 frames, not whole idle loops.
            self.assertTrue(44 <= frames <= 50, frames)
            journal = json.loads((out / "bake_journal.json").read_text(encoding="utf-8"))
            self.assertEqual(journal[-1]["runpod"], {"jobId": "runpod-9", "executionTime": 1234, "delayTime": 50, "workerId": "w"})
            self.assertEqual(journal[-1]["talbas"], "pingpong")
            self.assertNotIn("test-key", json.dumps(journal) + json.dumps(declarations))
            job = json.loads((out / "_work" / "placebets" / "job.json").read_text(encoding="utf-8"))
            self.assertEqual(job["id"], "runpod-9")


if __name__ == "__main__":
    unittest.main()
