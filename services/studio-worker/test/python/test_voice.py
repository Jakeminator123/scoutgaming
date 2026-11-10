"""The speech voice (dealer_factory/voice.py) without network or keys: an explicit --voice-id wins, then the dealer's
saved speech profile, and the factory default only when the dealer has no saved voice; a take made with another voice
is made again. Run by runpod-bake.test.mjs together with the other files in test/python.
"""
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "services" / "studio-worker" / "dealer-factory"))
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:
        sys.modules["requests"] = types.ModuleType("requests")

from dealer_factory import runpod_bake as rb  # noqa: E402
from dealer_factory import speech_series as ss  # noqa: E402
from dealer_factory.speech import speech_file_name  # noqa: E402
from dealer_factory.utils import save_json, sha256_file  # noqa: E402
from dealer_factory.voice import VoiceError, describe, read_profile, resolve_voice, same_sound  # noqa: E402

MAUD = {"provider": "elevenlabs", "voiceId": "OuqzbdxpeelDZlzGEh8w", "modelId": "eleven_multilingual_v2", "language": "sv"}
OLD = "aSLKtNoVBZlxQEMsnGL2"


class Resolve(unittest.TestCase):
    def test_the_saved_profile_is_used_when_no_voice_is_given(self):
        voice, source = resolve_voice(profile=MAUD, default_voice_id="DefaultVoice0000000x")
        self.assertEqual(source, "profile")
        self.assertEqual((voice["voiceId"], voice["modelId"], voice["language"]), ("OuqzbdxpeelDZlzGEh8w", "eleven_multilingual_v2", "sv"))
        self.assertEqual(voice["settings"], rb.PROVEN_VOICE_SETTINGS, "a profile without settings keeps the proven tuning")
        self.assertIn("ur dealerns talprofil", describe(voice, source))
        tuned = resolve_voice(profile={**MAUD, "modelId": "eleven_v3", "settings": {"stability": 0.4}})[0]
        self.assertEqual((tuned["modelId"], tuned["settings"]), ("eleven_v3", {"stability": 0.4}))

    def test_an_explicit_voice_id_wins_over_the_profile_and_the_default(self):
        voice, source = resolve_voice(voice_id=OLD, profile=MAUD, default_voice_id="DefaultVoice0000000x")
        self.assertEqual((source, voice["voiceId"], voice["modelId"]), ("flag", OLD, "eleven_multilingual_v2"))
        self.assertNotIn("language", voice)
        self.assertIn("uttrycklig --voice-id", describe(voice, source))
        # An explicit model or tuning also wins over the profile's.
        voice = resolve_voice(profile=MAUD, model_id="eleven_v3", settings={"style": 0.2})[0]
        self.assertEqual((voice["modelId"], voice["settings"]), ("eleven_v3", {"style": 0.2}))

    def test_the_factory_default_only_without_a_saved_voice(self):
        voice, source = resolve_voice(profile=None, default_voice_id="DefaultVoice0000000x")
        self.assertEqual((source, voice["voiceId"]), ("default", "DefaultVoice0000000x"))
        self.assertIn("fabrikens förval ELEVENLABS_VOICE_ID", describe(voice, source))
        self.assertEqual(resolve_voice(), (None, None))

    def test_a_profile_with_another_provider_or_an_invalid_id_stops(self):
        with self.assertRaisesRegex(VoiceError, "cartesia"):
            resolve_voice(profile={"provider": "cartesia", "voiceId": "dc30854e", "modelId": "sonic-3.5"}, default_voice_id="DefaultVoice0000000x")
        with self.assertRaises(VoiceError):
            resolve_voice(profile={"provider": "elevenlabs", "voiceId": "x y", "modelId": "eleven_multilingual_v2"})

    def test_the_profile_is_read_as_json_a_file_or_a_whole_speech_profile(self):
        self.assertEqual(read_profile(json.dumps(MAUD)), MAUD)
        self.assertEqual(read_profile(json.dumps({"schemaVersion": 2, "state": "enabled", "voice": MAUD, "reference": None})), MAUD)
        self.assertIsNone(read_profile(json.dumps({"schemaVersion": 2, "state": "preparation", "voice": None, "reference": None})))
        self.assertIsNone(read_profile(None))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "rost.json"
            path.write_text(json.dumps(MAUD), encoding="utf-8")
            self.assertEqual(read_profile(str(path)), MAUD)
        with self.assertRaises(VoiceError):
            read_profile("{inte json")

    def test_the_sound_is_voice_model_and_tuning_not_the_language(self):
        a = resolve_voice(profile=MAUD)[0]
        self.assertTrue(same_sound(a, {k: v for k, v in a.items() if k != "language"}))
        self.assertFalse(same_sound(a, {**a, "voiceId": OLD}))
        self.assertFalse(same_sound(a, {**a, "settings": {"stability": 0.1}}))
        self.assertFalse(same_sound(a, None))


class TakeVoice(unittest.TestCase):
    """A finished take counts as done only with the same voice in the bake journal (Maud's takes of 7 Nov)."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.dealer = Path(self.temporary.name) / "maud"
        self.out = self.dealer / rb.OUTPUT_DIR
        self.out.mkdir(parents=True)
        self.old = resolve_voice(voice_id=OLD)[0]
        self.new = resolve_voice(profile=MAUD)[0]
        name = speech_file_name("maud", "placebets", "sv")
        (self.out / name).write_bytes(b"old take")
        sha = sha256_file(self.out / name)
        save_json(self.out / "speech_declarations.json", {name: {"exactText": "Lägg era insatser, tack.", "dealerId": "maud",
                                                                 "language": "sv", "videoSha256": sha}})
        save_json(self.out / "bake_journal.json", [{"file": name, "sha256": sha, "voice": self.old}])

    def tearDown(self):
        self.temporary.cleanup()

    def plan(self, voice):
        return ss.plan_series(dealer_dir=self.dealer, name="maud", admin_id="maud", language="sv", lines=["placebets"],
                              texts={"placebets": "Lägg era insatser, tack."}, voice=voice)[0]["state"]

    def test_a_take_with_the_same_voice_is_done_and_one_with_another_voice_is_made_again(self):
        self.assertEqual(self.plan(self.old), "klar")
        self.assertEqual(self.plan(self.new), "behöver ljud")

    def test_a_take_without_its_voice_in_the_bake_journal_is_made_again(self):
        save_json(self.out / "bake_journal.json", [])
        self.assertEqual(self.plan(self.old), "behöver ljud")


if __name__ == "__main__":
    unittest.main()
