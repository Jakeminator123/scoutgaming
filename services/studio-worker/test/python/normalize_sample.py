"""Writes a worker-like 49-frame take and Dealer Factory's normalized copy, for runpod-bake.test.mjs.

The take is muxed like services/moving-gpu-worker/bake.py (video copied, WAV encoded to AAC, +faststart).
Usage: python normalize_sample.py <empty directory>; prints the normalized file's path.
"""
from pathlib import Path
import shutil
import subprocess
import sys
import types

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "dealer-factory"))
try:
    import requests  # noqa: F401
except ImportError:
    sys.modules["requests"] = types.ModuleType("requests")

from dealer_factory import runpod_bake  # noqa: E402

root = Path(sys.argv[1])
ffmpeg = shutil.which("ffmpeg")
video, wav, take = root / "video.mp4", root / "audio.wav", root / "take.mp4"
subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=1080x1920:r=24", "-frames:v", "49",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(video)], check=True)
subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=24000:duration=2.0417",
                "-ac", "1", "-c:a", "pcm_s16le", str(wav)], check=True)
subprocess.run([ffmpeg, "-y", "-v", "error", "-i", str(video), "-i", str(wav), "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "1", "-movflags", "+faststart",
                str(take)], check=True)
out = root / "normalized.mp4"
out.write_bytes(runpod_bake.normalize_container(take.read_bytes(), root / "work"))
print(out)
