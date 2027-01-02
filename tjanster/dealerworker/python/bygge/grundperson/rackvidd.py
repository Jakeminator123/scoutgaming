# Armens räckvidd som mätklipp, och valet av axelvikter.
# Speglad ur games (motor/bygge/grundperson/rackvidd.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

sys.path.append(str(Path(__file__).resolve().parent / "rigg"))

from glb import Glb, align, hierarchy, proper_rotation, trs, unit
from refine_shoulders import shoulder_coordinates

SIDES = (("Left", 1.), ("Right", -1.))
CLIP = "Räckvidd"
SECONDS_PER_POSE = .25


def grid():
    rows = []
    for a, lift in enumerate((20, 45, 70, 95, 120)):
        forwards = (0, 45, 90)[::1 if a % 2 == 0 else -1]
        for b, forward in enumerate(forwards):
            bends = (0, 60, 120)[::1 if (a * 3 + b) % 2 == 0 else -1]
            rows.extend((lift, forward, bend) for bend in bends)
    return rows


def reach(rest, old, names, parents, evaluate):
    turn = lambda axis, degrees: Rotation.from_rotvec(unit(np.asarray(axis, float)) * np.deg2rad(degrees)).as_matrix()
    for lift, forward, bend in grid():
        local = rest.copy()
        rotations = {}
        for side, sign in SIDES:
            arm, fore, hand = (names[side + n] for n in ("Arm", "ForeArm", "Hand"))
            a, e = old[arm, :3, 3], old[fore, :3, 3]
            t, p = np.deg2rad(lift), np.deg2rad(forward)
            goal = np.array([sign * np.sin(t) * np.cos(p), -np.cos(t), np.sin(t) * np.sin(p)])
            upper = align(e - a, goal)
            hinge = align(np.array([0., -1., 0.]), goal) @ np.array([-1., 0., 0.])
            lower = turn(hinge, bend) @ upper
            for node, absolute in ((arm, upper @ proper_rotation(old[arm])), (fore, lower @ proper_rotation(old[fore]))):
                relative = proper_rotation(evaluate(local)[parents[node]]).T @ absolute
                local[node, :3, :3] = relative
                rotations[node] = Rotation.from_matrix(relative).as_quat()
        yield local, rotations


def add_clip(g):
    nodes = g.doc["nodes"]
    names = {n.get("name"): i for i, n in enumerate(nodes)}
    parents, evaluate = hierarchy(nodes)
    rest = np.array([trs(n) for n in nodes])
    old = np.array(evaluate(rest))
    poses = [rotations for _, rotations in reach(rest, old, names, parents, evaluate)]
    clock = g.accessor(np.arange(len(poses)) * SECONDS_PER_POSE, "SCALAR", with_bounds=True)
    clip = {"name": CLIP, "channels": [], "samplers": []}
    for node in poses[0]:
        values = np.array([pose[node] for pose in poses])
        for k in range(1, len(values)):
            if values[k] @ values[k - 1] < 0:
                values[k] *= -1
        clip["channels"].append({"sampler": len(clip["samplers"]), "target": {"node": node, "path": "rotation"}})
        clip["samplers"].append({"input": clock, "output": g.accessor(values, "VEC4"), "interpolation": "LINEAR"})
    g.doc.setdefault("animations", []).append(clip)
    return clip


def armpit_edges(xyz, triangles, rig):
    edges = np.unique(np.sort(np.concatenate([triangles[:, [0, 1]], triangles[:, [0, 2]], triangles[:, [1, 2]]]), axis=1), axis=0)
    middle = shoulder_coordinates(xyz, rig)[edges].mean(1)
    rest = np.linalg.norm(xyz[edges[:, 0]] - xyz[edges[:, 1]], axis=1)
    keep = (abs(middle[:, 0]) > .095) & (abs(middle[:, 0]) < .32) & (middle[:, 1] > .20) & (middle[:, 1] < .65) & (rest > .0015)
    return edges[keep], rest[keep]


def stretch(surfaces, edges, rest):
    rows = []
    for surface in surfaces:
        ratio = np.linalg.norm(surface[edges[:, 0]] - surface[edges[:, 1]], axis=1) / rest
        rows.append([float(np.percentile(ratio, 95)), float((ratio > 1.5).mean()), float((ratio < .67).mean())])
    p95, over, under = np.mean(rows, axis=0)
    return {"poses": len(rows), "meanP95Stretch": float(p95), "meanFractionOver1_5": float(over),
            "meanFractionUnder0_67": float(under), "worstFractionOver1_5": float(np.max(rows, axis=0)[1])}


def shoulder_trial(files, rig):
    digits = np.array(["Hand" in row["name"] for row in rig["joints"]])
    result, hands = {}, {}
    for key, path in files.items():
        g = Glb(path)
        nodes = g.doc["nodes"]
        names = {n.get("name"): i for i, n in enumerate(nodes)}
        parents, evaluate = hierarchy(nodes)
        rest = np.array([trs(n) for n in nodes])
        old = np.array(evaluate(rest))
        prim = g.doc["meshes"][0]["primitives"][0]
        at = prim["attributes"]
        xyz = g.read(at["POSITION"]).astype(float)
        coords = np.c_[xyz, np.ones(len(xyz))]
        joints, weights = g.read(at["JOINTS_0"]).copy(), g.read(at["WEIGHTS_0"]).astype(float)
        skin = g.doc["skins"][0]
        inverse = g.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        edges, lengths = armpit_edges(xyz, g.read(prim["indices"]).reshape(-1, 3), rig)
        hand = hands.setdefault("mask", (digits[joints] * weights).sum(axis=1) > .5)
        surfaces = []
        for local, _ in reach(rest, old, names, parents, evaluate):
            matrices = np.array(evaluate(local))[skin["joints"]] @ inverse
            surfaces.append(sum(np.einsum("nij,nj->ni", matrices[joints[:, k]], coords) * weights[:, k, None]
                                for k in range(4))[:, :3])
        hands[key] = np.array([surface[hand] for surface in surfaces])
        result[key] = {"armhalekanter": int(len(edges)), **stretch(surfaces, edges, lengths)}
    offset = float(np.linalg.norm(hands["v1"] - hands["v2"], axis=2).max())
    chosen = "v2" if (result["v2"]["meanFractionOver1_5"] < result["v1"]["meanFractionOver1_5"] and offset < 1e-5) else "v1"
    return {"regel": "Revisionen väljs när medelandelen ärmhålekanter som sträcks mer än 1,5 gånger blir lägre över armens "
                     "räckvidd (45 poser) och handens punkter inte flyttas.",
            "vald": chosen, "storstaHandforskjutning": offset, "handpunkter": int(hands["mask"].sum()), "varianter": result}
