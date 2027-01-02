# Steget mun: läpparnas snitt, käken, blicken och leendena på personens egen yta.
# Speglad ur games (motor/bygge/miner/mun_blick.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import argparse
import hashlib
import io
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates, median_filter
from scipy.optimize import nnls
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HAR = Path(__file__).resolve().parent
sys.path.insert(0, str(HAR))
if str(HAR.parent) not in sys.path:
    sys.path.insert(1, str(HAR.parent))
import lokalt
from lokalt import BARN
from glbfil import Glb
from nat import Nat, grupper, normalandring, ytnormaler
from raster import Vy, farglagg, rasterisera
import drivning
import kontroll
import minbilder
import munhala
from minfalt import KVAR_MINST, Minfalt, rata_ut, vanda


MP = Path(lokalt.python())
VERSION = "097-3"
SKRIPT = ("mun_blick.py", "minbilder.py", "minfalt.py", "munhala.py", "drivning.py", "kontroll.py", "nat.py", "glbfil.py",
          "raster.py", "mp_las.py", "forval.json")

INRE_OVRE = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
INRE_UNDRE = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]
MUNGIPA_H, MUNGIPA_V = 61, 291
PANNA, HAKA = 10, 152
ORA_H, ORA_V = 234, 454
OGON = {
    "Left": dict(yttre=263, inre=362, ovre=[263, 466, 388, 387, 386, 385, 384, 398, 362],
                 undre=[263, 249, 390, 373, 374, 380, 381, 382, 362], iris=473, ring=[474, 475, 476, 477]),
    "Right": dict(yttre=33, inre=133, ovre=[33, 246, 161, 160, 159, 158, 157, 173, 133],
                  undre=[33, 7, 163, 144, 145, 153, 154, 155, 133], iris=468, ring=[469, 470, 471, 472]),
}

ANSIKTSHOJD_MM = 186.0
YTNARA_MM = 1.5
STORSTA_KAKVINKEL = 28.0
STORSTA_GLIPA = 0.40
FRAMGLIDNING_MM = 5.0
BAKAT_OVRE = 0.35
VRA = 0.10
LOCK = {"Up": (0.55, 0.25), "Down": (0.90, 0.20)}
NYA_FORMER = ["jawOpen", "eyeLookUpLeft", "eyeLookDownLeft", "eyeLookInLeft", "eyeLookOutLeft",
              "eyeLookUpRight", "eyeLookDownRight", "eyeLookInRight", "eyeLookOutRight",
              "personSmileLeft", "personSmileRight", "personTeethLeft", "personTeethRight"]
BLUNDAR_VID = 0.88
BRYN_HOGST = 1.4
BRYN_FORSTARKNING = 3.5


def sha(fil: Path) -> str:
    h = hashlib.sha256()
    with open(fil, "rb") as f:
        for bit in iter(lambda: f.read(1 << 20), b""):
            h.update(bit)
    return h.hexdigest()


def S(x, a=0.0, b=1.0):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Yta:

    def __init__(self, vy: Vy, zbuf: np.ndarray):
        self.vy, self.z = vy, zbuf
        fylld = np.where(np.isfinite(zbuf), zbuf, np.nanmin(np.where(np.isfinite(zbuf), zbuf, np.nan)))
        self.mjuk = gaussian_filter(fylld, 1.5)

    def slat(self, sigma: float):
        bild = gaussian_filter(self.mjuk, sigma * self.vy.skala)

        def hojd(xy: np.ndarray) -> np.ndarray:
            px = self.vy.till_bild(np.column_stack((xy, np.zeros(len(xy)))))
            return map_coordinates(bild, [px[:, 1], px[:, 0]], order=1, mode="nearest")
        return hojd

    def djup(self, pos: np.ndarray) -> np.ndarray:
        px = np.rint(self.vy.till_bild(pos)).astype(int)
        inne = (px[:, 0] >= 0) & (px[:, 0] < self.vy.sida) & (px[:, 1] >= 0) & (px[:, 1] < self.vy.sida)
        d = np.full(len(pos), np.inf)
        d[inne] = self.z[px[inne, 1], px[inne, 0]] - pos[inne, 2]
        return d

    def hojd(self, xy: np.ndarray) -> np.ndarray:
        px = self.vy.till_bild(np.column_stack((xy, np.zeros(len(xy)))))
        return map_coordinates(self.mjuk, [px[:, 1], px[:, 0]], order=1, mode="nearest")


def ansiktspunkter(g: Glb, nat: Nat, arbete: Path):
    j = g.j
    skinn = j["skins"][0]
    bind = g.las(skinn["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    lednamn = [j["nodes"][i].get("name") for i in skinn["joints"]]
    if "Head" not in lednamn or "HeadTop_End" not in lednamn:
        raise ValueError("Filen saknar lederna Head och HeadTop_End.")
    led = {n: np.linalg.inv(bind[lednamn.index(n)])[:3, 3] for n in ("Head", "HeadTop_End")}
    hh = led["HeadTop_End"][1] - led["Head"][1]
    vy = Vy(led["Head"][0], led["Head"][1] + 0.45 * hh, 1.5 * hh, 1280)
    huvud = np.flatnonzero(nat.pos[nat.tri][:, :, 1].min(1) > led["Head"][1] - 0.6 * hh)
    idbuf, bary, zbuf = rasterisera(nat.pos.astype(np.float64), nat.tri[huvud], vy)
    mat = j["materials"][j["meshes"][0]["primitives"][0]["material"]]
    bildnr = j["textures"][mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    textur = np.asarray(Image.open(io.BytesIO(g.bild(bildnr))).convert("RGB"))
    bild = farglagg(idbuf, bary, nat.tri[huvud], nat.uv, textur)
    fil = arbete / "front.png"
    Image.fromarray(bild).save(fil)
    ut = arbete / "front-punkter.json"
    subprocess.run([str(MP), "-B", str(HAR / "mp_las.py"), str(ut), str(fil)], check=True, stdout=subprocess.DEVNULL, **BARN)
    svar = json.loads(ut.read_text("utf-8")).get(str(fil))
    if not svar:
        raise ValueError("MediaPipe hittar inget ansikte i renderingen av huvudet (yaw 0°).")
    px = np.array(svar["punkter"])[:, :2] * vy.sida - 0.5
    xy = vy.till_modell(px)
    yta = Yta(vy, zbuf)
    rad = np.clip(np.rint(px[:, 1]).astype(int), 0, vy.sida - 1)
    kol = np.clip(np.rint(px[:, 0]).astype(int), 0, vy.sida - 1)
    L = np.column_stack((xy, zbuf[rad, kol]))
    for i in (PANNA, HAKA, MUNGIPA_H, MUNGIPA_V, 13, 14, 33, 133, 362, 263, 468, 473):
        if not np.isfinite(L[i]).all():
            raise ValueError(f"Ansiktspunkt {i} hamnar utanför huvudets yta.")
    R = np.array(svar["matris"], dtype=np.float64)[:3, :3]
    return L, yta, bild, textur, svar["varden"], R / np.linalg.norm(R, axis=0, keepdims=True)


def forfina_omraden(nat: Nat, yta: Yta, L: np.ndarray, mm: float) -> dict:
    ys = 0.5 * (L[13, 1] + L[14, 1])
    xh, xv = L[MUNGIPA_H, 0], L[MUNGIPA_V, 0]
    rutor = [[(xh - 14 * mm, xv + 14 * mm, ys - 24 * mm, ys + 16 * mm)], [(xh - 4 * mm, xv + 4 * mm, ys - 9 * mm, ys + 8 * mm)]]
    for o in OGON.values():
        p = L[o["ovre"] + o["undre"]]
        x0, x1, y0, y1 = p[:, 0].min(), p[:, 0].max(), p[:, 1].min(), p[:, 1].max()
        rutor[0].append((x0 - 5 * mm, x1 + 5 * mm, y0 - 7 * mm, y1 + 10 * mm))
        rutor[1].append((x0 - 2 * mm, x1 + 2 * mm, y0 - 3 * mm, y1 + 4 * mm))
    fore = len(nat.tri)
    for omgang in rutor:
        d = yta.djup(nat.pos)
        nara = (d[nat.tri] <= YTNARA_MM * mm).all(1)
        c = nat.pos[nat.tri].mean(1)
        val = np.zeros(len(nat.tri), dtype=bool)
        for x0, x1, y0, y1 in omgang:
            val |= (c[:, 0] > x0) & (c[:, 0] < x1) & (c[:, 1] > y0) & (c[:, 1] < y1)
        nat.forfina(np.flatnonzero(val & nara))
    return {"trianglar_fore": fore, "trianglar_efter": len(nat.tri)}


def lappspringa(L: np.ndarray, yta: Yta, bild: np.ndarray, mm: float):
    ovre, undre = L[INRE_OVRE], L[INRE_UNDRE]
    px = np.concatenate([[L[MUNGIPA_H, 0]], 0.5 * (ovre[:, 0] + undre[:, 0]), [L[MUNGIPA_V, 0]]])
    py = np.concatenate([[L[MUNGIPA_H, 1]], 0.5 * (ovre[:, 1] + undre[:, 1]), [L[MUNGIPA_V, 1]]])
    ordn = np.argsort(px)
    grov = PchipInterpolator(px[ordn], py[ordn])
    vy = yta.vy
    k0 = int(np.ceil((px.min() - vy.x0) * vy.skala - 0.5))
    k1 = int(np.floor((px.max() - vy.x0) * vy.skala - 0.5))
    kol = np.arange(k0, k1 + 1)
    x = vy.x0 + (kol + 0.5) / vy.skala
    r0 = (vy.y1 - grov(x)) * vy.skala - 0.5
    ljus = gaussian_filter(bild.astype(np.float64) @ [0.299, 0.587, 0.114], 1.2)
    halv = int(round(2.2 * mm * vy.skala))
    steg = np.arange(-halv, halv + 1)
    rader = np.clip(np.rint(r0)[:, None].astype(int) + steg[None, :], 0, vy.sida - 1)
    kostnad = ljus[rader, kol[:, None]] + 0.04 * steg[None, :] ** 2
    vald = rader[np.arange(len(kol)), np.argmin(kostnad, axis=1)].astype(np.float64)
    vald = gaussian_filter1d(median_filter(vald, 9, mode="nearest"), 5.0, mode="nearest")
    u = (x - x[0]) / (x[-1] - x[0])
    tillit = S(u, 0.04, 0.14) * S(1 - u, 0.04, 0.14)
    rad = r0 + tillit * (vald - r0)
    y = vy.y1 - (rad + 0.5) / vy.skala
    flytt = (rad - r0) / vy.skala / mm
    matt = {"forfining_mm_median": float(np.median(np.abs(flytt))), "forfining_mm_storst": float(np.abs(flytt).max())}

    def s(xv):
        return np.interp(xv, x, y)

    return s, float(x[0]), float(x[-1]), matt


def synliga_trianglar(nat: Nat, yta: Yta, zon: np.ndarray) -> np.ndarray:
    val = np.flatnonzero(zon)
    idbuf, _, _ = rasterisera(nat.pos.astype(np.float64), nat.tri[val], yta.vy)
    syns = np.zeros(len(nat.tri), dtype=bool)
    syns[val[np.unique(idbuf[idbuf >= 0])]] = True
    return syns


def _grannar(nycklar: np.ndarray, agare: np.ndarray, antal: int, bara_tva: bool):
    ordn = np.argsort(nycklar, kind="stable")
    k, a = nycklar[ordn], agare[ordn]
    samma = k[1:] == k[:-1]
    if bara_tva:
        _, start, n = np.unique(k, return_index=True, return_counts=True)
        tva = start[n == 2]
        return coo_matrix((np.ones(len(tva)), (a[tva], a[tva + 1])), shape=(antal, antal))
    i = np.flatnonzero(samma)
    return coo_matrix((np.ones(len(i)), (a[i], a[i + 1])), shape=(antal, antal))


def _kantnycklar(g: np.ndarray):
    N = int(g.max()) + 1
    e = np.concatenate([g[:, [0, 1]], g[:, [1, 2]], g[:, [2, 0]]])
    return e.min(1) * N + e.max(1), np.tile(np.arange(len(g)), 3)


def hudtrianglar(nat: Nat, yta: Yta, zon: np.ndarray, mm: float) -> np.ndarray:
    syns = synliga_trianglar(nat, yta, zon)
    val = np.flatnonzero(zon)
    pos = nat.pos.astype(np.float64)
    t = nat.tri[val]
    nz = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
    nz = nz[:, 2] / np.maximum(np.linalg.norm(nz, axis=1), 1e-20)
    djup = yta.djup(nat.pos)[t].max(1)
    tillaten = (syns[val]) | ((djup < 5 * mm) & (nz > 0.25))
    nycklar, agare = _kantnycklar(grupper(nat.pos)[t])
    graf = _grannar(nycklar, agare, len(val), bara_tva=True).tocsr()
    graf = graf[tillaten][:, tillaten]
    _, komp = connected_components(graf, directed=False)
    med_synlig = np.zeros(int(komp.max()) + 1 if len(komp) else 0, dtype=bool)
    med_synlig[komp[syns[val][tillaten]]] = True
    hud = np.zeros(len(nat.tri), dtype=bool)
    hud[val[np.flatnonzero(tillaten)[med_synlig[komp]]]] = True
    return hud | syns


def snitta_lapparna(nat: Nat, yta: Yta, s, xh: float, xv: float, mm: float) -> dict:
    pos = nat.pos.astype(np.float64)
    c = pos[:, 1] - s(np.clip(pos[:, 0], xh, xv))
    c = np.where(np.abs(c) < 2e-5, np.where(c >= 0, 2e-5, -2e-5), c)
    mitt = pos[nat.tri].mean(1)
    ys0 = float(s(0.5 * (xh + xv)))
    zon = (mitt[:, 0] > xh - 16 * mm) & (mitt[:, 0] < xv + 16 * mm) & (mitt[:, 1] > ys0 - 40 * mm) & (mitt[:, 1] < ys0 + 22 * mm)
    zon &= yta.djup(nat.pos)[nat.tri].max(1) < 75 * mm
    hud = hudtrianglar(nat, yta, zon, mm)
    kand = (hud & (mitt[:, 0] > xh - 2 * mm) & (mitt[:, 0] < xv + 2 * mm)
            & (np.abs(mitt[:, 1] - s(np.clip(mitt[:, 0], xh, xv))) < 12 * mm))
    a, b = nat.kanter(np.flatnonzero(kand))
    skild = c[a] - c[b]
    t = c[a] / np.where(skild == 0, 1.0, skild)
    xk = pos[a, 0] + t * (pos[b, 0] - pos[a, 0])
    val = ((c[a] > 0) != (c[b] > 0)) & (xk >= xh) & (xk <= xv)
    a, b, t = a[val], b[val], np.clip(t[val], 0.05, 0.95)
    n0 = nat.n
    nytt, fa = nat.dela(a, b, t)
    kand, hud, zon = kand[fa], hud[fa], zon[fa]
    cc = np.concatenate([c, np.zeros(len(nytt))])
    idx = np.flatnonzero(kand)
    tk = nat.tri[idx]
    i_springan = np.zeros(nat.n, dtype=bool)
    i_springan[nytt] = True
    g = grupper(nat.pos)[tk]
    nycklar, agare = _kantnycklar(g)
    langs = np.concatenate([i_springan[tk[:, [0, 1]]].all(1), i_springan[tk[:, [1, 2]]].all(1), i_springan[tk[:, [2, 0]]].all(1)])
    lapp = np.where(cc[tk].sum(1) < 0, -1, 1)
    nycklar = nycklar * 2 + np.tile(lapp > 0, 3)
    _, komp = connected_components(_grannar(nycklar[~langs], agare[~langs], len(idx), bara_tva=False), directed=False)
    pk = nat.pos[tk].mean(1).astype(np.float64)
    avst = np.abs(pk[:, 1] - s(np.clip(pk[:, 0], xh, xv)))
    forankrad = (np.bincount(komp, weights=(avst > 6 * mm).astype(float)) > 0)[komp]
    lapp = np.where(forankrad, lapp, -lapp)
    sida = np.zeros(nat.n + len(nytt), dtype=np.int8)
    for tecken in (1, -1):
        sida[np.unique(tk[~forankrad & (lapp == tecken)])] = tecken
    kopior = nat.kopiera_horn(nytt)
    byt = np.arange(nat.n)
    byt[nytt] = kopior
    undre = idx[lapp < 0]
    nat.tri[undre] = byt[nat.tri[undre]]
    sida[nytt], sida[kopior] = 1, -1
    return {"sida": sida, "ovre": nytt, "undre": kopior, "hud": hud, "zon": zon,
            "matt": {"delade_kanter": int(len(a)), "horn_i_springan_per_lapp": int(len(nytt)), "horn_fore": int(n0),
                     "trianglar_i_avskurna_remsor": int((~forankrad).sum())}}


def ta_bort_dolt(nat: Nat, yta: Yta, hud: np.ndarray, zon: np.ndarray, s, xa: float, xb: float, mm: float):
    mitt = nat.pos[nat.tri].mean(1).astype(np.float64)
    ys = s(np.clip(mitt[:, 0], xa, xb))
    dold = (zon & ~hud & (mitt[:, 0] > xa - 9 * mm) & (mitt[:, 0] < xb + 9 * mm)
            & (mitt[:, 1] > ys - 32 * mm) & (mitt[:, 1] < ys + 14.5 * mm))
    nat.ta_bort_trianglar(dold)
    return {"borttagna_dolda_trianglar": int(dold.sum())}, dold


class Kake:

    def __init__(self, L: np.ndarray, s, xa: float, xb: float, zs, mm: float, fh: float, glipa: float, mungipa: float):
        self.s, self.xa, self.xb, self.mm = s, xa, xb, mm
        self.xm, self.a = 0.5 * (xa + xb), 0.5 * (xb - xa)
        self.yhaka = float(L[HAKA, 1])
        self.led = np.array([0.5 * (L[ORA_H, 1] + L[ORA_V, 1]) - 0.10 * fh, 0.5 * (L[ORA_H, 2] + L[ORA_V, 2])])
        mitt = np.array([float(s(self.xm)), float(zs(self.xm))])
        self.glipa, self.mungipa = glipa, mungipa
        self.arm = float(np.linalg.norm(mitt - self.led))
        lo, hi = np.radians(2.0), np.radians(STORSTA_KAKVINKEL)
        for _ in range(60):
            v = 0.5 * (lo + hi)
            if -self._vrid(mitt[None, :], v)[0, 0] < self.glipa:
                lo = v
            else:
                hi = v
        self.vinkel = 0.5 * (lo + hi)
        self.sankning = max(0.0, self.glipa + float(self._vrid(mitt[None, :], self.vinkel)[0, 0]))
        self.framglid = FRAMGLIDNING_MM * mm

    def _vrid(self, yz: np.ndarray, v: float) -> np.ndarray:
        r = yz - self.led
        c, si = np.cos(v), np.sin(v)
        return np.column_stack((r[:, 0] * c - r[:, 1] * si, r[:, 0] * si + r[:, 1] * c)) - r

    def flytt(self, pos: np.ndarray) -> np.ndarray:
        yz = pos[:, 1:3].astype(np.float64)
        d = self._vrid(yz, self.vinkel)
        ton = S(np.linalg.norm(yz - self.led, axis=1) / self.arm, 0.15, 0.8)
        d[:, 0] -= self.sankning * ton
        d[:, 1] += self.framglid * ton
        return np.column_stack((np.zeros(len(pos)), d))

    def forflyttning(self, pos: np.ndarray, sida: np.ndarray) -> np.ndarray:
        au, over, hojd, ned = self._lage(pos, sida)
        zu = BAKAT_OVRE + (1 - BAKAT_OVRE) * np.where(au <= 1, self.glipform(au), 0.0)
        andel = np.where(over, BAKAT_OVRE, zu + (1 - zu) * S(hojd / ned))
        d = self.flytt(pos)
        d[:, 2] *= andel
        return self.vikt(pos, sida)[:, None] * d

    def _lage(self, pos: np.ndarray, sida: np.ndarray):
        x, y = pos[:, 0].astype(np.float64), pos[:, 1].astype(np.float64)
        au = np.abs(self.u(x))
        dv = y - self.s(np.clip(x, self.xa, self.xb))
        over = np.where(sida != 0, sida > 0, dv >= 0)
        hojd = np.where(sida != 0, 0.0, np.abs(dv))
        ned = self.a * (0.35 + 0.75 * S(au, 0.5, 1.5))
        return au, over, hojd, ned

    def u(self, x):
        return (np.asarray(x, dtype=np.float64) - self.xm) / self.a

    @staticmethod
    def glipform(au):
        return np.clip(1 - np.minimum(au, 1.0) ** 2, 0, 1) ** 0.75

    def vikt_ovre(self, au):
        return np.where(au <= 1, self.mungipa * (1 - self.glipform(au)), self.mungipa * (1 - 0.55 * S(au, 1.0, 2.2)))

    def vikt_undre(self, au):
        return np.where(au <= 1, self.mungipa + (1 - self.mungipa) * self.glipform(au), self.vikt_ovre(au))

    def vikt(self, pos: np.ndarray, sida: np.ndarray) -> np.ndarray:
        mm, a = self.mm, self.a
        y, z = pos[:, 1].astype(np.float64), pos[:, 2].astype(np.float64)
        au, over, hojd, ned = self._lage(pos, sida)
        wo, wu = self.vikt_ovre(au), self.vikt_undre(au)
        w_over = wo * (1 - S(hojd, 0, 0.9 * a))
        w_under = wu + (1 - wu) * S(hojd / ned)
        w = np.where(over, w_over, w_under)
        w *= S(z, self.led[1], self.led[1] + 60 * mm)
        w *= 1 - S(self.yhaka - y, 0, max(45 * mm, 1.6 * self.glipa))
        w *= 1 - S(au, 3.0, 4.2)
        return w


def blickformer(nat: Nat, yta: Yta, L: np.ndarray, mm: float, sida: str, vag: dict) -> tuple[dict, dict]:
    o = OGON[sida]
    pos = nat.pos.astype(np.float64)
    hy, hi = L[o["yttre"], :2], L[o["inre"], :2]
    origo = 0.5 * (hy + hi)
    e1 = (hi - hy) if hi[0] > hy[0] else (hy - hi)
    bredd = float(np.linalg.norm(e1))
    e1 = e1 / bredd
    e2 = np.array([-e1[1], e1[0]])
    lokal = lambda xy: ((xy - origo) @ e1, (xy - origo) @ e2)
    pa, pb = -bredd / 2, bredd / 2

    def kurva(index, lyft):
        p, q = lokal(L[index, :2])
        ordn = np.argsort(p)
        p, q = p[ordn], q[ordn]
        behall = np.concatenate([[True], np.diff(p) > 1e-6])
        f = PchipInterpolator(p[behall], q[behall])
        return lambda x: f(np.clip(x, pa, pb)) + lyft * np.sin(np.pi * np.clip((x - pa) / bredd, 0, 1))

    qo, qu = kurva(o["ovre"], 0.8 * mm), kurva(o["undre"], -0.6 * mm)
    cp, cq = lokal(L[o["iris"], :2][None, :])
    cp, cq = float(cp[0]), float(cq[0])
    radie = float(np.mean(np.linalg.norm(L[o["ring"], :2] - L[o["iris"], :2], axis=1)))
    zon = 0.6 * radie
    p, q = lokal(pos[:, :2])
    nara = yta.djup(nat.pos) <= YTNARA_MM * mm
    ovre, undre = qo(p), qu(p)
    inne = nara & (p > pa) & (p < pb) & (q > undre) & (q < ovre)
    kant = 1.5 * mm
    hojd = yta.slat(1.2 * mm)

    def till_delta(val, pn, qn):
        xy0 = pos[val, :2]
        xy1 = origo + pn[:, None] * e1 + qn[:, None] * e2
        d = np.zeros((nat.n, 3), dtype=np.float32)
        d[val, :2] = xy1 - xy0
        d[val, 2] = hojd(xy1) - hojd(xy0)
        return d

    def vagratt(A):
        z1, z2 = cp - zon, cp + zon
        ka, kb = min(pa + VRA * bredd, 0.5 * (pa + z1)), max(pb - VRA * bredd, 0.5 * (pb + z2))
        vita, vra = (kb - z2, pb - kb) if A > 0 else (z1 - ka, ka - pa)
        Ae = np.sign(A) * min(abs(A), 0.8 * vita + 0.6 * vra)
        trangs = np.sign(A) * max(0.0, abs(Ae) - 0.8 * vita)
        knutar = [pa, ka, z1, z2, kb, pb]
        nya = ([pa, ka + 0.15 * Ae, z1 + Ae, z2 + Ae, kb + trangs, pb] if A > 0 else
               [pa, ka + trangs, z1 + Ae, z2 + Ae, kb + 0.15 * Ae, pb])
        pi, qi = p[inne], q[inne]
        du, dl = ovre[inne] - qi, qi - undre[inne]
        pn = pi + (np.interp(pi, knutar, nya) - pi) * S(np.minimum(du, dl) / kant)
        hog = qo(pn) - np.minimum(du, kant)
        lag = qu(pn) + np.minimum(dl, kant)
        qn = np.where(lag <= hog, np.clip(qi, lag, hog), qu(pn) + (qo(pn) - qu(pn)) * dl / np.maximum(dl + du, 1e-9))
        return till_delta(inne, pn, qn), float(Ae)

    def lodratt(A, lu, ll):
        prof = S((p - pa) / (0.12 * bredd)) * S((pb - p) / (0.12 * bredd))
        Ai = A * prof
        bu, bl = lu * Ai, ll * Ai
        Du, Dl = 0.30 * bredd, 0.20 * bredd
        qn = q.copy()
        Lc = ovre - undre
        s_ = q - undre
        s1 = np.clip(cq - zon - undre, 0, Lc)
        s2 = np.clip(cq + zon - undre, 0, Lc)
        Az = np.clip(Ai, np.minimum(bl - 0.7 * s1, bu + 0.7 * (Lc - s2)), np.maximum(bl - 0.7 * s1, bu + 0.7 * (Lc - s2)))
        under_zon = bl + s_ * (s1 + Az - bl) / np.maximum(s1, 1e-9)
        over_zon = s2 + Az + (s_ - s2) * (Lc + bu - s2 - Az) / np.maximum(Lc - s2, 1e-9)
        sn = np.where(s_ < s1, under_zon, np.where(s_ <= s2, s_ + Az, over_zon))
        qn = np.where(inne, undre + sn, qn)
        spann = nara & (p > pa) & (p < pb)
        over = spann & (q >= ovre) & (q < ovre + Du)
        under = spann & (q <= undre) & (q > undre - Dl)
        qn = np.where(over, q + bu * (1 - S((q - ovre) / Du)), qn)
        qn = np.where(under, q + bl * (1 - S((undre - q) / Dl)), qn)
        val = inne | over | under
        return till_delta(val, p[val], qn[val]), float(A)

    inat = 1 if sida == "Right" else -1
    former, matt = {}, {"ogonbredd": bredd, "irisradie": radie, "horn_i_springan": int(inne.sum())}
    for riktning in ("Up", "Down", "In", "Out"):
        A = vag[riktning] * bredd
        if riktning == "In":
            d, Ae = vagratt(inat * A)
        elif riktning == "Out":
            d, Ae = vagratt(-inat * A)
        elif riktning == "Up":
            d, Ae = lodratt(A, *LOCK["Up"])
        else:
            d, Ae = lodratt(-A, *LOCK["Down"])
        former[f"eyeLook{riktning}{sida}"] = d
        matt[f"eyeLook{riktning}{sida}"] = {"iris_flytt": abs(Ae), "begard": A, "horn": int(np.any(d != 0, axis=1).sum())}
    return former, matt


def vid_punkt(nat: Nat, yta: Yta, d: np.ndarray, punkt: np.ndarray, mm: float) -> np.ndarray:
    avst = np.linalg.norm(nat.pos[:, :2] - punkt[:2], axis=1) + np.where(yta.djup(nat.pos) < 3 * mm, 0, 1.0)
    nara = np.union1d(np.flatnonzero(avst < 1.5 * mm), np.argsort(avst, kind="stable")[:4])
    return d[nara].mean(0).astype(np.float64)


def drivningstabell(nat: Nat, L: np.ndarray, egna: dict, namn: list, former: dict, e: float, yta: Yta, mm: float) -> dict:
    gammal = dict(zip(namn, nat.mal_pos))
    vid = lambda d, i: vid_punkt(nat, yta, d, L[i], mm)[1] / e
    ogon, leende = {}, {}
    for s in ("Left", "Right"):
        o = minbilder.OGA[s]
        ner = former[f"eyeLookDown{s}"]
        sanker = (vid(ner, o["undre"]) - vid(ner, o["ovre"])) / max(L[o["ovre"], 1] - L[o["undre"], 1], 1e-6) * e
        ogon[s] = {"blunda": egna[f"blunda_{s}"]["varde"], "stangt_vid": BLUNDAR_VID, "blink_vid_blick_ner": egna[f"blick_ner_lock_{s}"]["andel"],
                   "blick_ner_sanker_locket": float(np.clip(sanker, 0, 0.6))}
        kind = max(vid(gammal[f"cheekSquint{s}"], o["undre"]), 1e-3) / ((L[o["ovre"], 1] - L[o["undre"], 1]) / e) if f"cheekSquint{s}" in gammal else np.inf
        smalare = {}
        for k in ("stangt", "tander"):
            E = egna[f"leende_{k}"]
            rest = [(1 - E["ogat_oppet"][x]) / (1 - min(egna[f"blunda_{x}"]["oppning_kvar"], 0.4)) - E["blink"][x] / egna[f"blunda_{x}"]["varde"] for x in minbilder.SIDOR]
            smalare[f"kind_{k}"] = float(np.clip(np.mean(rest) / kind, 0, 1))
        leende[s] = {"stangt": egna["leende_stangt"]["varde"][s], "tander": egna["leende_tander"]["varde"][s], **smalare}
    B = egna["bryn"]
    brynformer = [n for n in ("browInnerUp", "browOuterUpLeft", "browOuterUpRight") if n in gammal]
    bryn = {}
    if brynformer:
        A, y = [], []
        for del_, per_sida in minbilder.BRYN.items():
            for s, punkter in per_sida.items():
                A.append([float(np.mean([vid(gammal[n], i) for i in punkter])) for n in brynformer])
                y.append(B["lyft"][del_][s])
        styrka = nnls(np.array(A), np.array(y))[0]
        for n, w in zip(brynformer, styrka):
            w, varde = min(float(w), BRYN_HOGST), B["varde"][n]
            per = float(np.clip(w / max(varde, 0.1), 1.0, BRYN_FORSTARKNING))
            inre = 0.0 if n == "browInnerUp" else max(0.0, w - per * varde) / max(B["varde"]["browInnerUp"], 0.1)
            bryn[n] = {"per_varde": per, "per_inre": inre, "hogst": BRYN_HOGST}
    t = {"enhet_glipa": "andel av avståndet mellan de yttre ögonvrårna (punkt 33 och 263), vilans glipa fråndragen",
         "glipa": {"tander": egna["leende_tander"]["glipa"], "lappvarde": egna["leende_tander"]["lappvarde"], "per_jawOpen": egna["oppen_mun"]["glipa_per_jawOpen"],
                   "form": formglipa(egna)},
         "leende": leende, "ogon": ogon, "bryn": bryn}
    return avrunda(t)


def formglipa(egna: dict) -> float:
    return min(float(egna["oppen_mun"]["glipa_per_jawOpen"]), STORSTA_GLIPA)


def avrunda(x, siffror: int = 4):
    if isinstance(x, dict):
        return {k: avrunda(v, siffror) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [avrunda(v, siffror) for v in x]
    if isinstance(x, (float, np.floating)):
        return round(float(x), siffror)
    return x


def per_form(egna: dict, t: dict, fargkalla: dict) -> dict:
    g = t["glipa"]
    kapad = f"; bilden gav {g['per_jawOpen']:.2f} per jawOpen, formen är byggd för högst {STORSTA_GLIPA:.2f}" if g["per_jawOpen"] > g["form"] else ""
    ut = {"jawOpen": {"tal": f"läppglipa {g['form']:.2f} ögonavstånd vid styrkan 1{kapad}", "kalla": egna["oppen_mun"]["kalla"]}}
    for r in ("Up", "Down", "In", "Out"):
        ut[f"eyeLook{r}Left och Right"] = {"tal": f"irisens väg {egna[f'blick_{r}']['vag']:.3f} ögonbredder vid värdet 1", "kalla": egna[f"blick_{r}"]["kalla"]}
    for form, k, kind in (("personSmile", "leende_stangt", "stangt"), ("personTeeth", "leende_tander", "tander")):
        F = egna[k]["falt"]
        ut[f"{form}Left och Right"] = {"tal": f"mungiporna upp {0.5 * (F[61, 1] + F[291, 1]):+.3f}, munnen bredare {F[291, 0] - F[61, 0]:+.3f} ögonavstånd; "
                                              f"full styrka vid mouthSmile {t['leende']['Left'][kind]:.2f} (vänster) och {t['leende']['Right'][kind]:.2f} (höger)"
                                              + (f"; läppglipa {egna[k]['glipa']:.3f}" if "glipa" in egna[k] else ""), "kalla": egna[k]["kalla"]}
    for s in ("Left", "Right"):
        ut[f"eyeBlink{s} (gammal form, styrkan)"] = {"tal": f"slutet öga vid värdet {t['ogon'][s]['blunda']:.2f}", "kalla": egna[f"blunda_{s}"]["kalla"]}
    for n, m in t["bryn"].items():
        ut[f"{n} (gammal form, styrkan)"] = {"tal": f"{m['per_varde']:.2f} gånger värdet" + (f" och {m['per_inre']:.2f} gånger browInnerUp" if m["per_inre"] else "") + f", högst {m['hogst']:.1f}", "kalla": egna["bryn"]["kalla"]}
    for n, k in fargkalla.items():
        ut[f"färgen: {n}"] = {"tal": "ljusheten mot hudens", "kalla": k}
    return ut


def poser(bilder: dict, egna: dict, t: dict, nat: Nat, yta: Yta, namn: list, former: dict, mun: dict, mitt: tuple, mm: float) -> dict:
    vila = bilder.get(egna["vila"]["steg"])
    alla = {**dict(zip(namn, nat.mal_pos)), **former}
    ut = {}
    for steg, b in bilder.items() if vila is not None else ():
        v = {k: float(np.clip(x - vila.varden.get(k, 0), 0, 1)) for k, x in b.varden.items()}
        w = {k: x for k, x in drivning.driv(v, b.glipa - vila.glipa, t).items() if k in alla and x > 0.005}
        d = sum((x * alla[k].astype(np.float64) for k, x in w.items()), np.zeros((nat.n, 3)))
        m = mun["pos"] + sum((x * mun["mal_pos"][k].astype(np.float64) for k, x in w.items()), np.zeros(mun["pos"].shape))
        fram = munhala.framfor(m, mun["tri"], munhala.Hudframsida(nat, yta, d, *mitt, mm), 0.0).max(initial=0.0) / mm
        ut[steg] = {"styrka": avrunda(w, 3), "vanda_trianglar": int(len(vanda(nat.pos.astype(np.float64), nat.tri, d))), "munnen_framfor_huden_mm": round(float(fram), 2)}
    return ut


def nasskugga(pos, punkter, mm):
    ljus = np.ones(len(pos), dtype=np.float32)
    for inre, ovre, yttre in ((99, 60, 98), (328, 290, 327)):
        mitt = (punkter[inre] + punkter[ovre]) / 2
        bredd = abs(punkter[yttre, 0] - punkter[2, 0]) / mm
        if not (10 <= bredd <= 28 and np.isfinite(mitt).all()):
            continue
        radier = mm * np.array([.36 * bredd, 4.0, 7.0])
        r2 = np.sum(((pos - mitt) / radier) ** 2, axis=1)
        ljus = np.minimum(ljus, 1 - .32 * np.maximum(0, 1 - r2) ** 2)
    return ljus


def bygg(inn: Path, ut: Path, session: Path | None, arbete: Path, tvinga_forval: dict | None = None) -> dict:
    g = Glb(inn)
    j = g.j
    if len(j["meshes"]) != 1 or len(j["meshes"][0]["primitives"]) != 1:
        raise ValueError("Steget väntar sig en fil med en hudyta (ett nät med en delyta). Har filen redan en mun?")
    natdef = j["meshes"][0]
    prim = natdef["primitives"][0]
    namn = list((natdef.get("extras") or {}).get("targetNames") or [])
    mal = prim.get("targets", [])
    if len(namn) != len(mal):
        raise ValueError("Ansiktsformernas namn och antal stämmer inte i filen.")
    if set(namn) & set(NYA_FORMER):
        raise ValueError("Filen har redan former med de nya namnen.")
    A = prim["attributes"]
    n = j["accessors"][A["POSITION"]]["count"]
    nat = Nat(g.las(A["POSITION"]), g.las(A["NORMAL"]), g.las(A["TEXCOORD_0"]), g.las(A["JOINTS_0"]), g.las(A["WEIGHTS_0"]),
              g.las(prim["indices"]).reshape(-1, 3),
              [g.las(m["POSITION"]) for m in mal],
              [g.las(m["NORMAL"]) if "NORMAL" in m else np.zeros((n, 3), np.float32) for m in mal])
    matt = {"horn_fore": nat.n, "trianglar_fore": int(len(nat.tri))}

    L, yta, bild, textur, vilovarden, R = ansiktspunkter(g, nat, arbete)
    bilder, saknas = minbilder.las(session, arbete, MP)
    egna = minbilder.matt(bilder, saknas, minbilder.las_forval())
    for nyckel, skal in (tvinga_forval or {}).items():
        egna[nyckel] = {**minbilder.las_forval()[nyckel], "kalla": f"förval: {skal}"}
    fh = float(np.linalg.norm(L[PANNA] - L[HAKA]))
    mm = fh / ANSIKTSHOJD_MM
    matt["ansiktshojd"] = fh
    matt["ogonavstand_yttre"] = float(np.linalg.norm(L[33] - L[263]))
    matt["mediapipe_pa_renderingen"] = {k: vilovarden[k] for k in ("jawOpen", "eyeBlinkLeft", "eyeBlinkRight")}

    matt["forfining"] = forfina_omraden(nat, yta, L, mm)
    s, xh, xv, m = lappspringa(L, yta, bild, mm)
    matt["lappspringa"] = m
    snitt = snitta_lapparna(nat, yta, s, xh, xv, mm)
    matt["snitt"] = snitt["matt"]
    sida = snitt["sida"]
    xs = nat.pos[snitt["ovre"], 0]
    xa, xb = float(xs.min()), float(xs.max())
    m, dold = ta_bort_dolt(nat, yta, snitt["hud"], snitt["zon"], s, xa, xb, mm)
    matt["snitt"].update(m)
    kvar = nat.packa_horn()
    sida = sida[kvar]
    ovre, undre = np.flatnonzero(sida > 0), np.flatnonzero(sida < 0)
    matt["snitt"]["bredd"] = xb - xa

    sx = np.linspace(xa, xb, 81)
    kant = lambda dy: gaussian_filter1d(yta.hojd(np.column_stack((sx, s(sx) + dy * mm))), 2.0, mode="nearest")
    zo_, zu_ = kant(0.8), kant(-0.8)
    zo, zu = (lambda x: np.interp(x, sx, zo_)), (lambda x: np.interp(x, sx, zu_))
    zs = lambda x: np.minimum(zo(x), zu(x))
    matt["snitt"]["overlappen_framfor_underlappen_mm"] = float(np.max(zo_ - zu_) / mm)

    e = float(np.linalg.norm(L[33, :2] - L[263, :2]))
    kake = Kake(L, s, xa, xb, zs, mm, fh, formglipa(egna) * e, egna["oppen_mun"]["mungipans_vikt"])
    former = {"jawOpen": kake.forflyttning(nat.pos, sida).astype(np.float32)}
    matt["kake"] = {"vinkel_grader": float(np.degrees(kake.vinkel)), "sankning": kake.sankning, "glipa_vid_1": kake.glipa, "framglidning": kake.framglid,
                    "axel_y": float(kake.led[0]), "axel_z": float(kake.led[1]),
                    "horn_som_ror_sig": int(np.any(former["jawOpen"] != 0, axis=1).sum()),
                    "glipa_per_jawOpen_i_bilden": float(egna["oppen_mun"]["glipa_per_jawOpen"]), "storsta_glipa": STORSTA_GLIPA}
    matt["blick"] = {}
    for ogonsida in ("Left", "Right"):
        f, m = blickformer(nat, yta, L, mm, ogonsida, {r: egna[f"blick_{r}"]["vag"] for r in ("Up", "Down", "In", "Out")})
        former.update(f)
        matt["blick"][ogonsida] = m
    laggare = Minfalt(nat.pos, sida, L, R, kake, mm)
    form = np.zeros((minbilder.PUNKTER, 3))
    if egna["vila"]["steg"]:
        vila = bilder[egna["vila"]["steg"]]
        form, matt["lappspringans_form_mot_bilden"] = laggare.lappform(vila.P[:minbilder.PUNKTER] / vila.e)
    for namn_, k, delad in (("personSmile", "leende_stangt", False), ("personTeeth", "leende_tander", True)):
        for s_, d in laggare.halvor(laggare.falt(egna[k]["falt"] + (form if egna[k]["kalla"].startswith("mätt") else 0), delad)).items():
            former[f"{namn_}{s_}"] = d

    grp = grupper(nat.pos)
    grp = np.where(sida < 0, grp + int(grp.max()) + 1, grp)
    grp = np.unique(grp, return_inverse=True)[1]
    n0 = ytnormaler(nat.pos, nat.tri, grp)
    matt["vanda_trianglar_rattade"] = {}
    for k in NYA_FORMER:
        fasta = ((sida != 0) & (np.abs(kake.u(nat.pos[:, 0])) < .5)) if k == "jawOpen" else None
        d, m = rata_ut(nat.pos, nat.tri, former[k], grp, fasta=fasta)
        if m["vanda_fore"]:
            matt["vanda_trianglar_rattade"][k] = m
            if m["kvar_av_formen"] < KVAR_MINST:
                raise ValueError(f"Formen {k} har bara {m['kvar_av_formen']:.0%} av sin förflyttning kvar efter rättningen av vända trianglar "
                                 f"(krav {KVAR_MINST:.0%}).")
        d[np.linalg.norm(d, axis=1) < 2e-6] = 0
        former[k] = d.astype(np.float32)
    mitt_o, mitt_u = (h[np.argmin(np.abs(nat.pos[h, 0] - kake.xm))] for h in (ovre, undre))
    matt["kake"]["glipa_i_formen"] = float(former["jawOpen"][mitt_o, 1] - former["jawOpen"][mitt_u, 1])
    if matt["kake"]["glipa_i_formen"] < KVAR_MINST * kake.glipa:
        raise ValueError(f"Formen jawOpen öppnar läpparna {matt['kake']['glipa_i_formen'] / mm:.0f} mm men ska öppna {kake.glipa / mm:.0f} mm "
                         f"(krav {KVAR_MINST:.0%}).")
    nya_pos = [former[k] for k in NYA_FORMER]
    nya_nrm = [normalandring(n0, ytnormaler(nat.pos + d, nat.tri, grp), nat.nrm) for d in nya_pos]

    synlig = yta.djup(nat.pos) < YTNARA_MM * mm
    kinder = np.flatnonzero(synlig & (np.linalg.norm(nat.pos[:, None, :2] - L[None, munhala.KINDER, :2], axis=2).min(1) < 6 * mm))
    farger, fargkalla = munhala.farger(bilder, nat, ovre, kinder, textur)
    foljer = {**dict(zip(namn, nat.mal_pos)), **{k: former[k] for k in NYA_FORMER if k.startswith("person")}}
    lapplyft = float((R @ egna["leende_tander"]["falt"][13])[1]) * e / mm
    fall = float(np.clip(-(R @ egna["leende_tander"]["falt"][HAKA])[1], 0, 0.5 * egna["leende_tander"]["glipa"])) * e
    kant = (-3.0 if egna["leende_tander"]["kalla"].startswith("förval")
            else float(np.clip(lapplyft - 11.0, -2.0, 1.5)))
    par = [("personSmile", 0.0), ("personTeeth", fall)]
    for form in ("mouthSmile", "mouthFrown"):
        if all(form + sida in foljer for sida in ("Left", "Right")):
            par.append((form, 0.0))
    mun = munhala.bygg(nat, kake, yta, s, zo, zu, sida, foljer, former["jawOpen"], mm, farger, kant,
                       halvor=par, halva=laggare.halva)
    matt["kake"]["sankning_i_tandleendet_mm"] = fall / mm
    matt["mun"] = mun["matt"]
    matt["mun"]["farger"] = fargkalla
    tabell = drivningstabell(nat, L, egna, namn, former, e, yta, mm)
    matt["per_form"] = per_form(egna, tabell, fargkalla)
    matt["viloansikte"] = egna["vila"]
    matt["drivning"] = tabell
    matt["bilderna_som_poser"] = poser(bilder, egna, tabell, nat, yta, namn, former, mun, (kake.xm, float(s(kake.xm))), mm)

    alla = namn + NYA_FORMER
    prim["attributes"] = {
        "POSITION": g.ny(nat.pos, "VEC3", minmax=True, mal=34962), "NORMAL": g.ny(nat.nrm, "VEC3", mal=34962),
        "TEXCOORD_0": g.ny(nat.uv, "VEC2", mal=34962), "JOINTS_0": g.ny(nat.leder, "VEC4", 5123, mal=34962),
        "WEIGHTS_0": g.ny(nat.vikter, "VEC4", mal=34962),
    }
    ljus = nasskugga(nat.pos, L, mm)
    matt["nasskugga"] = {"horn": int(np.count_nonzero(ljus < 1)), "minsta_ljus": float(ljus.min())}
    if matt["nasskugga"]["horn"]:
        farg = np.repeat(ljus[:, None], 3, axis=1)
        prim["attributes"]["COLOR_0"] = g.ny(farg, "VEC3", mal=34962)
    prim["indices"] = g.ny(nat.tri.astype(np.uint32), "SCALAR", 5125, mal=34963)
    prim["targets"] = [{"POSITION": g.ny_gles(p), "NORMAL": g.ny_gles(q)}
                       for p, q in zip(nat.mal_pos + nya_pos, nat.mal_nrm + nya_nrm)]
    bildnr = g.ny_bild(mun["png"], "Mun")
    j.setdefault("samplers", []).append({"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071})
    j["textures"].append({"sampler": len(j["samplers"]) - 1, "source": bildnr})
    j["materials"].append({"name": "Mun", "doubleSided": True,
                           "pbrMetallicRoughness": {"baseColorTexture": {"index": len(j["textures"]) - 1},
                                                    "metallicFactor": 0.0, "roughnessFactor": 0.5},
                           "extensions": {"KHR_materials_specular": {"specularFactor": 0.15}}})
    if "KHR_materials_specular" not in j.setdefault("extensionsUsed", []):
        j["extensionsUsed"].append("KHR_materials_specular")
    natdef["primitives"].append({
        "attributes": {
            "POSITION": g.ny(mun["pos"], "VEC3", minmax=True, mal=34962), "NORMAL": g.ny(mun["nrm"], "VEC3", mal=34962),
            "TEXCOORD_0": g.ny(mun["uv"], "VEC2", mal=34962), "JOINTS_0": g.ny(mun["leder"], "VEC4", 5123, mal=34962),
            "WEIGHTS_0": g.ny(mun["vikter"], "VEC4", mal=34962),
        },
        "indices": g.ny(mun["tri"].astype(np.uint32), "SCALAR", 5125, mal=34963),
        "material": len(j["materials"]) - 1,
        "targets": [{"POSITION": g.ny_gles(mun["mal_pos"][k]), "NORMAL": g.ny_gles(mun["mal_nrm"][k])} for k in alla],
    })
    natdef["weights"] = [0.0] * len(alla)
    natdef.setdefault("extras", {})["targetNames"] = alla
    natnoder = {i for i, nod in enumerate(j["nodes"]) if nod.get("mesh") == 0}
    utfyllda = {}
    for klipp in j.get("animations", []):
        for kanal in klipp["channels"]:
            if kanal["target"].get("path") != "weights" or kanal["target"].get("node") not in natnoder:
                continue
            prov = klipp["samplers"][kanal["sampler"]]
            if prov["output"] not in utfyllda:
                gammal = g.las(prov["output"]).reshape(-1, len(namn))
                if prov.get("interpolation") == "CUBICSPLINE":
                    raise ValueError("Klipp med CUBICSPLINE på ansiktsformerna stöds inte.")
                ny = np.zeros((len(gammal), len(alla)), dtype=np.float32)
                ny[:, :len(namn)] = gammal
                utfyllda[prov["output"]] = g.ny(ny.ravel(), "SCALAR")
            prov["output"] = utfyllda[prov["output"]]
    j["asset"].setdefault("extras", {})["munBlick"] = {"version": VERSION, "former": NYA_FORMER, "drivning": tabell}
    ut.parent.mkdir(parents=True, exist_ok=True)
    g.spara(ut)

    matt.update(horn_efter=nat.n, trianglar_efter=int(len(nat.tri)), former=alla,
                mun_horn=int(len(mun["pos"])), mun_trianglar=int(len(mun["tri"])))
    return matt


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="inn", required=True, type=Path)
    p.add_argument("--ut", required=True, type=Path)
    p.add_argument("--session", type=Path, help="skanningens sessionsmapp med personens minbilder; utan den används förvalen")
    p.add_argument("--arbete", type=Path, help="mapp för mellanfiler (förval: en tillfällig mapp som tas bort)")
    a = p.parse_args()
    if a.ut.resolve() == a.inn.resolve():
        raise SystemExit("--ut får inte vara samma fil som --in.")
    if not a.inn.is_file():
        raise SystemExit(f"{a.inn} finns inte.")
    if a.session and not a.session.is_dir():
        raise SystemExit(f"Sessionsmappen {a.session} finns inte.")
    matfil = a.ut.with_suffix(".mun-blick.json")
    prov = a.ut.with_name(a.ut.name + ".tmp")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            arbete = a.arbete or Path(tmp)
            arbete.mkdir(parents=True, exist_ok=True)
            matt = bygg(a.inn, prov, a.session.resolve() if a.session else None, arbete)
            kontroller = kontroll.kontrollera(a.inn, prov, NYA_FORMER)
            fallna = [k for k in kontroller if not k["ok"]]
            egna_miner = {"personSmile": "leende_stangt", "personTeeth": "leende_tander"}
            fel = [n for k in fallna for n in k.get("fel", [])]
            stam = lambda n: n[:-4] if n.endswith("Left") else n[:-5] if n.endswith("Right") else n
            byt = {egna_miner[stam(n)] for n in fel if stam(n) in egna_miner}
            if fallna and byt and all(k["kontroll"] == "de nya formerna går åt rätt håll" for k in fallna) and all(stam(n) in egna_miner for n in fel):
                skal = {m: f"den mätta formen gick åt fel håll i stegets kontroll ({', '.join(fel)}); personens bild används inte" for m in byt}
                print("Egen min föll i kontrollen av riktningen (" + ", ".join(fel) + "); bygger om med förvalet för " + ", ".join(sorted(byt)) + ".", flush=True)
                prov.unlink(missing_ok=True)
                matt = bygg(a.inn, prov, a.session.resolve() if a.session else None, arbete, tvinga_forval=skal)
                kontroller = kontroll.kontrollera(a.inn, prov, NYA_FORMER)
        fallna = [k for k in kontroller if not k["ok"]]
        if fallna:
            raise SystemExit("STOPP: stegets egna kontroller föll, ingen fil skrivs.\n" + "\n".join(
                f"  {k['kontroll']}: {json.dumps({n: v for n, v in k.items() if n not in ('kontroll', 'ok')}, ensure_ascii=False)}" for k in fallna))
        prov.replace(a.ut)
    except (ValueError, subprocess.CalledProcessError) as fel:
        raise SystemExit(f"STOPP: {fel}") from None
    finally:
        prov.unlink(missing_ok=True)
    kvitto = {
        "steg": "mun_blick", "version": VERSION,
        "in": {"fil": a.inn.name, "sha256": sha(a.inn)},
        "ut": {"fil": a.ut.name, "sha256": sha(a.ut), "byte": a.ut.stat().st_size},
        "session": a.session.resolve().name if a.session else None,
        "skript": {n: sha(minbilder.FORVAL if n == "forval.json" else HAR / n) for n in SKRIPT},
        "enhet": "scenenheter (se standard/riktningar.json); vinklar i grader",
        "kontroller": kontroller, "matt": matt,
    }
    with open(matfil, "w", encoding="utf-8", newline="\n") as f:
        json.dump(kvitto, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for n, m in matt["per_form"].items():
        print(f"  {n}: {m['tal']} ({m['kalla']})")
    print(f"  {len(kontroller)} av {len(kontroller)} egna kontroller godkända")
    print(f"KLAR {a.ut} sha256 {kvitto['ut']['sha256']}")
    print(f"     {matfil}")


if __name__ == "__main__":
    for strom in (sys.stdout, sys.stderr):
        strom.reconfigure(encoding="utf-8")
    main()
