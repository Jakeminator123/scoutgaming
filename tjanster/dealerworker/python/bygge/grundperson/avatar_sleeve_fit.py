# Fördelar vikterna mellan arm och bål så att ärmen inte viker sig.
# Speglad ur games (motor/bygge/grundperson/avatar_sleeve_fit.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from scipy.optimize import minimize
from scipy.spatial.transform import Rotation

from glb import Glb, hierarchy, trs


def _fit_region(points, faces, joints, weights, arm_slots, torso_slots, elbow, length, matrices):
    order = np.argsort(joints, axis=1, kind="stable")
    signature = np.column_stack((points, np.take_along_axis(joints, order, 1),
                                 np.take_along_axis(weights, order, 1)))
    _, first, welded = np.unique(signature, axis=0, return_index=True, return_inverse=True)
    near = np.linalg.norm(points[first] - elbow, axis=1) < .97 * length
    faces = welded[faces]
    faces = faces[near[faces].all(axis=1)]
    ids, faces = np.unique(faces, return_inverse=True)
    faces = faces.reshape(-1, 3)
    vertices = points[first[ids]]
    w = weights[first[ids]].astype(float)
    joints = joints[first[ids]]
    arm = np.isin(joints, arm_slots)
    torso = np.isin(joints, torso_slots)
    wa, wb = (w * arm).sum(1), (w * torso).sum(1)
    active = ((wa > .01) & (wb > .01) & ((w * ~(arm | torso)).sum(1) == 0)
              & (np.linalg.norm(vertices - elbow, axis=1) < .83 * length))
    if not active.any():
        return np.zeros(len(points))
    faces = faces[active[faces].any(axis=1)]
    i, j, k = faces.T
    edge1, edge2 = vertices[j] - vertices[i], vertices[k] - vertices[i]
    hom = np.column_stack((vertices, np.ones(len(vertices))))
    redistribution = w * (arm / wa.clip(1e-8)[:, None] - torso / wb.clip(1e-8)[:, None])

    coefficients = []
    for pose in matrices:
        bones = pose[joints]
        blended = np.einsum("nk,nkij->nij", w, bones)[:, :3]
        pos = np.einsum("nij,nj->ni", blended, hom)
        shift = np.einsum("nk,nkij,nj->ni", redistribution, bones, hom)[:, :3]
        rotation = blended[faces, :, :3].mean(axis=1)
        normal = np.cross(np.einsum("nij,nj->ni", rotation, edge1),
                          np.einsum("nij,nj->ni", rotation, edge2))
        projection = normal / np.maximum((normal * normal).sum(1), 1e-16)[:, None]

        def area(u, v):
            return np.einsum("ni,ni->n", np.cross(u, v), projection)

        a, b = pos[j] - pos[i], pos[k] - pos[i]
        di, dj, dk = shift[i], shift[j], shift[k]
        coefficients.append([area(a, b), -area(di, b) - area(a, di), area(dj, b),
                             area(a, dk), -area(dj, di), -area(di, dk), area(dj, dk)])
    base, ci, cj, ck, cij, cik, cjk = np.moveaxis(np.asarray(coefficients), 1, 0)
    count = len(matrices)

    def loss(changes):
        all_changes = np.zeros(len(vertices))
        all_changes[active] = changes
        x, y, z = all_changes[faces].T
        signed = base + ci*x + cj*y + ck*z + cij*x*y + cik*x*z + cjk*y*z
        error = np.minimum(signed - .05, 0)
        derivatives = (ci+cij*y+cik*z, cj+cij*x+cjk*z, ck+cik*x+cjk*y)
        gradients = np.stack([(error*d).sum(0) for d in derivatives], axis=1)
        gradient = np.bincount(faces.ravel(), weights=gradients.ravel(), minlength=len(vertices))
        return (.5*np.sum(error**2)/count + .05*(changes @ changes),
                gradient[active]/count + .1*changes)

    bounds = np.column_stack((-wa[active], wb[active])).clip(-.28, .28)
    result = minimize(loss, np.zeros(active.sum()), jac=True, bounds=bounds,
                      method="L-BFGS-B", options={"maxiter": 400, "ftol": 1e-11})
    delta = np.zeros(len(first))
    if np.isfinite(result.fun) and result.fun < loss(np.zeros(active.sum()))[0]:
        pitch = np.median(np.linalg.norm(edge1, axis=1))
        distance = np.linalg.norm(vertices[active] - elbow, axis=1)
        blend = np.clip(1 - (distance - .5*length)/max(pitch, 1e-8), 0, 1)
        delta[ids[active]] = result.x * blend**2 * (3 - 2*blend)
    return delta[welded]


def sample_clip(g, clip, seconds):
    base = np.array([trs(n) for n in g.doc["nodes"]])
    _, evaluate = hierarchy(g.doc["nodes"])
    rest = np.repeat(base[None, :, :, :], len(seconds), axis=0)
    intervals = {}
    for channel in clip["channels"]:
        n, p = channel["target"]["node"], channel["target"]["path"]
        if p not in ("translation","rotation"):
            continue
        sampler = clip["samplers"][channel["sampler"]]
        if sampler.get("interpolation","LINEAR") != "LINEAR":
            raise ValueError("Klippet kräver linjärt interpolerade rörelsespår.")
        v = g.read(sampler["output"])
        clock = sampler["input"]
        if clock not in intervals:
            keys = g.read(clock).ravel()
            if not len(keys) or np.any(np.diff(keys) <= 0):
                raise ValueError("Ogiltig tidsaxel i GLB.")
            if len(keys) == 1:
                a = b = np.zeros(len(seconds), dtype=int)
                t = np.zeros(len(seconds))
            else:
                a = np.clip(np.searchsorted(keys, seconds, side="right")-1, 0, len(keys)-2)
                b = a + 1
                t = np.clip((seconds-keys[a]) / (keys[b]-keys[a]), 0, 1)
            intervals[clock] = (a,b,t)
        a,b,t = intervals[clock]
        if p == "translation":
            rest[:, n, :3, 3] = (1 - t[:, None]) * v[a] + t[:, None] * v[b]
        elif p == "rotation":
            q = Rotation.from_quat(v[a])
            after = Rotation.from_quat(v[b])
            rotated = q * Rotation.from_rotvec(
                (q.inv() * after).as_rotvec() * t[:, None]
            )
            rest[:, n, :3, :3] = np.einsum(
                "tij,jk->tik",
                rotated.as_matrix(),
                np.diag(np.linalg.norm(base[n, :3, :3], axis=0)),
            )
    return np.array([evaluate(r) for r in rest])


def sleeve_changes(g, clip_name, sides):
    skin, = g.doc["skins"]
    joints = np.asarray(skin["joints"])
    names = {g.doc["nodes"][node]["name"]: slot for slot, node in enumerate(joints)}
    inverse = g.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    bind = np.linalg.inv(inverse)
    clip = next(c for c in g.doc["animations"] if c["name"] == clip_name)
    clocks = [g.read(s["input"]).ravel() for s in clip["samplers"]]
    seconds = np.linspace(min(t[0] for t in clocks), max(t[-1] for t in clocks), 19, dtype=float)
    world = sample_clip(g, clip, seconds)
    matrices = world[:, joints] @ inverse
    owner, = [n for n in g.doc["nodes"] if n.get("skin") == 0 and "mesh" in n]
    streams = {}
    for p in g.doc["meshes"][owner["mesh"]]["primitives"]:
        if p.get("mode", 4) != 4:
            continue
        attr = p["attributes"]
        key = tuple(attr[name] for name in ("POSITION", "JOINTS_0", "WEIGHTS_0"))
        indices = g.read(p["indices"]) if "indices" in p else np.arange(len(g.read(key[0])))
        streams.setdefault(key, []).append(indices.reshape(-1, 3))

    changes = {side: [] for side in sides}
    for (positions, joints_id, weights_id), pieces in streams.items():
        points, slots, weights = [g.read(n) for n in (positions, joints_id, weights_id)]
        faces = np.concatenate(pieces)
        for side in sides:
            shoulder, elbow, hand = [bind[names[side + n], :3, 3] for n in ("Arm", "ForeArm", "Hand")]
            length = min(np.linalg.norm(elbow-shoulder), np.linalg.norm(hand-elbow))
            arm = [i for name, i in names.items() if name in (side+"Arm", side+"ForeArm")
                   or name.startswith((side+"ElbowBend", side+"SleeveRoll"))]
            torso = [names[n] for n in ("Hips", "Spine", "Chest") if n in names]
            delta = _fit_region(points, faces, slots, weights, arm, torso, elbow, length, matrices)
            rows = np.flatnonzero(abs(delta) > 1e-9)
            if not len(rows):
                continue
            old = weights[rows].astype(float)
            is_arm = np.isin(slots[rows], arm)
            wa, wb = (old*is_arm).sum(1), (old*~is_arm).sum(1)
            new = old * np.where(is_arm, (1+delta[rows]/wa)[:, None], (1-delta[rows]/wb)[:, None])
            changes[side].append((weights_id, rows, np.clip(new, 0, 1)))
    return changes


def fit_shared_sleeve(source, target, clip, blender):
    from avatar_elbow import measure_surface
    import shutil

    g = Glb(source)
    rig = g.doc["skins"][0]["extras"]["avatarElbows"]
    if rig.get("sleeveFit") or not rig["bands"]:
        if source != target:
            shutil.copyfile(source, target)
        return {}
    edits = sleeve_changes(g, clip, list(rig["bands"]))
    attempted = {side for side, changes in edits.items() if changes}
    fitted = attempted.copy()

    def write(path, selected):
        candidate = Glb(source)
        for side in sorted(selected):
            for accessor, rows, values in edits[side]:
                candidate.read(accessor)[rows] = values
        if selected:
            candidate.doc["skins"][0]["extras"]["avatarElbows"]["sleeveFit"] = {
                "method": "signed-triangle-area-1", "sides": sorted(selected)}
        candidate.save(path)

    reports = {}
    with TemporaryDirectory(dir=target.parent) as temp:
        trial = Path(temp)/"kandidat.glb"
        write(trial, fitted)
        for scale in (1., 1.6):
            if not fitted:
                break
            proof = measure_surface(blender, source, trial, Path(temp)/"ytprov.json", clip, scale)
            scores = {}
            for side in ("Left", "Right"):
                a, b = [np.asarray(proof[version]["regions"][side]["crossingPairs"]) for version in ("before", "after")]
                scores[side] = {"peakBefore": int(max(a)), "peakAfter": int(max(b)),
                                "sumBefore": int(a.sum()), "sumAfter": int(b.sum()),
                                "increasedSamples": int((b > a).sum())}
                if (b > a).any() or (scale == 1 and b.sum() >= a.sum()):
                    fitted.discard(side)
            reports[str(scale)] = scores
        write(trial, fitted)
        if fitted and (fitted != attempted or len(fitted) == 1):
            for scale in (1., 1.6):
                final = measure_surface(blender, source, trial, Path(temp)/"ytprov.json", clip, scale)
                for side in ("Left", "Right"):
                    a, b = [np.asarray(final[v]["regions"][side]["crossingPairs"]) for v in ("before", "after")]
                    if (b > a).any() or (scale == 1 and side in fitted and b.sum() >= a.sum()):
                        fitted.clear()
                        break
                if not fitted:
                    write(trial, fitted)
                    break
        trial.replace(target)
    return {"selected": sorted(fitted), "samples": reports}
