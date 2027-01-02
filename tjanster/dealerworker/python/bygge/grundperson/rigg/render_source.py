# Prövar att bilderna och mätningarna hör till samma yta.
# Speglad ur games (motor/bygge/grundperson/rigg/render_source.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib
import json
from pathlib import Path


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_render(folder, view, model_sha):
    name = view["name"]
    if Path(name).name != name or name != f"view-{view['angle']}.jpg":
        raise ValueError("Riggkamerans namn och vinkel stämmer inte överens.")
    if view.get("sourceMeshSHA256") != model_sha or view.get("renderSHA256") != sha256(folder / name):
        raise ValueError(f"{name} hör till en annan modell eller har bytts efter rendering.")


def tracking_source(folder, model_sha, tracked, *, require_bound=False):
    camera_file = folder / "views.json"
    available = camera_file.is_file()
    cameras = json.loads(camera_file.read_bytes()) if available else tracked
    if not cameras or len(cameras) != len(tracked) or len({v["angle"] for v in cameras}) != len(cameras):
        raise ValueError("Riggkameror och landmärkesspår har olika antal eller dubbla vinklar.")
    signed = any("sourceMeshSHA256" in row or "renderSHA256" in row for row in [*cameras, *tracked])
    if (require_bound or signed) and not (available and signed):
        raise ValueError("Den nya riggen saknar kvitterade renderingar från sin grundmodell.")
    detectors = tracked[0].get("detectors")
    if any(row.get("detectors") != detectors for row in tracked) or (require_bound and not detectors):
        raise ValueError("Riggspåren saknar gemensamt underlag för MediaPipe-modellerna.")
    for camera, observed in zip(cameras, tracked):
        if any(camera[field] != observed.get(field) for field in ("name", "angle", "center", "scale", "axes")):
            raise ValueError("MediaPipes spår och rendererns kamera skiljer sig.")
        if signed:
            check_render(folder, camera, model_sha)
            if any(observed.get(key) != camera[key] for key in ("sourceMeshSHA256", "renderSHA256")):
                raise ValueError("MediaPipes spår hör till en annan renderad vy.")
    return {
        "method": "MediaPipe Pose and Hand on rendered Meshy views",
        "imageBinding": "sha256" if signed else "legacy-no-render-hashes",
        "sourceMeshSHA256": model_sha,
        "camerasSHA256": sha256(camera_file) if available else None,
        "trackedSHA256": sha256(folder / "tracked.json"),
        "detectors": detectors,
        "viewsWithPose": sum(bool(row.get("pose")) for row in tracked),
        "viewCount": len(cameras),
    }
