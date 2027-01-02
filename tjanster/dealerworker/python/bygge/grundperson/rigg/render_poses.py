# Ritar ytan från sju vinklar till mätningen.
# Speglad ur games (motor/bygge/grundperson/rigg/render_poses.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import json
import sys
from PIL import Image
from render_source import check_render, sha256
from surface import Surface, projection

source, out = map(Path, sys.argv[1:3])
model = Surface(source)
model_sha = sha256(source)
extra_angles=[int(value) for value in sys.argv[3:]]
views = json.loads((out/"views.json").read_bytes()) if extra_angles else []
for existing in views:
    check_render(out, existing, model_sha)
for angle in (extra_angles or (0,-55,55,-32,32,-75,75)):
    if any(v["angle"]==angle for v in views):continue
    frame, axes, center, scale = projection(model, angle)
    name = f"view-{angle}.jpg"
    Image.fromarray(frame).save(out / name, quality=96)
    views.append(dict(name=name, angle=angle, axes=axes.tolist(), center=center.tolist(), scale=scale,
                      sourceMeshSHA256=model_sha, renderSHA256=sha256(out / name)))
(out/"views.json").write_text(json.dumps(views), encoding="utf-8")
