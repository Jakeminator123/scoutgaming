# Steget tal: munformerna för tal, och resten av ansiktets uttryck.
# Speglad ur games (motor/bygge/lappsynk/lappformer.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

HAR = Path(__file__).resolve().parent
MUN = HAR.parent / "miner"
sys.path.insert(0, str(MUN))
import munhala
from glbfil import Glb
from minfalt import Minfalt, rata_ut, vanda
from mun_blick import ANSIKTSHOJD_MM, HAKA, PANNA, Kake, ansiktspunkter
from nat import Nat, grupper, normalandring, ytnormaler

VERSION = "104-2"
TAL = ["mouthFunnel", "mouthStretchLeft", "mouthStretchRight", "mouthUpperUpLeft", "mouthUpperUpRight",
       "mouthLowerDownLeft", "mouthLowerDownRight", "mouthRollLower", "mouthRollUpper", "tongueUp", "teethLowerDown"]
MIMIK = [n + s for n in ("eyeWide", "eyeSquint", "mouthDimple", "noseSneer", "jaw", "mouth") for s in ("Left", "Right")]
MIMIK += ["jawForward", "mouthClose", "mouthShrugLower", "mouthShrugUpper", "cheekPuff"]
NYA = TAL + MIMIK
UTAN_HUD = {"tongueUp", "teethLowerDown"}
PAR = {"mouthStretch", "mouthUpperUp", "mouthLowerDown"}
MINST_KVAR = 0.85
NASBOTTEN = 2


def sha(fil: Path) -> str:
    h = hashlib.sha256()
    with open(fil, "rb") as f:
        for bit in iter(lambda: f.read(1 << 20), b""):
            h.update(bit)
    return h.hexdigest()


def S(x, a=0.0, b=1.0):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lappkanter(nat: Nat, jaw: np.ndarray, L: np.ndarray, mm: float) -> np.ndarray:
    g = grupper(nat.pos)
    ym = 0.5 * (L[13, 1] + L[14, 1])
    nara = np.flatnonzero((np.abs(nat.pos[:, 1] - ym) < 12 * mm) & (nat.pos[:, 0] > L[61, 0] - 4 * mm) & (nat.pos[:, 0] < L[291, 0] + 4 * mm))
    ordn = nara[np.argsort(g[nara], kind="stable")]
    _, start, antal = np.unique(g[ordn], return_index=True, return_counts=True)
    sida = np.zeros(nat.n, dtype=np.int8)
    for s0, k in zip(start, antal):
        if k < 2:
            continue
        i = ordn[s0:s0 + k]
        y = jaw[i, 1]
        if y.max() - y.min() > 2e-6:
            m = 0.5 * (y.max() + y.min())
            sida[i[y > m]], sida[i[y <= m]] = 1, -1
    return sida


class Mun:

    def __init__(self, g: Glb, arbete: Path):
        j = g.j
        prim = j["meshes"][0]["primitives"]
        self.namn = list(j["meshes"][0]["extras"]["targetNames"])
        if len(prim) != 2 or "jawOpen" not in self.namn or "munBlick" not in j["asset"].get("extras", {}):
            raise ValueError("Filen saknar steget mun och blick.")
        if set(NYA) & set(self.namn):
            raise ValueError("Filen har redan läppformerna.")
        A = prim[0]["attributes"]
        self.nat = nat = Nat(g.las(A["POSITION"]), g.las(A["NORMAL"]), g.las(A["TEXCOORD_0"]), g.las(A["JOINTS_0"]), g.las(A["WEIGHTS_0"]),
                             g.las(prim[0]["indices"]).reshape(-1, 3), [g.las(t["POSITION"]) for t in prim[0]["targets"]], [])
        self.gamla = dict(zip(self.namn, nat.mal_pos))
        self.L, self.yta, _, _, _, self.R = ansiktspunkter(g, nat, arbete)
        L = self.L
        fh = float(np.linalg.norm(L[PANNA] - L[HAKA]))
        self.mm = mm = fh / ANSIKTSHOJD_MM
        self.e = float(np.linalg.norm(L[33, :2] - L[263, :2]))
        self.sida = lappkanter(nat, self.gamla["jawOpen"], L, mm)
        ovre = np.flatnonzero(self.sida > 0)
        if len(ovre) < 30:
            raise ValueError(f"Hittar inte snittet mellan läpparna ({len(ovre)} hörn).")
        x, i = np.unique(nat.pos[ovre, 0].astype(np.float64), return_index=True)
        y = gaussian_filter1d(nat.pos[ovre, 1].astype(np.float64)[i], 1.0, mode="nearest")
        self.s = s = lambda v: np.interp(v, x, y)
        self.xa, self.xb = float(x[0]), float(x[-1])
        sx = np.linspace(self.xa, self.xb, 81)
        kant = lambda dy: gaussian_filter1d(self.yta.hojd(np.column_stack((sx, s(sx) + dy * mm))), 2.0, mode="nearest")
        zo, zu = kant(0.8), kant(-0.8)
        self.zs = lambda v: np.minimum(np.interp(v, sx, zo), np.interp(v, sx, zu))
        self.per_jaw = float(j["asset"]["extras"]["munBlick"]["drivning"]["glipa"]["per_jawOpen"]) * self.e
        self.kake = Kake(L, s, self.xa, self.xb, self.zs, mm, fh, self.per_jaw, 0.25)
        self.falt = Minfalt(nat.pos, self.sida, L, self.R, self.kake, mm)
        self.grp = np.unique(np.where(self.sida < 0, grupper(nat.pos) + nat.n, grupper(nat.pos)), return_inverse=True)[1]

    def glipa_mm(self, d: np.ndarray) -> float:
        return self.vid_kant(d, 1)[1] - self.vid_kant(d, -1)[1]

    def vid_kant(self, d: np.ndarray, sida: int, u: float = 0.0) -> np.ndarray:
        i = np.flatnonzero(self.sida == sida)
        i = i[np.argsort(np.abs(self.kake.u(self.nat.pos[i, 0]) - u), kind="stable")[:6]]
        return d[i].mean(0) / self.mm


def hudformer(m: Mun) -> dict[str, np.ndarray]:
    f, k, mm = m.falt, m.kake, m.mm
    p = m.nat.pos[f.index].astype(np.float64)
    u = np.asarray(k.u(p[:, 0]))
    au = np.abs(u)
    v = (p[:, 1] - k.s(np.clip(p[:, 0], k.xa, k.xb))) / mm
    v = np.where(m.sida[f.index] != 0, 0.0, v)
    nasa = float((m.L[NASBOTTEN, 1] - k.s(k.xm)) / mm)
    haka = float((k.s(k.xm) - k.yhaka) / mm)
    upp = 1 - S(v, 5.0, max(0.95 * nasa, 10.0))
    ned = 1 - S(-v, 7.0, max(0.75 * haka, 18.0))
    mitt = np.clip(1 - np.minimum(au, 1) ** 2, 0, 1)
    ut = (np.maximum(au - 1, 0) * k.a) / mm
    runt = np.hypot(ut / 24.0, np.maximum(np.abs(v) - 4, 0) / 20.0)
    nara = 1 - S(runt, 0.0, 1.0)
    slat = m.yta.slat(5 * mm)
    h = m.falt.halva(p[:, 0])

    def lagg(dx, dyo, dyu, dzo, dzu) -> np.ndarray:
        o = f.over
        dy, dz = o * dyo + (1 - o) * dyu, o * dzo + (1 - o) * dzu
        dx = np.broadcast_to(dx, u.shape) * mm
        xy = p[:, :2]
        dz = dz * mm + slat(np.column_stack((xy[:, 0] + dx, xy[:, 1]))) - slat(xy)
        d = np.column_stack((dx, dy * mm, dz)) * f.vikt[:, None]
        hel = np.zeros((m.nat.n, 3))
        hel[f.index] = d
        return hel

    noll = np.zeros_like(u)
    bakat_kant = np.exp(-(v / 5.0) ** 2)
    former = {
        "mouthFunnel": lagg(-10.0 * np.sign(u) * np.minimum(au, 1) * nara,
                            -1.0 * mitt ** 0.7 * upp, -2.6 * mitt ** 0.7 * ned,
                            5.5 * nara * (0.45 + 0.55 * mitt), 5.0 * nara * (0.45 + 0.55 * mitt)),
        "mouthStretch": lagg(6.0 * np.sign(u) * np.minimum(au, 1) ** 1.3 * nara,
                             -0.8 * mitt * upp, 0.5 * mitt * ned,
                             -0.8 * mitt * nara, -0.8 * mitt * nara),
        "mouthUpperUp": lagg(noll, 5.0 * mitt ** 0.6 * upp, noll, 0.4 * mitt * upp, noll),
        "mouthLowerDown": lagg(noll, noll, -5.0 * mitt ** 0.6 * ned, noll, 0.4 * mitt * ned),
        "mouthRollLower": lagg(noll, noll, 2.2 * mitt ** 0.6 * ned, noll, -(1.0 * ned + 2.8 * bakat_kant) * mitt ** 0.6 * nara),
        "mouthRollUpper": lagg(noll, -1.2 * mitt ** 0.6 * upp, noll, -(0.6 * upp + 1.8 * bakat_kant) * mitt ** 0.6 * nara, noll),
        "mouthClose": lagg(noll, -1.2 * mitt * upp, 2.8 * mitt * ned, mitt * upp, mitt * ned),
        "mouthShrugLower": lagg(noll, noll, 3.2 * mitt * ned, noll, 2.0 * mitt * ned),
        "mouthShrugUpper": lagg(noll, 2.5 * mitt * upp, noll, 1.8 * mitt * upp, noll),
    }
    for sida, tecken in (("Left", 1), ("Right", -1)):
        former["mouth" + sida] = lagg(4 * tecken * nara, noll, noll, noll, noll)
    ut_former = {}
    for namn, d in former.items():
        if namn in PAR:
            hel = np.zeros(m.nat.n)
            hel[f.index] = h
            ut_former[f"{namn}Left"], ut_former[f"{namn}Right"] = d * hel[:, None], d * (1 - hel[:, None])
        else:
            ut_former[namn] = d
    for namn in UTAN_HUD:
        ut_former[namn] = np.zeros((m.nat.n, 3))
    ut_former.update(ansiktsformer(m))
    return ut_former


def ansiktsformer(m: Mun) -> dict[str, np.ndarray]:
    p, mm = m.nat.pos.astype(np.float64), m.mm
    synlig = np.nan_to_num(1 - S(m.yta.djup(p) / mm, 1.0, 5.0), nan=0.0)

    def zon(i, bredd, hojd, dy=0):
        x, y = ((p[:, :2] - m.L[i, :2]) / mm).T
        return synlig * np.exp(-((x / bredd) ** 2 + ((y - dy) / hojd) ** 2))

    vikt = np.linalg.norm(m.gamla["jawOpen"], axis=1)
    vikt = S(vikt / max(vikt.max(), mm), 0.0, 0.8)
    ut = {"jawForward": vikt[:, None] * [0, 0, 3 * mm]}
    kinder = np.zeros(len(p))
    for sida, t, oga, nasa, mun in (("Left", 1, 263, 327, 291), ("Right", -1, 33, 98, 61)):
        blink = m.gamla["eyeBlink" + sida].astype(np.float64)
        undre = zon(oga, 22, 7, -5)
        ut["eyeSquint" + sida] = 0.28 * blink + undre[:, None] * [0, 1.6 * mm, 0.35 * mm]
        ut["eyeWide" + sida] = -0.22 * blink
        ut["noseSneer" + sida] = zon(nasa, 10, 12)[:, None] * [t * mm, 2.2 * mm, 0.8 * mm]
        ut["mouthDimple" + sida] = zon(mun, 10, 8)[:, None] * [t * 2.4 * mm, 0.5 * mm, -1.8 * mm]
        ut["jaw" + sida] = vikt[:, None] * [t * 3 * mm, 0, 0]
        kinder += zon(mun, 18, 19, 10) * S(t * (p[:, 0] - m.L[mun, 0]) / mm, -5, 15)
    ut["cheekPuff"] = kinder[:, None] * m.nat.nrm * (4 * mm)
    return ut


def munformer(m: Mun, g: Glb, hud: dict[str, np.ndarray]) -> tuple[dict, dict, dict, np.ndarray]:
    prim = g.j["meshes"][0]["primitives"][1]
    pos = g.las(prim["attributes"]["POSITION"]).astype(np.float64)
    nrm = g.las(prim["attributes"]["NORMAL"])
    tri = g.las(prim["indices"]).reshape(-1, 3).astype(np.int64)
    mm, k = m.mm, m.kake
    n, varv = 41, 82
    ringar = len(munhala.RINGAR) * varv
    tunga = 11 * 20 + 2
    tander = (len(pos) - ringar - 1 - tunga) / 30
    if tander != int(tander) or tander < 8:
        raise ValueError("Delytan Mun har inte den uppbyggnad som steget mun och blick skriver.")
    sida, foljer = np.zeros(len(pos)), np.zeros(len(pos))
    for r, ring in enumerate(munhala.RINGAR):
        sida[r * varv:r * varv + n], sida[r * varv + n:(r + 1) * varv] = 1, -1
        foljer[r * varv:(r + 1) * varv] = ring[5]
    jaw = g.las(prim["targets"][m.namn.index("jawOpen")]["POSITION"])
    del_av = np.zeros(len(pos), dtype=int)
    t0, t1 = ringar + 1, len(pos) - tunga
    del_av[t0:t1] = np.where(np.linalg.norm(jaw[t0:t1], axis=1) > 2 * mm, 2, 1)
    del_av[t1:] = 3

    hp = m.nat.pos.astype(np.float64)
    ys0 = float(m.s(k.xm))
    nara = np.flatnonzero((np.abs(hp[:, 0] - k.xm) < k.a + 20 * mm) & (np.abs(hp[:, 1] - ys0) < 45 * mm) & (m.yta.djup(m.nat.pos) < 5 * mm))
    over = np.where(m.sida[nara] != 0, m.sida[nara] > 0, hp[nara, 1] >= m.s(np.clip(hp[nara, 0], k.xa, k.xb)))
    granne = np.zeros(len(pos), dtype=np.int64)
    for tecken, urval in ((1, nara[over]), (-1, nara[~over])):
        val = sida == tecken
        granne[val] = urval[cKDTree(hp[urval]).query(pos[val])[1]]
    f = np.where(sida != 0, foljer, 0.0)[:, None]
    hv = m.falt.halva(pos[:, 0])[:, None]

    mal, bakat = {}, {}
    for stam in dict.fromkeys(x.removesuffix("Left").removesuffix("Right") for x in TAL):
        delar = [x for x in TAL if x.removesuffix("Left").removesuffix("Right") == stam]
        if stam == "tongueUp":
            d = np.zeros_like(pos)
            t = pos[t1:]
            c = t.mean(0)
            langs = (t[:, 2] - t[:, 2].min()) / np.ptp(t[:, 2])
            d[t1:, 1] = 9.0 * mm * S(langs, 0.25, 1.0)
            d[t1:, 2] = 3.0 * mm * S(langs, 0.4, 1.0)
            d[t1:, 1] -= 0.45 * (t[:, 1] - c[1]) * S(langs, 0.4, 1.0)
            mal[stam] = d
            continue
        if stam == "teethLowerDown":
            d = np.zeros_like(pos)
            d[del_av == 2, 1] = -4.5 * mm
            d[del_av == 2, 2] = -1.0 * mm
            mal[stam] = d
            continue
        hel_hud = sum(hud[x] for x in delar)
        hel = f * hel_hud[granne]
        framsida = munhala.Hudframsida(m.nat, m.yta, hel_hud, k.xm, ys0, mm)
        extra = np.zeros_like(hel)
        for nr in range(4):
            val = del_av == nr
            t = tri[val[tri].all(1)]
            if nr == 0:
                extra[:, 2] -= munhala.skjut_bakom(pos + hel, t, framsida, 0.8 * mm, 0.05 * mm)
                continue
            fram = munhala.framfor(pos + hel, t, framsida, 0.6 * mm)
            x = pos[t].mean(1)[:, 0]
            gx = np.linspace(k.xm - 45 * mm, k.xm + 45 * mm, 61)
            b = np.array([fram[np.abs(x - q) < 4 * mm].max(initial=0.0) for q in gx])
            b = np.maximum(gaussian_filter1d(b, 2.0, mode="nearest"), b)
            extra[val, 2] -= np.interp(pos[val, 0], gx, b)
        bakat[stam] = {n_: round(float(-extra[del_av == nr, 2].min() / mm), 2) for nr, n_ in enumerate(("munhala", "ovre", "undre", "tunga"))}
        hel += extra
        if len(delar) == 2:
            mal[delar[0]], mal[delar[1]] = hel * hv, hel * (1 - hv)
        else:
            mal[stam] = hel
    for namn in MIMIK:
        d = f * hud[namn][granne]
        if namn.startswith("jaw"):
            d[del_av >= 2] = np.array([{"jawLeft": 3, "jawRight": -3}.get(namn, 0), 0,
                                       3 if namn == "jawForward" else 0]) * mm
        mal[namn] = d
    n0 = ytnormaler(pos, tri, np.arange(len(pos)))
    mn = {}
    for namn, d in mal.items():
        d[np.linalg.norm(d, axis=1) < 2e-6] = 0
        mal[namn] = d.astype(np.float32)
        mn[namn] = normalandring(n0, ytnormaler(pos + d, tri, np.arange(len(pos))), nrm)
    fram = pos[del_av == 1, 2].max()
    ljus = 0.92 - 0.72 * S((fram - pos[:, 2]) / mm, 1.5, 20.0)
    ljus = np.where(del_av == 0, 1.0, np.where(del_av == 2, 0.5 * ljus, np.where(del_av == 3, 0.35 + 0.4 * ljus, ljus)))
    farg = np.column_stack((ljus, ljus, ljus, np.ones(len(pos)))).astype(np.float32)
    return mal, mn, bakat, farg


def sakra_export(pos, tri, begard, grupper):
    delta, rapport = rata_ut(pos, tri, begard, grupper)
    def levererad(d):
        d = d.astype(np.float32).astype(np.float64)
        d[np.linalg.norm(d, axis=1) < 2e-6] = 0
        return d
    delta = levererad(delta)
    fel = vanda(pos, tri, delta)
    if len(fel):
        index = np.unique(tri[fel])
        avstand = cKDTree(pos[index]).query(pos)[0]
        t = np.clip((avstand - .0015) / .006, 0, 1)
        w = (t*t*(3-2*t))[:, None]
        delta = w*delta + (1-w)*delta[index].mean(axis=0)
        delta, rapport = rata_ut(pos, tri, delta, grupper)
        delta = levererad(delta)
        if len(vanda(pos, tri, delta)):
            raise ValueError("Läppformen vänder trianglar vid export")
    rapport["justerade_exportfel"] = len(fel)
    return delta, rapport


def bygg(inn: Path, ut: Path, arbete: Path) -> dict:
    g = Glb(inn)
    j = g.j
    m = Mun(g, arbete)
    nat = m.nat
    hud = hudformer(m)
    n0 = ytnormaler(nat.pos, nat.tri, m.grp)
    matt = {"mm_i_scenenheter": m.mm, "springans_bredd_mm": round((m.xb - m.xa) / m.mm, 1), "horn_i_springan_per_lapp": int((m.sida > 0).sum()), "former": {}}
    hud_pos, hud_nrm = {}, {}
    for namn in NYA:
        begard = float(np.linalg.norm(hud[namn], axis=1).max())
        d, r = sakra_export(nat.pos, nat.tri, hud[namn], m.grp)
        d[np.linalg.norm(d, axis=1) < 2e-6] = 0
        fick = float(np.linalg.norm(d, axis=1).max())
        kvar = 1.0 if begard == 0 else float(np.sum(d * hud[namn]) / np.sum(hud[namn] ** 2))
        matt["former"][namn] = {"storst_mm": round(fick / m.mm, 2), "begard_mm": round(begard / m.mm, 2), "kvar_av_formen": round(kvar, 4),
                                "vanda_fore": r["vanda_fore"], "vanda_efter": r["vanda_efter"], **({"dampade_varv": r["dampade_varv"]} if "dampade_varv" in r else {})}
        if kvar < MINST_KVAR or r["vanda_efter"]:
            raise ValueError(f"{namn}: {100 * kvar:.0f} % av formen är kvar efter rättningen, {r['vanda_efter']} vända trianglar.")
        hud_pos[namn] = d.astype(np.float32)
        hud_nrm[namn] = normalandring(n0, ytnormaler(nat.pos + d, nat.tri, m.grp), nat.nrm) if begard else np.zeros_like(nat.pos)
    mun_pos, mun_nrm, matt["tander_bakat_mm"], farg = munformer(m, g, hud_pos)
    j["meshes"][0]["primitives"][1]["attributes"]["COLOR_0"] = g.ny(farg, "VEC4", mal=34962)

    natdef = j["meshes"][0]
    for prim, P, N in ((natdef["primitives"][0], hud_pos, hud_nrm), (natdef["primitives"][1], mun_pos, mun_nrm)):
        prim["targets"] += [{"POSITION": g.ny_gles(P[x]), "NORMAL": g.ny_gles(N[x])} for x in NYA]
    gamla, alla = len(m.namn), m.namn + NYA
    natdef["extras"]["targetNames"] = alla
    natdef["weights"] = list(natdef.get("weights") or [0.0] * gamla) + [0.0] * len(NYA)
    noder = {i for i, nod in enumerate(j["nodes"]) if nod.get("mesh") == 0}
    klara = {}
    for klipp in j.get("animations", []):
        for kanal in klipp["channels"]:
            if kanal["target"].get("path") != "weights" or kanal["target"].get("node") not in noder:
                continue
            prov = klipp["samplers"][kanal["sampler"]]
            if prov["output"] not in klara:
                w = g.las(prov["output"]).reshape(-1, gamla)
                klara[prov["output"]] = g.ny(np.hstack((w, np.zeros((len(w), len(NYA)), np.float32))).ravel(), "SCALAR")
            prov["output"] = klara[prov["output"]]
    alla_hud = {**m.gamla, **hud_pos}
    par = lambda n: sum(alla_hud[x].astype(np.float64) for x in (n, f"{n}Left", f"{n}Right") if x in alla_hud)
    glipa = {n: round(float(m.glipa_mm(par(n))), 3) for n in ("jawOpen", "mouthFunnel", "mouthPucker", "mouthUpperUp", "mouthLowerDown", "mouthStretch", "mouthRollLower", "mouthRollUpper", "mouthPress", "personTeeth", "personSmile")}
    j["asset"].setdefault("extras", {})["lappsynk"] = {"version": VERSION, "former": TAL, "enhet": "normerade millimeter (ansiktet 186 mm mellan punkt 10 och 152)", "glipa_mm": glipa}
    matt["dockans_former"] = MIMIK
    matt["glipa_mm"] = glipa
    ut.parent.mkdir(parents=True, exist_ok=True)
    g.spara(ut)
    return matt


def kontrollera(fore: Path, efter: Path) -> list[dict]:
    a, b = Glb(fore), Glb(efter)
    pa, pb = a.j["meshes"][0], b.j["meshes"][0]
    n = len(pa["extras"]["targetNames"])
    lika = lambda x, y: bool(np.array_equal(a.las(x), b.las(y)))
    ut = [
        {"kontroll": "de gamla formernas namn och ordning är kvar", "ok": pb["extras"]["targetNames"][:n] == pa["extras"]["targetNames"]},
        {"kontroll": "de nya formerna ligger sist", "ok": pb["extras"]["targetNames"][n:] == NYA},
        {"kontroll": "hörn, trianglar, UV, leder och vikter är oförändrade", "ok": all(
            lika(p["attributes"][k], q["attributes"][k]) for p, q in zip(pa["primitives"], pb["primitives"]) for k in p["attributes"])
            and all(lika(p["indices"], q["indices"]) for p, q in zip(pa["primitives"], pb["primitives"]))},
        {"kontroll": "de gamla formerna är oförändrade", "ok": all(lika(t["POSITION"], u["POSITION"]) for p, q in zip(pa["primitives"], pb["primitives"]) for t, u in zip(p["targets"], q["targets"]))},
        {"kontroll": "texturerna är oförändrade", "ok": len(a.j["images"]) == len(b.j["images"]) and all(a.bild(i) == b.bild(i) for i in range(len(a.j["images"])))},
        {"kontroll": "leder och klipp är kvar", "ok": [x.get("name") for x in a.j["nodes"]] == [x.get("name") for x in b.j["nodes"]]
            and [x["name"] for x in a.j.get("animations", [])] == [x["name"] for x in b.j.get("animations", [])]},
    ]
    q = pb["primitives"]
    pos = b.las(q[0]["attributes"]["POSITION"]).astype(np.float64)
    tri = b.las(q[0]["indices"]).reshape(-1, 3).astype(np.int64)
    fel = []
    for i, namn in enumerate(NYA):
        d = b.las(q[1 if namn in UTAN_HUD else 0]["targets"][n + i]["POSITION"]).astype(np.float64)
        if not np.any(d) or not np.isfinite(d).all() or (namn not in UTAN_HUD and len(vanda(pos, tri, d))):
            fel.append(namn)
    ut.append({"kontroll": "varje ny form rör sig och har noll vända trianglar", "ok": not fel, "fel": fel})
    return ut


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="inn", required=True, type=Path)
    p.add_argument("--ut", required=True, type=Path)
    a = p.parse_args()
    if a.inn.resolve() == a.ut.resolve():
        raise SystemExit("--ut får inte vara samma fil som --in.")
    prov = a.ut.with_name(a.ut.name + ".tmp")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            matt = bygg(a.inn, prov, Path(tmp))
        kontroller = kontrollera(a.inn, prov)
        fallna = [k for k in kontroller if not k["ok"]]
        if fallna:
            raise SystemExit("STOPP: stegets egna kontroller föll, ingen fil skrivs.\n" + "\n".join(f"  {k}" for k in fallna))
        prov.replace(a.ut)
    except ValueError as fel:
        raise SystemExit(f"STOPP: {fel}") from None
    finally:
        prov.unlink(missing_ok=True)
    kvitto = {"steg": "lappformer", "version": VERSION, "in": {"fil": a.inn.name, "sha256": sha(a.inn)},
              "ut": {"fil": a.ut.name, "sha256": sha(a.ut), "byte": a.ut.stat().st_size}, "skript": {"lappformer.py": sha(Path(__file__))},
              "kontroller": kontroller, "matt": matt}
    with open(a.ut.with_suffix(".lappformer.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(kvitto, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for namn, r in matt["former"].items():
        print(f"  {namn}: {r}")
    print(f"  läppglipa i mm vid styrkan 1: {matt['glipa_mm']}")
    print(f"  tänder och munhåla bakåt (mm): {matt['tander_bakat_mm']}")
    print(f"  {len(kontroller)} av {len(kontroller)} egna kontroller godkända")
    print(f"KLAR {a.ut} sha256 {kvitto['ut']['sha256']}")


if __name__ == "__main__":
    for strom in (sys.stdout, sys.stderr):
        strom.reconfigure(encoding="utf-8")
    main()
