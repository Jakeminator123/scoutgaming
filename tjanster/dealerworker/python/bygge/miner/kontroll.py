# Stegets egna kontroller: det gamla är orört och de nya formerna går åt rätt håll.
# Speglad ur games (motor/bygge/miner/kontroll.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np

from glbfil import Glb
from minfalt import vanda

MINSTA_ANDEL_KVAR = 0.97
STORSTA_VANDA_ANDEL = 0.03


def _rader(X: dict) -> np.ndarray:
    t = np.ascontiguousarray(np.column_stack((X["POSITION"], X["TEXCOORD_0"], X["NORMAL"])).astype("<f4") + 0.0)
    return t.view(np.dtype((np.void, t.shape[1] * 4))).ravel()


def para_ihop(A: dict, B: dict) -> tuple[np.ndarray, np.ndarray]:
    a, b = _rader(A), _rader(B)
    _, inv = np.unique(np.concatenate([a, b]), return_inverse=True)
    ia, ib = inv[:len(a)], inv[len(a):]
    plats = np.full(int(inv.max()) + 1, -1, dtype=np.int64)
    plats[ib[::-1]] = np.arange(len(ib))[::-1]
    return plats[ia] >= 0, plats[ia]


def kontrollera(inn: Path, ut: Path, nya: list[str]) -> list[dict]:
    a, b = Glb(Path(inn)), Glb(Path(ut))
    ja, jb = a.j, b.j
    rader: list[dict] = []

    def rad(namn, ok, **mer):
        rader.append({"kontroll": namn, "ok": bool(ok), **mer})

    rad("noder", ja["nodes"] == jb["nodes"], antal=len(jb["nodes"]))
    utan = lambda s: {k: v for k, v in s.items() if k != "inverseBindMatrices"}
    sa, sb = ja["skins"], jb["skins"]
    rad("leder i skinnet", len(sa) == len(sb) and all(utan(x) == utan(y) for x, y in zip(sa, sb)), antal=len(sb[0]["joints"]))
    rad("bindmatriser", all(np.array_equal(a.las(x["inverseBindMatrices"]), b.las(y["inverseBindMatrices"])) for x, y in zip(sa, sb)))

    na = list((ja["meshes"][0].get("extras") or {}).get("targetNames") or [])
    nb = list(jb["meshes"][0]["extras"]["targetNames"])
    rad("gamla former har samma namn och ordning, de nya ligger efter", nb == na + list(nya), gamla=len(na), nya=len(nb) - len(na))
    lika, kanaler = len(ja.get("animations", [])) == len(jb.get("animations", [])), 0
    for ka, kb in zip(ja.get("animations", []), jb.get("animations", [])):
        lika &= ka.get("name") == kb.get("name") and len(ka["channels"]) == len(kb["channels"])
        for ca, cb in zip(ka["channels"], kb["channels"]):
            kanaler += 1
            lika &= ca["target"] == cb["target"]
            pa, pb = ka["samplers"][ca["sampler"]], kb["samplers"][cb["sampler"]]
            lika &= pa.get("interpolation") == pb.get("interpolation") and np.array_equal(a.las(pa["input"]), b.las(pb["input"]))
            va, vb = a.las(pa["output"]), b.las(pb["output"])
            if ca["target"]["path"] == "weights":
                vb = vb.reshape(-1, len(nb))
                lika &= np.array_equal(va.reshape(-1, len(na)), vb[:, :len(na)]) and not vb[:, len(na):].any()
            else:
                lika &= np.array_equal(va, vb)
    rad("klipp", lika, klipp=len(jb.get("animations", [])), kanaler=kanaler)

    prim_a, prim_b = ja["meshes"][0]["primitives"][0], jb["meshes"][0]["primitives"][0]
    rad("hudens material", ja["materials"] == jb["materials"][:len(ja["materials"])] and prim_a["material"] == prim_b["material"])
    rad("hudens texturer byte för byte", all(hashlib.sha256(a.bild(i)).digest() == hashlib.sha256(b.bild(i)).digest() for i in range(len(ja["images"])))
        and jb["textures"][:len(ja["textures"])] == ja["textures"] and jb["samplers"][:len(ja.get("samplers", []))] == ja.get("samplers", []), bilder=len(ja["images"]))

    las = lambda g, p: {k: g.las(p["attributes"][k]) for k in ("POSITION", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0", "NORMAL")}
    A, B = las(a, prim_a), las(b, prim_b)
    if "COLOR_0" in prim_b["attributes"]:
        farg = b.las(prim_b["attributes"]["COLOR_0"])
        rad("lokal nässkugga", farg.shape == B["POSITION"].shape and np.isfinite(farg).all()
            and farg.min() >= .67999 and farg.max() <= 1 and np.all(farg == farg[:, :1])
            and np.mean(farg[:, 0] < 1) < .02)
    kvar, par = para_ihop(A, B)
    rad("hudens hörn finns kvar", kvar.mean() >= MINSTA_ANDEL_KVAR, andel=round(float(kvar.mean()), 5), borta=int((~kvar).sum()))
    rad("leder och vikter i de hörnen", np.array_equal(A["JOINTS_0"][kvar], B["JOINTS_0"][par[kvar]])
        and np.array_equal(A["WEIGHTS_0"][kvar], B["WEIGHTS_0"][par[kvar]]))
    storst = 0.0
    for i in range(len(na)):
        for k in prim_a["targets"][i]:
            storst = max(storst, float(np.abs(a.las(prim_a["targets"][i][k])[kvar] - b.las(prim_b["targets"][i][k])[par[kvar]]).max(initial=0)))
    rad("gamla formers förflyttning och normaler i de hörnen", storst == 0.0, storsta_skillnad=storst)

    pos, tri = B["POSITION"].astype(np.float64), b.las(prim_b["indices"]).reshape(-1, 3).astype(np.int64)
    vanda_per, vanda_andel, fel_sida, tomma = {}, {}, [], []
    yta = lambda t: 0.5 * np.linalg.norm(np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]]), axis=1).sum()
    for n in nya:
        d = b.las(prim_b["targets"][nb.index(n)]["POSITION"]).astype(np.float64)
        v = np.linalg.norm(d, axis=1)
        if not v.any():
            tomma.append(n)
            continue
        vanda_i = vanda(pos, tri, d)
        vanda_per[n] = int(len(vanda_i))
        vanda_andel[n] = round(float(yta(tri[vanda_i]) / max(yta(tri[(v > 0)[tri].any(1)]), 1e-18)), 5)
        x = float((v * pos[:, 0]).sum() / v.sum())
        if (n.endswith("Left") and x <= 0) or (n.endswith("Right") and x >= 0):
            fel_sida.append(n)
    rad(f"vända trianglar i de nya formerna: högst {STORSTA_VANDA_ANDEL * 100:g} % av ytan som formen rör", all(andel <= STORSTA_VANDA_ANDEL for andel in vanda_andel.values()),
        **({"vanda": {k: v for k, v in vanda_per.items() if v}, "andel_av_ytan": {k: vanda_andel[k] for k, v in vanda_per.items() if v}}
           if any(vanda_per.values()) else {}))
    rad("varje ny form rör ytan på sin egen sida", not fel_sida and not tomma, fel_sida=fel_sida, tomma=tomma)
    riktning = {"jawOpen": (1, -1), "eyeLookUpLeft": (1, 1), "eyeLookUpRight": (1, 1), "eyeLookDownLeft": (1, -1), "eyeLookDownRight": (1, -1),
                "eyeLookInLeft": (0, -1), "eyeLookInRight": (0, 1), "eyeLookOutLeft": (0, 1), "eyeLookOutRight": (0, -1),
                "personSmileLeft": (0, 1), "personSmileRight": (0, -1), "personTeethLeft": (0, 1), "personTeethRight": (0, -1)}
    fel = []
    for n, (axel, tecken) in riktning.items():
        if n in nya and n not in tomma and float(b.las(prim_b["targets"][nb.index(n)]["POSITION"])[:, axel].sum()) * tecken <= 0:
            fel.append(n)
    rad("de nya formerna går åt rätt håll", not fel, fel=fel)
    ok = all(np.isfinite(b.las(t[k])).all() for p in jb["meshes"][0]["primitives"] for t in p["targets"] for k in t)
    rad("inga ogiltiga tal", ok and np.isfinite(pos).all())
    return rader
