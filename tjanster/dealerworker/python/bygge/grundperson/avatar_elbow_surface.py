# Körs av Blender: räknar trianglar som korsar varandra före och efter.
# Speglad ur games (motor/bygge/grundperson/avatar_elbow_surface.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

HZ = 30


def elbow_region(body, arm, side, positions, radius_scale=1.0):
    to_mesh = body.matrix_world.inverted() @ arm.matrix_world
    a, e, h = [
        np.array(to_mesh @ arm.data.bones[side + name].head_local)
        for name in ("Arm", "ForeArm", "Hand")
    ]
    radius = min(np.linalg.norm(e - a), np.linalg.norm(h - e)) / 2 * radius_scale
    triangles = np.array([tri.vertices[:] for tri in body.data.loop_triangles])
    near = np.linalg.norm(positions - e, axis=1) < radius
    selected = triangles[near[triangles].all(axis=1)]
    if not len(selected):
        raise ValueError(f"{side}: inga trianglar runt armbågen")
    ids, local = np.unique(selected, return_inverse=True)
    faces = local.reshape(-1, 3)
    _, weld = np.unique(np.round(positions[ids], 5), axis=0, return_inverse=True)
    neighbours = [set(tri) for tri in weld[faces]]

    def collisions(verts):
        tree = BVHTree.FromPolygons(
            verts[ids].tolist(), faces.tolist(), all_triangles=True
        )
        return {
            (i, j)
            for i, j in tree.overlap(tree)
            if i < j and neighbours[i].isdisjoint(neighbours[j])
        }

    rest = collisions(positions)
    record = {
        "triangles": len(selected),
        "radiusModelUnits": float(radius),
        "bindPairs": len(rest),
        "topologySHA256": hashlib.sha256(selected.tobytes()).hexdigest(),
        "crossingPairs": [],
    }
    def count(verts):
        return len(collisions(verts)-rest)
    return record,count


def inspect(path, clip, hz, radius_scale=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
    scene = bpy.context.scene
    (arm,) = [
        o
        for o in scene.objects
        if o.type == "ARMATURE" and o.pose.bones.get("RightForeArm")
    ]
    body = max(
        (o for o in scene.objects if o.type == "MESH" and o.find_armature() == arm),
        key=lambda o: len(o.data.vertices),
    )
    action = bpy.data.actions[clip]
    for obj in [*scene.objects, *bpy.data.shape_keys]:
        anim = obj.animation_data
        if not anim:
            continue
        slot = next(
            (
                s.action_slot
                for tr in anim.nla_tracks
                for s in tr.strips
                if s.action == action
            ),
            None,
        )
        if not slot and anim.action == action:
            slot = anim.action_slot
        anim.use_nla = False
        anim.action = action if slot else None
        if slot:
            anim.action_slot = slot
    if arm.animation_data.action != action:
        raise ValueError("Blender kunde inte koppla klippet till personens rigg")
    body.data.calc_loop_triangles()
    vertices = np.empty((len(body.data.vertices), 3), np.float32)
    body.data.vertices.foreach_get("co", vertices.ravel())
    regions = {
        side: elbow_region(body, arm, side, vertices, radius_scale) for side in ("Left", "Right")
    }
    fps = scene.render.fps / scene.render.fps_base
    first, last = action.frame_range
    duration = (last - first) / fps
    seconds = np.unique(np.r_[np.arange(math.ceil(duration * hz)) / hz, duration])
    deps = bpy.context.evaluated_depsgraph_get()
    for t in seconds:
        f = first + t * fps
        scene.frame_set(math.floor(f), subframe=f % 1)
        body.evaluated_get(deps).data.vertices.foreach_get("co", vertices.ravel())
        for stats, count in regions.values():
            stats["crossingPairs"].append(count(vertices))
    return {
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "seconds": seconds.tolist(),
        "regions": {side: item[0] for side, item in regions.items()},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("before", "after", "report"):
        parser.add_argument(name, type=Path)
    parser.add_argument("clip")
    parser.add_argument("--radius-scale", type=float, default=1.0,
                        help="Provområdets radie relativt halva det kortare armsegmentet.")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    if not math.isfinite(args.radius_scale) or args.radius_scale <= 0:
        parser.error("Provområdets radie måste vara positiv och ändlig.")
    before, after = (inspect(p, args.clip, HZ, args.radius_scale)
                     for p in (args.before, args.after))
    if before["seconds"] != after["seconds"]:
        raise ValueError("Filerna har olika tidsaxlar")
    worse = []
    for side in ("Left", "Right"):
        a, b = (x["regions"][side] for x in (before, after))
        if a["topologySHA256"] != b["topologySHA256"]:
            raise ValueError("Filerna har olika trianglar vid armbågen")
        if max(b["crossingPairs"]) > max(a["crossingPairs"]):
            worse.append(side)
    args.report.write_text(
        json.dumps(
            {
                "blender": bpy.app.version_string,
                "clip": args.clip,
                "before": before,
                "after": after,
                "higherPeak": worse,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
