"""Prints the recordedSpeech declaration Dealer Factory's RunPod bake writes, for runpod-bake.test.mjs."""
import json
from pathlib import Path
import sys
import types

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "dealer-factory"))
try:
    import requests  # noqa: F401
except ImportError:   # speech.py imports requests at module level; nothing is called here
    sys.modules["requests"] = types.ModuleType("requests")

from dealer_factory import runpod_bake  # noqa: E402
from dealer_factory.speech import SWEDISH_LINES  # noqa: E402

print(json.dumps(runpod_bake.declaration(admin_id="vera-v1", line="placebets", text=SWEDISH_LINES["placebets"],
                                         video_sha256="b" * 64, frame_count=46, language="sv"), ensure_ascii=False))
