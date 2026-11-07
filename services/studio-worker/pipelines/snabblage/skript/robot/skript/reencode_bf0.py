"""Kodar om valda klipp ur sitt (eventuellt golvlagade) block med verktygets klippinställningar (media.cut_frames) plus -bf 0
(progressivt, utan B-rutor), för klipp som repots MP4-läsare underkänner. Samma rutor (plan.json), ruteantalet kontrolleras.
Originalet flyttas till <dealer>/generated/assets/_bf_original/. Körs från dealer-factory-mappen med dess venv.
python reencode_bf0.py <dealer> <segment> [<segment> ...]   t.ex. robot pos3-iv pos3-v pos4-iv
OBS: en ny `cli.py split` skriver tillbaka splittens version.
"""
import json
import os
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))
from dealer_factory.media import contact_sheet, probe, run_ffmpeg  # noqa: E402
from dealer_factory.utils import sha256_file  # noqa: E402

name, segs = sys.argv[1], sys.argv[2:]
# Kedjans filmbank (snabbläget sätter DEALER_FACTORY_BANK, samma som fabriken läser); utan den paow-v1 som förut.
bank = Path(os.environ.get("DEALER_FACTORY_BANK", "").strip() or "bank/paow-v1")
plan = json.loads((bank / "plan.json").read_text(encoding="utf-8"))
fps = int(plan["fps"])
d = Path("dealer_outputs") / name / "generated"
keep = d / "assets" / "_bf_original"
keep.mkdir(parents=True, exist_ok=True)
for seg_name in segs:
    block, seg = next((b["block"], s) for b in plan["blocks"] for s in b["segments"] if s["name"] == seg_name)
    src = d / "blocks" / f"{block}.mp4"
    out = d / "assets" / f"{name}_{seg_name}.mp4"
    if out.is_file() and not (keep / out.name).is_file():
        shutil.copy2(out, keep / out.name)
    s, e = seg["startFrame"], seg["endFrameExclusive"]
    tmp = out.with_suffix(".bf0.mp4")
    r = run_ffmpeg(["-y", "-i", str(src), "-vf", f"select='between(n\\,{s}\\,{e - 1})',setpts=N/{fps}/TB", "-r", str(fps),
                    "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-bf", "0", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", str(tmp)])
    if r.returncode != 0:
        sys.exit(r.stderr[-800:])
    info = probe(tmp)
    if info.frames != e - s:
        sys.exit(f"{tmp.name}: {info.frames} rutor, väntade {e - s}")
    tmp.replace(out)
    contact_sheet(out, Path("dealer_outputs") / name / "qa" / f"{name}_{seg_name}.jpg", info.frames)
    print(f"{out.name}: {block} rutor {s}-{e - 1} = {info.frames} rutor, {info.width}x{info.height} {info.fps:g} fps, sha256 {sha256_file(out)}")
