"""Dealer Factory's speech series (cli.py speech-series) without GPU, network or keys.

Paid steps are stubs; the tests pin the rules: a paid step needs its flag, no GPU stops before
anything is paid, an uncertain call is never resent until cleared, and a known RunPod job is read,
not resubmitted. Run by runpod-bake.test.mjs together with test_runpod_bake.py.
"""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
import unittest.mock

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "services" / "moving-gpu-worker"))
sys.path.insert(0, str(REPO / "services" / "studio-worker" / "dealer-factory"))
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:
        sys.modules["requests"] = types.ModuleType("requests")

from dealer_factory import runpod_bake as rb  # noqa: E402
from dealer_factory import speech_series as ss  # noqa: E402
from dealer_factory.speech import REQUIRED_SPEECH_LINES  # noqa: E402
from test_runpod_bake import make_prepared_bank  # noqa: E402

VOICE = {"provider": "elevenlabs", "voiceId": "voice-1", "modelId": "eleven_multilingual_v2",
         "settings": dict(rb.PROVEN_VOICE_SETTINGS)}


class StubBaker:
    kind = "local-docker"

    def __init__(self, gpu=True):
        self.gpu, self.calls = gpu, 0

    def check(self, release_sha256=None):
        if not self.gpu:
            raise ss.NoGpu("Ingen NVIDIA-GPU syns.")
        return "GPU"

    def bake(self, *args):
        self.calls += 1
        raise RuntimeError("stub: no render")


class Texts(unittest.TestCase):
    def test_every_required_line_has_text_in_both_languages(self):
        for language in ("sv", "en"):
            texts = ss.line_texts(language)
            self.assertEqual([line for line in REQUIRED_SPEECH_LINES if not texts.get(line)], [], language)
        en = ss.line_texts("en")
        self.assertEqual(en["placebets"], "Place your bets, please.")
        self.assertEqual(en["push"], "It's a push. Your stake is returned.")
        self.assertIn("Privé", en["greeting"])
        self.assertEqual(sum(len(ss.line_texts("sv")[line]) for line in REQUIRED_SPEECH_LINES), 434)
        with self.assertRaises(ValueError):
            ss.line_texts("de")


class PaidSteps(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bank_dir = make_prepared_bank(self.root / "bank")
        self.dealer = self.root / "out" / "vera"
        self.tts_calls = []

    def tearDown(self):
        self.temporary.cleanup()

    def run_series(self, baker=None, tts=None, **flags):
        def default_tts(key, voice, text, dst):
            self.tts_calls.append(text)
            raise ss.UncertainCall("ElevenLabs svarade inte (ReadTimeout)")
        options = {"pay_elevenlabs": False, "pay_runpod": False, **flags}
        return ss.run_series(dealer_dir=self.dealer, name="vera", admin_id="vera-v1", language="sv",
                             lines=["placebets", "win"], bank_dir=self.bank_dir, release_sha256="e" * 64, voice=VOICE,
                             elevenlabs_key="test-key", baker=baker or StubBaker(), tts=tts or default_tts,
                             log=lambda _: None, **options)

    def test_without_the_flag_only_a_plan_is_made(self):
        result = self.run_series()
        self.assertEqual((result["status"], result["elevenlabsCharacters"]), ("plan", 24 + 30))
        self.assertEqual(self.tts_calls, [])

    def test_no_gpu_stops_before_anything_is_paid(self):
        with self.assertRaises(ss.NoGpu):
            self.run_series(baker=StubBaker(gpu=False), pay_elevenlabs=True)
        self.assertEqual(self.tts_calls, [])

    def test_an_uncertain_call_is_journaled_and_never_resent_until_cleared(self):
        first = self.run_series(pay_elevenlabs=True)
        self.assertEqual(len(self.tts_calls), 2)
        self.assertEqual(first["status"], "delvis")
        journal = ss.Journal(self.dealer / rb.OUTPUT_DIR / ss.JOURNAL_NAME)
        self.assertEqual([r["status"] for r in journal.rows()], ["sending", "uncertain", "sending", "uncertain"])
        self.assertNotIn("test-key", journal.path.read_text(encoding="utf-8"))
        second = self.run_series(pay_elevenlabs=True)
        self.assertEqual((second["status"], second["blocked"], len(self.tts_calls)), ("blockerad", ["placebets", "win"], 2))
        self.run_series(pay_elevenlabs=True, clear_uncertain=["win"])
        self.assertEqual(self.tts_calls[2:], ["Bra spelat! Njut av din vinst."])

    def test_a_crash_while_sending_also_blocks_a_resend(self):
        journal = ss.Journal(self.dealer / rb.OUTPUT_DIR / ss.JOURNAL_NAME)
        journal.write(step="tts", line="placebets", language="sv", status="sending")
        result = self.run_series(pay_elevenlabs=True)
        self.assertEqual(result["blocked"], ["placebets"])
        self.assertEqual(self.tts_calls, ["Bra spelat! Njut av din vinst."])

    def test_a_refused_call_is_not_uncertain(self):
        def refused(key, voice, text, dst):
            self.tts_calls.append(text)
            raise RuntimeError("ElevenLabs nekade (401)")
        result = self.run_series(tts=refused, pay_elevenlabs=True)
        self.assertEqual(result["blocked"], [])
        self.assertTrue(all(v.startswith("fel") for v in result["results"].values()))
        self.assertEqual(self.run_series(tts=refused, pay_elevenlabs=True)["blocked"], [])


class WorkerImage(unittest.TestCase):
    """The local bake binds every job to the repo's release (release.json); bake.py refuses another one
    (release_mismatch), so the image's release is read before the first paid call (granskningen av #1267)."""
    RELEASE = "f" * 64

    def docker(self, release=None, code=0):
        calls = []

        def run(cmd, **kwargs):
            mode = cmd[cmd.index(next(a for a in cmd if a.endswith("dealer-factory-docker.sh"))) + 1]
            calls.append(mode)
            if code:
                return subprocess.CompletedProcess(cmd, code, stdout="NO_IMAGE\n" if code == 24 else "", stderr="")
            out = "NVIDIA GeForce RTX 3060, 12288 MiB\n" if mode == "check" else f"RELEASE {release or self.RELEASE}\n"
            return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        docker = ss.LocalDocker(Path(self.temporary.name) / "_work", run=run)
        docker.windows = False
        patcher = unittest.mock.patch.object(ss.shutil, "which", return_value="/usr/bin/bash")
        patcher.start()
        self.addCleanup(patcher.stop)
        return docker, calls

    def test_the_production_image_is_the_default(self):
        self.assertEqual(ss.DEFAULT_WORKER_IMAGE, "ghcr.io/jakeminator123/moving-gpu-worker@sha256:"
                                                  "e9bf463565cd53b39cf3d6a2bd9445cd6f47cadb2d3ab5ea019084bddb804cfd")
        # The repo's worker release (11 Nov 2026: the bank upload waits for the store's answer and retries, avbryt
        # before start is an ordered end). DEFAULT_WORKER_IMAGE above is still release 747dad83… until the new image is
        # published; it follows in the rollout (services/moving-gpu-worker/README.md, Release).
        self.assertEqual(rb.default_release_sha256(), "8b1386c2cd4a3b5ff3edb3cece09c15cc0c88a9ed72614d84733d210d628e43c")

    def test_the_same_release_passes_and_is_named(self):
        docker, calls = self.docker()
        self.assertIn("stämmer", docker.check(release_sha256=self.RELEASE))
        self.assertEqual(calls, ["check", "release"])
        self.assertEqual(docker.check(), "NVIDIA GeForce RTX 3060, 12288 MiB", "without a release only the GPU is checked")

    def test_another_release_or_a_missing_image_stops_before_the_first_paid_call(self):
        tts_calls = []

        def tts(*args):
            tts_calls.append(args)
            raise AssertionError("no paid call may be made")
        for release, code, pattern in (("0452" + "0" * 60, 0, "release 0452"), (None, 24, "docker pull ghcr.io/jakeminator123/moving-gpu-worker@sha256:e9bf4635")):
            docker, _ = self.docker(release=release, code=code)
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                with self.assertRaisesRegex(ss.WorkerImageError, pattern):
                    ss.run_series(dealer_dir=root / "out" / "vera", name="vera", admin_id="vera-v1", language="sv",
                                  lines=["placebets"], bank_dir=make_prepared_bank(root / "bank"), release_sha256=self.RELEASE,
                                  voice=VOICE, elevenlabs_key="test-key", baker=docker, tts=tts, pay_elevenlabs=True,
                                  pay_runpod=False, log=lambda _: None)
        self.assertEqual(tts_calls, [])


class Http:
    def __init__(self, post_error=None, status="FAILED"):
        self.posts, self.gets, self.post_error, self.status = [], [], post_error, status

    def post(self, url, **kwargs):
        self.posts.append(url)
        raise self.post_error

    def get(self, url, **kwargs):
        self.gets.append(url)
        return types.SimpleNamespace(ok=True, json=lambda: {"status": self.status, "output": {"code": "bake_render_failed"}})


class RunPodNeverResends(unittest.TestCase):
    job = {"binding": {"requestId": "vera-v1-win-sv-1"}}

    def test_a_lost_answer_from_run_is_uncertain_and_a_known_job_is_only_read(self):
        with tempfile.TemporaryDirectory() as directory:
            journal = ss.Journal(Path(directory) / "j.jsonl")
            http = Http(post_error=TimeoutError("lost"))
            endpoint = ss.RunPodEndpoint("ep-1", "rp-key", journal, http=http, poll_seconds=0)
            with self.assertRaises(ss.UncertainCall):
                endpoint.bake(self.job, "win", "sv")
            self.assertTrue(ss.unresolved(journal.last("runpod", "win", "sv")))
            with self.assertRaisesRegex(RuntimeError, "FAILED"):
                endpoint.bake(self.job, "win", "sv", known_job_id="job-7")
            self.assertEqual((len(http.posts), http.gets[-1].endswith("/status/job-7")), (1, True))


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg is required")
class Container(unittest.TestCase):
    def test_normalized_take_keeps_frames_audio_and_track_ids(self):
        ffmpeg = shutil.which("ffmpeg")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            take = root / "take.mp4"
            subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=1080x1920:r=24",
                            "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=48000:duration=2.041",
                            "-map", "0:v:0", "-map", "1:a:0", "-frames:v", "49", "-c:v", "libx264", "-preset", "ultrafast",
                            "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-ac", "1", "-movflags", "+faststart",
                            str(take)], check=True)
            normalized = rb.normalize_container(take.read_bytes(), root / "work")
            out = root / "normalized.mp4"
            out.write_bytes(normalized)
            rb.check_local(out, 49)


if __name__ == "__main__":
    unittest.main()
