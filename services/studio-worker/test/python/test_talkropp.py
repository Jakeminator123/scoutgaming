"""Talbas `talkropp`: the bank holds the idle clip (VILA) and the dealer's generated speaking body, and a baked take
runs VILA → back and forth over the body → VILA. Without GPU, network or keys; the worker modules
(services/moving-gpu-worker) judge the plan exactly as they would on the GPU. Run by runpod-bake.test.mjs.
"""
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import types
import unittest
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "services" / "moving-gpu-worker"))
sys.path.insert(0, str(REPO / "services" / "studio-worker" / "dealer-factory"))
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:
        sys.modules["requests"] = types.ModuleType("requests")

import bake as worker_bake  # noqa: E402
import contracts as worker_contracts  # noqa: E402
from dealer_factory import runpod_bake as rb  # noqa: E402
from dealer_factory import speech_series as ss  # noqa: E402
from test_runpod_bake import RELEASE, make_prepared_bank, pcm_of, worker_store  # noqa: E402

IDLE = "11111111-2222-3333-4444-555555555555"
BODY = "99999999-2222-3333-4444-555555555555"
VOICE = {"provider": "elevenlabs", "voiceId": "voice-1", "modelId": "eleven_multilingual_v2",
         "settings": dict(rb.PROVEN_VOICE_SETTINGS)}


def make_talkropp_bank(directory, idle_frames=120, body_frames=240, avatar="vera-v1"):
    """A prepared two-clip bank (idle + speaking body) in the GPU prep's layout, valid for the worker's verify_bank."""
    canonical = worker_contracts.canonical
    clip = lambda vid, n: {"videoId": vid, "take": "clip-" + vid, "sha256": hashlib.sha256(vid.encode()).hexdigest(),
                           "bytes": 100, "fps": 24, "frameCount": n, "width": 1080, "height": 1920}
    source = {"schemaVersion": 1, "dealerId": avatar, "workerAvatar": avatar,
              "clips": sorted([clip(IDLE, idle_frames), clip(BODY, body_frames)], key=lambda c: c["videoId"]),
              "rest": {"videoId": IDLE, "frame": 0}}
    source["sourceSetSha256"] = hashlib.sha256(canonical(source).encode()).hexdigest()
    frames = idle_frames + body_frames
    mapping = {"pool": frames, "vila": 0, "segs": [frames],
               "takes": {"clip-" + IDLE: list(range(idle_frames)), "clip-" + BODY: list(range(idle_frames, frames))},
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
               "poolFrames": frames, "clips": 2, "visualApproval": False,
               "files": {name: hashlib.sha256(value).hexdigest() for name, value in files.items()}}
    (directory / "bank-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    return directory


SOURCES = {"rest": {"videoId": IDLE, "frame": 0},
           "clips": [{"videoId": IDLE, "frameCount": 120}, {"videoId": BODY, "frameCount": 240}]}


class TalkroppPlan(unittest.TestCase):
    def test_starts_and_ends_on_the_exact_rest_frame_and_moves_one_frame_at_a_time_over_the_body(self):
        for total in (1, 2, 3, 18, 46, 47, 114, 335, 479):
            with self.subTest(total=total):
                rows = rb.talbas_rows(SOURCES, total, "talkropp")
                frames = rb.expand_rows(SOURCES, rows)
                self.assertEqual(len(frames), total)
                self.assertEqual(rows[0][0], "vila")
                self.assertEqual(rows[-1][0], "vila")
                inner = frames[1:-1]
                self.assertTrue(all(take == "clip-" + BODY and frame >= 1 for take, frame in inner))
                if inner:
                    self.assertEqual((inner[0][1], inner[-1][1]), (1, 1))
                self.assertLessEqual({b[1] - a[1] for a, b in zip(inner, inner[1:])}, {-1, 0, 1})
        self.assertEqual(rb.talbas_rows(SOURCES, 6, "talkropp"),
                         [["vila", 0, 1], ["clip-" + BODY, 1, 2], ["clip-" + BODY, 2, 1], ["clip-" + BODY, 1, 1], ["vila", 0, 1]])

    def test_no_loop_and_no_guess_when_the_body_is_too_short_or_missing(self):
        with self.assertRaisesRegex(ValueError, "talbas_too_short"):
            rb.talbas_rows(SOURCES, 481, "talkropp")
        rb.talbas_rows(SOURCES, 480, "talkropp")
        only_idle = {"rest": SOURCES["rest"], "clips": SOURCES["clips"][:1]}
        with self.assertRaisesRegex(ValueError, "talbas_talkropp_missing"):
            rb.talbas_rows(only_idle, 46, "talkropp")
        # The existing modes still read only the idle clip, also in a two-clip bank.
        self.assertEqual(rb.expand_rows(SOURCES, rb.talbas_rows(SOURCES, 5))[0], ("clip-" + IDLE, 0))


class TalkroppWorker(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bank_dir = make_talkropp_bank(self.root / "prepared")
        self.bank = worker_store(self.bank_dir, self.root / "store")
        self.pcm = pcm_of(28800)  # 1,2 s → 46 frames

    def tearDown(self):
        self.temporary.cleanup()

    async def test_the_worker_accepts_the_talkropp_plan_and_its_result_passes_the_caller(self):
        total = rb.pcm_frames(len(self.pcm))
        rows = rb.talbas_rows(self.bank["sources"], total, "talkropp")
        job_input = rb.build_job(self.bank, RELEASE, rows, self.pcm, request_id="vera-v1-placebets-sv-1")
        seen = {}

        async def render(bank_root, avatar, plan_rows, pcm, out_dir):
            seen["rows"] = plan_rows
            (Path(out_dir) / "take.mp4").write_bytes(b"synthetic-mp4")
            n = worker_bake.plan_total(plan_rows)
            return {"streams": [
                {"index": 0, "id": "0x1", "codec_type": "video", "codec_name": "h264", "width": 1080, "height": 1920,
                 "r_frame_rate": "24/1", "nb_read_frames": str(n)},
                {"index": 1, "id": "0x2", "codec_type": "audio", "codec_name": "aac", "sample_rate": "48000", "channels": 1}]}, {}
        with patch.object(worker_bake, "verify_release", return_value=RELEASE), \
                patch.object(worker_bake, "verify_models", return_value=1):
            output = await worker_bake.run({"id": "local-1", "input": job_input}, self.root / "store", render=render)
        data, video = rb.verify_result(json.loads(json.dumps(output)), job_input, "local-1")
        self.assertEqual((data, video["frameCount"]), (b"synthetic-mp4", 46))
        self.assertEqual(seen["rows"], rows)

    async def test_the_worker_refuses_a_plan_that_starts_on_the_body_instead_of_the_rest_frame(self):
        rows = [["clip-" + BODY, 0, 45], ["vila", 0, 1]]
        job_input = rb.build_job(self.bank, RELEASE, rows, self.pcm, request_id="vera-v1-placebets-sv-1")
        with patch.object(worker_bake, "verify_release", return_value=RELEASE), \
                patch.object(worker_bake, "verify_models", return_value=1), \
                self.assertRaisesRegex(ValueError, "bake_edges_not_rest"):
            await worker_bake.run({"id": "local-1", "input": job_input}, self.root / "store", render=None)


class Sources(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.idle, self.body = self.root / "vila.mp4", self.root / "talkropp.mp4"
        self.idle.write_bytes(b"idle-bytes")
        self.body.write_bytes(b"body-bytes")
        frames = {self.idle: 120, self.body: 240}
        self.probe = lambda p: types.SimpleNamespace(width=1080, height=1920, fps=24.0, frames=frames[Path(p)])

    def tearDown(self):
        self.temporary.cleanup()

    def test_two_clips_sorted_by_video_id_with_the_rest_frame_in_the_idle_clip(self):
        out = ss.make_sources(self.idle, IDLE, "vera-v1", 0, self.root / "src", talkropp_mp4=self.body,
                              talkropp_video_id=BODY, probe=self.probe)
        manifest = json.loads((out / "sources.json").read_text(encoding="utf-8"))
        self.assertEqual([c["videoId"] for c in manifest["clips"]], sorted([IDLE, BODY]))
        self.assertEqual(manifest["rest"], {"videoId": IDLE, "frame": 0})
        self.assertEqual((out / "sources" / f"{BODY}.mp4").read_bytes(), b"body-bytes")
        payload = {k: manifest[k] for k in ("schemaVersion", "dealerId", "workerAvatar", "clips", "rest")}
        self.assertEqual(manifest["sourceSetSha256"], hashlib.sha256(rb.canonical(payload).encode()).hexdigest())
        self.assertEqual(rb.talkropp_clip(manifest)["videoId"], BODY)
        # The repository's CPU pool builder reads the same source set (identity, order, bytes and rest frame).
        import importlib.util
        spec = importlib.util.spec_from_file_location("bank_builder", REPO / "tools" / "build-moving-speech-bank.py")
        builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(builder)
        self.assertEqual(builder.read_sources(out)["sourceSetSha256"], manifest["sourceSetSha256"])
        self.assertEqual(ss.bank_dir_for(self.root, "vera-v1", True).name, "vera-v1-talkropp")
        self.assertEqual(ss.bank_dir_for(self.root, "vera-v1").name, "vera-v1")

    def test_the_body_needs_its_own_admin_id_and_both_flags(self):
        with self.assertRaisesRegex(ValueError, "eget"):
            ss.make_sources(self.idle, IDLE, "vera-v1", 0, self.root / "a", talkropp_mp4=self.body,
                            talkropp_video_id=IDLE, probe=self.probe)
        with self.assertRaisesRegex(ValueError, "talkropp-video-id"):
            ss.make_sources(self.idle, IDLE, "vera-v1", 0, self.root / "b", talkropp_mp4=self.body, probe=self.probe)
        with self.assertRaisesRegex(ValueError, "UUID"):
            ss.make_sources(self.idle, IDLE, "vera-v1", 0, self.root / "c", talkropp_mp4=self.body,
                            talkropp_video_id="not-a-uuid", probe=self.probe)


class PaidStepsWithoutBody(unittest.TestCase):
    def test_a_bank_without_the_body_stops_before_the_first_paid_call(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            bank_dir = make_prepared_bank(root / "bank")
            calls = []

            class Baker:
                kind = "local-docker"

                def check(self, release_sha256=None):
                    return "GPU"

            def tts(*args):
                calls.append(args)
                raise AssertionError("no paid call may be made")
            with self.assertRaisesRegex(ValueError, "talbas_talkropp_missing"):
                ss.run_series(dealer_dir=root / "out" / "vera", name="vera", admin_id="vera-v1", language="sv",
                              lines=["placebets"], bank_dir=bank_dir, release_sha256="e" * 64, voice=VOICE,
                              elevenlabs_key="test-key", baker=Baker(), tts=tts, pay_elevenlabs=True, pay_runpod=False,
                              talbas="talkropp", log=lambda _: None)
            self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
