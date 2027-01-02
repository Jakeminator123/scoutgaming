# Armbågens hjälpleder, och valet av bindning per arm.
# Speglad ur games (motor/bygge/grundperson/avatar_elbow.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np
from scipy.spatial.transform import Rotation
from pathlib import Path
import subprocess


SEGMENTS = 24
RECIPE = "circular-elbow-3"


def bandlangd(radie, kortaste):
    return float(np.clip(radie * np.tan(np.deg2rad(72)), .30 * kortaste, .78 * kortaste))


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def bend_transforms(quaternions, band, fraction):
    bind = Rotation.from_quat(band["bindRotation"])
    delta = Rotation.from_quat(np.atleast_2d(quaternions)) * bind.inv()
    axis = np.asarray(band["axis"])
    end = delta.apply(axis)
    cross = np.cross(axis, end)
    sine = np.linalg.norm(cross, axis=1)
    theta = np.arctan2(sine, end @ axis)
    direction = unit(cross)
    swing = Rotation.from_rotvec(direction * theta[:, None])
    twist = swing.inv() * delta
    twist_angle = np.unwrap(twist.as_rotvec() @ axis)
    f = fraction
    partial = Rotation.from_rotvec(
        direction * (f * theta)[:, None]
    ) * Rotation.from_rotvec((f * (1 + f) / 2 * twist_angle)[:, None] * axis)
    a = band["halfLength"]
    ratio = np.cos(theta / 2) / np.sinc(theta / (2 * np.pi))
    room = np.full_like(theta, np.inf)
    if band.get("radius", 0) > 0:
        np.divide(a / band["radius"], np.tan(theta / 2), out=room, where=theta > 0)
    extra = np.clip(np.minimum(room - 1, 1 / np.sqrt(ratio) - 1), 0, .30)
    scale = 1 + extra * (27 / 4 * f * (1 - f) ** 2) ** 2
    along = 2 * f * ratio * np.sinc(f * theta / np.pi) - 1
    normal = f**2 * theta * ratio * np.sinc(f * theta / (2 * np.pi)) ** 2
    arc = a * (along[:, None] * axis + normal[:, None] * np.cross(direction, axis))
    if band.get("pivotSupport"):
        outward = np.sin(theta[:, None]/2)*axis - np.cos(theta[:, None]/2)*np.cross(direction, axis)
        arc += outward * (a*np.tan(theta[:, None]/4)*band["pivotSupport"]*(4*f*(1-f))**2)
    center = arc - partial.apply(a * (2 * f - 1) * axis) * scale[:, None]
    return np.asarray(band["pivot"]) + center, (partial * bind).as_quat(), np.repeat(scale[:, None], 3, axis=1)


def _bind(g, skin, sides):
    if not sides:
        return dict(recipe=RECIPE, bands={})
    joints = skin["joints"]
    nodes = g.doc["nodes"]
    slots = {nodes[node]["name"]: i for i, node in enumerate(joints)}
    original = (
        g.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).copy()
    )
    rest = np.linalg.inv(original.astype(float))
    (owner,) = [n for n in nodes if n.get("skin") == 0 and "mesh" in n]
    prims = g.doc["meshes"][owner["mesh"]]["primitives"]
    attrs = {p["attributes"]["WEIGHTS_0"]: p["attributes"] for p in prims}
    extra = []
    bands = {}
    for side in sides:
        arm, fore, hand = [slots[side + n] for n in ("Arm", "ForeArm", "Hand")]
        a, e, h = rest[[arm, fore, hand], :3, 3]
        short = min(np.linalg.norm(e - a), np.linalg.norm(h - e))
        along = unit(unit(e - a) + unit(h - e))
        local = np.linalg.solve(rest[arm], rest[fore])
        supports = [arm, fore] + [
            slot for name, slot in slots.items() if name.startswith(side + "SleeveRoll")
        ]
        radii = []
        regions = []
        for attr in attrs.values():
            idx, wt, xyz = [
                g.read(attr[k]) for k in ("JOINTS_0", "WEIGHTS_0", "POSITION")
            ]
            wu = (wt * (idx == arm)).sum(1)
            wf = (wt * (idx == fore)).sum(1)
            rel = xyz - e
            station = rel @ along
            radial = np.linalg.norm(rel - station[:, None] * along, axis=1)
            ring = (
                (wu + wf > 0.85)
                & (abs(station) < 0.12 * short)
                & (radial < 0.55 * short)
            )
            radii.extend(radial[ring])
            hand_slots = [
                n for name, n in slots.items() if name.startswith(side + "Hand")
            ]
            protected = (wt * np.isin(idx, hand_slots)).sum(1) > 0
            regions.append(
                (
                    idx,
                    wt,
                    (np.isin(idx, supports) * wt).sum(1),
                    station,
                    radial,
                    protected,
                )
            )
        if len(radii) < 8:
            raise ValueError(
                f"{side}: för få stödpunkter för att passa armbågen till modellen"
            )
        radius = float(np.percentile(radii, 80))
        half = bandlangd(radius, short)
        band = dict(
            halfLength=half,
            radius=radius,
            pivot=local[:3, 3].tolist(),
            axis=unit(np.linalg.solve(rest[arm, :3, :3], along)).tolist(),
            bindRotation=Rotation.from_matrix(local[:3, :3]).as_quat().tolist(),
            helpers=[],
            affectedVertices=0,
        )
        helper_slots = [arm]
        for k in range(1, SEGMENTS):
            name = f"{side}ElbowBend{k:02d}"
            if name in slots:
                raise ValueError(f"Armbågsled med okänt ursprung: {name}")
            child = len(nodes)
            nodes[joints[arm]]["children"].append(child)
            nodes.append(
                dict(
                    name=name, translation=band["pivot"], rotation=band["bindRotation"]
                )
            )
            helper_slots.append(len(joints))
            joints.append(child)
            extra.append(original[fore])
            band["helpers"].append(name)
        helper_slots.append(fore)
        for idx, wt, mass, s, r, protected in regions:
            if (
                idx.dtype.kind != "u"
                or max(helper_slots) > np.iinfo(idx.dtype).max
                or wt.dtype.kind != "f"
            ):
                raise ValueError(
                    "Armbågsriggen kräver tillräckligt stora ledindex och flyttalsvikter"
                )
            active = (abs(s) < half) & (r < 1.8 * radius) & (mass > 0) & ~protected
            for i in np.flatnonzero(active):
                owned = np.isin(idx[i], supports)
                cols = np.flatnonzero(owned | (wt[i] == 0))
                pos = (s[i] / half + 1) * SEGMENTS / 2
                lo = min(int(pos), SEGMENTS - 1)
                remaining = {}
                for j, part in (
                    (helper_slots[lo], lo + 1 - pos),
                    (helper_slots[lo + 1], pos - lo),
                ):
                    remaining[j] = remaining.get(j, 0) + mass[i] * part
                chosen = sorted(remaining.items(), key=lambda item: -item[1])[
                    : len(cols)
                ]
                wt[i, cols] = 0
                total = sum(w for _, w in chosen)
                for col, (j, w) in zip(cols, chosen):
                    idx[i, col] = j
                    wt[i, col] = mass[i] * w / total
                band["affectedVertices"] += 1
        bands[side] = band
    updated = np.concatenate([original, np.array(extra)])
    skin["inverseBindMatrices"] = g.accessor(updated.transpose(0, 2, 1), "MAT4")
    return dict(recipe=RECIPE, bands=bands)


def apply_elbows(g, sides=("Left", "Right")):
    (skin,) = g.doc["skins"]
    extras = skin.setdefault("extras", {})
    info = extras.get("avatarElbows")
    if info is None:
        info = extras["avatarElbows"] = _bind(g, skin, sides)
    if info["recipe"] not in ("circular-elbow-1", "circular-elbow-2", RECIPE):
        raise ValueError("Bygg om armbågsriggen från personens ursprungliga vikter")
    info["recipe"] = RECIPE
    nodes = g.doc["nodes"]
    names = {n.get("name"): i for i, n in enumerate(nodes)}
    for side, band in info["bands"].items():
        fore = names[side + "ForeArm"]
        node = nodes[fore]
        if "matrix" in node:
            local = np.array(node["matrix"]).reshape(4, 4).T
            q = Rotation.from_matrix(local[:3, :3]).as_quat()
        else:
            q = node.get("rotation", [0, 0, 0, 1])
        helpers = [names[name] for name in band["helpers"]]
        cache = {}
        for k, helper in enumerate(helpers, 1):
            child = nodes[helper]
            child.pop("matrix", None)
            pos, ori, scale = bend_transforms(q, band, k / SEGMENTS)
            child.update(translation=pos[0].tolist(), rotation=ori[0].tolist(), scale=scale[0].tolist())
        for clip in g.doc.get("animations", []):
            src = [c for c in clip["channels"] if c["target"]["node"] == fore]
            if any(c["target"]["path"] != "rotation" for c in src):
                raise ValueError("Underarmens bindlängd eller skala ändras i klippet")
            if not src:
                continue
            sampler = clip["samplers"][src[0]["sampler"]]
            if sampler.get("interpolation", "LINEAR") != "LINEAR":
                raise ValueError(
                    "Armbågens rotationskurva måste vara linjärt interpolerad"
                )
            existing = {
                (c["target"]["node"], c["target"]["path"]): c for c in clip["channels"]
            }
            for k, helper in enumerate(helpers, 1):
                key = (sampler["output"], k)
                if key not in cache:
                    pos, ori, scale = bend_transforms(g.read(key[0]), band, k / SEGMENTS)
                    outputs = []
                    for path, values, kind in (
                        ("translation", pos, "VEC3"),
                        ("rotation", ori, "VEC4"),
                        ("scale", scale, "VEC3"),
                    ):
                        channel = existing.get((helper, path))
                        old = (
                            clip["samplers"][channel["sampler"]]["output"]
                            if channel
                            else None
                        )
                        if old is None or not np.array_equal(
                            g.read(old), values.astype(np.float32)
                        ):
                            old = g.accessor(values, kind)
                        outputs.append(old)
                    cache[key] = outputs
                for path, output in zip(("translation", "rotation", "scale"), cache[key]):
                    target = {"node": helper, "path": path}
                    baked = {**sampler, "output": output}
                    if (helper, path) in existing:
                        clip["samplers"][existing[helper, path]["sampler"]] = baked
                    else:
                        clip["channels"].append(
                            dict(sampler=len(clip["samplers"]), target=target)
                        )
                        clip["samplers"].append(baked)
    return info


def verify_export(source, exported):
    from glb import Glb

    before, after = Glb(source), Glb(exported)
    old, new = (g.doc["skins"][0] for g in (before, after))
    count = len(old["joints"])
    if new["joints"][:count] != old["joints"] or not np.array_equal(
        before.read(old["inverseBindMatrices"]),
        after.read(new["inverseBindMatrices"])[:count],
    ):
        raise ValueError("Armbågssteget ändrade en befintlig leds bindläge.")
    if before.doc["meshes"] != after.doc["meshes"]:
        raise ValueError("Armbågssteget ändrade ytans eller fingrarnas topologi.")
    for i, original in enumerate(before.doc["nodes"]):
        updated = after.doc["nodes"][i].copy()
        if "children" in updated:
            updated["children"] = [
                c for c in updated["children"] if c < len(before.doc["nodes"])
            ]
        if original != updated:
            raise ValueError("En anatomisk led eller scenens föremål bytte läge.")
    if len(before.doc["animations"]) != len(after.doc["animations"]):
        raise ValueError("Klipp saknas efter armbågsexporten.")
    for old_clip, new_clip in zip(before.doc["animations"], after.doc["animations"]):
        for field in ("channels", "samplers"):
            if old_clip[field] != new_clip[field][: len(old_clip[field])]:
                raise ValueError(
                    "Armbågssteget skrev över animationens ursprungliga spår."
                )
        for sampler in old_clip["samplers"]:
            for idx in (sampler["input"], sampler["output"]):
                if not np.array_equal(before.read(idx), after.read(idx)):
                    raise ValueError("Armbågssteget ändrade den ursprungliga rörelsen.")
    preserved = {}
    (owner,) = [n for n in before.doc["nodes"] if n.get("skin") == 0 and "mesh" in n]
    for side in ("Left", "Right"):
        slots = [
            j
            for j, n in enumerate(old["joints"])
            if before.doc["nodes"][n]["name"].startswith(side + "Hand")
        ]
        protected = 0
        for p in before.doc["meshes"][owner["mesh"]]["primitives"]:
            attr = p["attributes"]
            idx, wt = (before.read(attr[k]) for k in ("JOINTS_0", "WEIGHTS_0"))
            mask = (wt * np.isin(idx, slots)).sum(1) > 0
            for name in ("POSITION", "JOINTS_0", "WEIGHTS_0"):
                key = attr[name]
                if not np.array_equal(before.read(key)[mask], after.read(key)[mask]):
                    raise ValueError(f"{side}: armbågssteget påverkade handytan.")
            if not np.allclose(
                wt.sum(1), after.read(attr["WEIGHTS_0"]).sum(1), atol=2e-6
            ):
                raise ValueError("Ytans sammanlagda ledvikter ändrades.")
            protected += int(mask.sum())
        if not protected:
            raise ValueError(f"{side}: riggen saknar mätbar handyta.")
        preserved[side] = protected
    return preserved


def blender_executable():
    from lokalt import blender

    return blender()


def measure_surface(blender, source, candidate, report, clip, radius_scale=1.0):
    import json
    from lokalt import BARN

    script = Path(__file__).with_name("avatar_elbow_surface.py")
    subprocess.run(
        [
            str(blender),
            "--background",
            "--offline-mode",
            "--factory-startup",
            "--disable-autoexec",
            "--threads",
            "4",
            "--python-exit-code",
            "1",
            "--python",
            str(script),
            "--",
            str(source),
            str(candidate),
            str(report),
            clip,
            "--radius-scale", str(radius_scale),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        **BARN,
    )
    return json.loads(report.read_bytes())


def fit_export(source, target, clip):
    from glb import Glb
    from avatar_sleeve_fit import fit_shared_sleeve

    sides = ("Left", "Right")
    blender = blender_executable()

    def bake(selected):
        body = Glb(source)
        info = apply_elbows(body, selected)
        body.save(target)
        return info, len(body.doc["skins"][0]["joints"])

    fit, joints = bake(sides)
    report = target.with_suffix(".ytprov.json")
    trial = measure_surface(blender, source, target, report, clip)
    keep = [side for side in sides if side not in trial["higherPeak"]]
    if len(keep) != len(sides):
        fit, joints = bake(keep)
    seam = fit_shared_sleeve(target, target, clip, blender)
    fit = Glb(target).doc["skins"][0]["extras"]["avatarElbows"]
    return {
        "rig": fit,
        "joints": joints,
        "protectedHandVertices": verify_export(source, target),
        "surfaceTrial": report.name,
        "sleeveTrial": seam,
        "keptOriginal": [side for side in sides if side not in fit["bands"]],
    }
