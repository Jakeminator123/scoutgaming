# Riggar ytan och mäter ansiktet för uttryck och blinkningar.
# Speglad ur games (motor/bygge/grundperson/avatar_meshy_build.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import subprocess
import sys

import numpy as np

from filer import digest, read, save_json
from avatar_digit_deformation import stabilize_palm
import lokalt
from lokalt import BARN

HAR = Path(__file__).resolve().parent
RIG = "kroppsrigg"
LIDS = "ogonlock"
ATLAS = "portratt"
EXPRESSION = "mimik"
KOD = {RIG: HAR / "rigg", LIDS: HAR / "ansikte", ATLAS: HAR / "portratt"}
for folder in KOD.values():
    sys.path.append(str(folder))

from surface import Surface
import bind_mesh
import mesh_atlas
import meshy_ansikte
import bygg_mimik

MP = lokalt.python()


def build_rig(base, rig, *, subject=None):
    surface = Surface(base)
    if len(surface.parts) != 1 or surface.doc.get("skins") or surface.parts[0][0] != 0 or not np.allclose(surface.world[0], np.eye(4)):
        raise ValueError("Meshy levererade en annan nodstruktur än arbetsmodellen. Anpassa modellen före riggpassningen.")
    del surface
    subprocess.run([sys.executable, "-B", str(KOD[RIG] / "render_poses.py"), str(base), str(rig)], check=True, **BARN)
    subprocess.run([str(MP), "-B", str(KOD[RIG] / "track_render.py"), str(rig)], check=True, **BARN)
    tracked=read(rig/"tracked.json")
    if any(sum(side in row.get("hands",{}) for row in tracked)<2 for side in ("Left","Right")):
        subprocess.run([sys.executable,"-B",str(KOD[RIG]/"render_poses.py"),str(base),str(rig),
                        "-18","18","-44","44","-87","87","-103","103"],check=True,**BARN)
        subprocess.run([str(MP),"-B",str(KOD[RIG]/"track_render.py"),str(rig)],check=True,**BARN)
    bind_mesh.OUT = rig
    bind_mesh.RAW = base
    bind_mesh.BINARY = rig / "kroppsrigg.glb"
    from avatar_meshy_fingers import refine
    detail=base.parent/"fore-remesh.glb"
    use_detail=detail.is_file() and read(base.parent/"modellkvitto.json")["models"].get(detail.name,{}).get("sha256")==digest(detail)
    own=Surface(detail if use_detail else base)
    _,primitive,xyz=own.parts[0]
    tri=own.accessor(primitive["indices"]).reshape(-1,3)
    if not use_detail:
        xyz,index=np.unique(xyz,axis=0,return_inverse=True)
        tri=index[tri]
    bind_mesh.run(lambda points:refine(xyz,tri,points),refine_palm_weights=stabilize_palm,subject=subject)


def set_cameras(base, rig, atlas, lids):
    joints = {row["name"]: np.array(row["world"]) for row in read(rig / "rigg.json")["joints"]}
    head = joints["Head"]
    crown = joints["HeadTop_End"]
    height = crown[1] - head[1]
    if height <= 0:
        raise ValueError("Huvudets orientering kunde inte bestämmas.")
    mesh_atlas.OUT = atlas
    mesh_atlas.MODEL = base
    mesh_atlas.X_CENTER = head[0]
    mesh_atlas.Y_CENTER = crown[1] - .70 * height
    mesh_atlas.SPAN = 1.65 * height
    meshy_ansikte.OUT = lids
    meshy_ansikte.BASE = base
    meshy_ansikte.EXPECTED = digest(base)
    meshy_ansikte.SPAN = mesh_atlas.SPAN
    meshy_ansikte.XMIN = mesh_atlas.X_CENTER - mesh_atlas.SPAN / 2
    meshy_ansikte.YMAX = mesh_atlas.Y_CENTER + mesh_atlas.SPAN / 2
    for field in ("XMIN", "YMAX", "SPAN"):
        setattr(bygg_mimik, field, getattr(meshy_ansikte, field))


def face_landmarks(atlas, lids):
    camera = read(atlas / "frontkamera.json")
    points = read(atlas / "meshy-frontpunkter.json")["points"]
    w, h = camera["width"], camera["height"]
    span = camera["horizontal_span"]
    xy = np.array([[camera["x_center"] + (p["x"] * w - (w-1)/2) * span/w,
                    camera["y_center"] - (p["y"] * h - (h-1)/2) * span/w] for p in points])
    with np.load(lids / "meshy_front_z.npz") as data:
        pixels = np.rint(meshy_ansikte.front_xy(np.c_[xy, np.zeros(len(xy))])).astype(int)
        eye = pixels[[33,263]]
        depth = data["z"][eye[:,1], eye[:,0]]
    if not np.isfinite(depth).all():
        raise ValueError("Ögonvrårna täcks inte av huvudytan i frontkameran.")
    eye_pivot = np.r_[xy[[33,263]].mean(axis=0), depth.mean()]
    padding = abs(xy[10,1] - xy[152,1]) * .075
    return eye_pivot, (xy[152,1] - padding, xy[10,1] + padding), xy[10], xy[152]


def build_blink(atlas):
    mesh_atlas.prepare()
    subprocess.run([str(MP), "-B", str(KOD[ATLAS] / "mesh_landmark.py"), str(atlas)], check=True, **BARN)
    meshy_ansikte.front()
    _, limits, _, _ = face_landmarks(atlas, meshy_ansikte.OUT)
    meshy_ansikte.eyelids(face_floor=limits[0])
