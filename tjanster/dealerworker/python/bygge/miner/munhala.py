# Munhåla, tänder och tunga, bakom läpparna.
# Speglad ur games (motor/bygge/miner/munhala.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import io

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

from nat import normalandring, ytnormaler
from raster import Vy, rasterisera

TONER = {"tand": (196, 186, 170), "kavitet": (60, 24, 24), "tunga": (158, 82, 86)}
LJUSHET_MOT_HUD = {"tand": 1.5, "kavitet": 0.08, "tunga": 0.35}
LJUSHET_GRANSER = {"tand": (0.8, 2.0), "kavitet": (0.05, 0.12), "tunga": (0.15, 0.6)}
LJUSAST = 0.62
KINDER = [50, 280, 205, 425]
INRE = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]

OVRE_TANDER = [(8.6, 10.5, 0.0, 2.6), (6.6, 9.0, 0.9, 2.6), (7.6, 10.0, 0.3, 4.5), (7.0, 8.0, 0.9, 7.0), (6.6, 7.5, 1.1, 7.5), (10.0, 7.0, 1.4, 9.5)]
UNDRE_TANDER = [(5.3, 8.5, 0.0, 2.4), (5.9, 9.0, 0.0, 2.6), (6.8, 10.0, 0.3, 4.5), (7.0, 8.0, -0.3, 6.5), (7.0, 7.5, -0.5, 7.0), (10.5, 7.0, -0.8, 9.0)]
RINGAR = [
    (0.6, 1.0, 1.0, 0.00, 1.00, 1.00, 0.0, 0.00),
    (1.8, 6.5, 7.0, 0.15, 1.00, 1.00, 0.0, 0.12),
    (3.0, 13.0, 15.0, 0.35, 1.02, 0.70, 0.3, 0.30),
    (14.0, 13.5, 17.0, 0.60, 1.06, 0.00, 0.8, 0.60),
    (32.0, 13.0, 16.0, 0.80, 1.05, 0.00, 1.0, 0.85),
    (46.0, 8.0, 9.0, 0.90, 0.90, 0.00, 1.0, 1.00),
]


def ljushet(px: np.ndarray) -> np.ndarray:
    return ((np.asarray(px, dtype=np.float64) / 255) ** 2.2) @ [0.2126, 0.7152, 0.0722]


def farger(bilder: dict, nat, ovre: np.ndarray, kinder: np.ndarray, textur: np.ndarray):
    H, W = textur.shape[:2]

    def ur_texturen(horn):
        uv = nat.uv[horn]
        return textur[np.clip((uv[:, 1] % 1 * H).astype(int), 0, H - 1), np.clip((uv[:, 0] % 1 * W).astype(int), 0, W - 1), :3]

    hud = float(np.median(ljushet(ur_texturen(kinder))))
    andel = dict(LJUSHET_MOT_HUD)
    kalla = {k: "förval" for k in TONER}

    def insida(steg):
        if steg not in bilder:
            return None
        r, bild = bilder[steg].svar, np.asarray(Image.open(bilder[steg].fil).convert("RGB"))
        A = np.array(r["punkter"])[:, :2] * [r["bredd"], r["hojd"]]
        mask = Image.new("L", (r["bredd"], r["hojd"]), 0)
        ImageDraw.Draw(mask).polygon([tuple(p) for p in A[INRE]], fill=255)
        m = np.asarray(mask) > 0
        if m.sum() < 150:
            return None
        ys, xs = np.nonzero(m)
        d = max(2, int(0.03 * np.linalg.norm(A[33] - A[263])))
        kind = [bild[int(y) - d:int(y) + d + 1, int(x) - d:int(x) + d + 1].reshape(-1, 3) for x, y in A[KINDER]]
        return bild[ys, xs].astype(np.float64), ys, float(np.median(ljushet(np.concatenate(kind))))

    def satt(namn, px, kind, steg, vad):
        lo, hi = LJUSHET_GRANSER[namn]
        andel[namn] = float(np.clip(np.median(ljushet(px)) / max(kind, 1e-4), lo, hi))
        kalla[namn] = f"mätt: {bilder[steg].fil.name}, {vad} mot kindernas hud: {andel[namn]:.2f}".replace(".", ",").replace(",jpg", ".jpg")

    t = insida("mimik_leende_tander")
    if t is not None:
        px, _, kind = t
        lj = ljushet(px)
        satt("tand", px[lj >= np.percentile(lj, 60)], kind, "mimik_leende_tander", "de ljusaste 40 % innanför läpparna")
    o = insida("mimik_oppen_mun")
    if o is not None:
        px, ys, kind = o
        lj = ljushet(px)
        satt("kavitet", px[lj <= np.median(lj)], kind, "mimik_oppen_mun", "den mörkaste halvan innanför läpparna")
        mellan = (ys >= np.percentile(ys, 45)) & (lj >= np.percentile(lj, 35)) & (lj <= np.percentile(lj, 85)) & (px[:, 0] > 1.25 * px[:, 1])
        if mellan.sum() > 50:
            satt("tunga", px[mellan], kind, "mimik_oppen_mun", "röda bildpunkter i munnens nedre del")
    ut = {}
    for namn, ton in TONER.items():
        ton = np.array(ton, dtype=np.float64)
        ut[namn] = np.clip(ton * (min(andel[namn] * hud, LJUSAST) / ljushet(ton)) ** (1 / 2.2), 0, 255)
    ut["lapp"] = np.median(ur_texturen(ovre), axis=0).astype(np.float64)
    return ut, kalla


def atlas(f: dict) -> bytes:
    B, Hh = 256, 128
    bild = np.zeros((Hh, B, 3), dtype=np.float64)
    u = (np.arange(B) + 0.5) / B
    lapp, kav, tunga, tand = f["lapp"], f["kavitet"], f["tunga"], f["tand"]
    kott = 0.5 * tunga + 0.5 * lapp
    stopp = [(0.0, 0.85 * lapp), (0.12, 0.75 * lapp), (0.30, 0.75 * kott), (0.60, 1.3 * kav), (0.85, kav), (1.0, 0.6 * kav)]
    xs = [s[0] for s in stopp]
    for k in range(3):
        bild[0:32, :, k] = np.interp(u, xs, [s[1][k] for s in stopp])[None, :]
        bild[32:64, :, k] = np.interp(u, [0, 1], [0.55 * tunga[k], 1.05 * tunga[k]])[None, :]
    v = (np.arange(64) + 0.5) / 64
    tandkott = 0.9 * kott
    rader = [(0.0, tandkott), (0.22, tandkott), (0.27, 0.7 * tandkott), (0.31, 0.86 * tand * [1.0, 0.97, 0.9]), (0.6, tand),
             (0.86, tand * [0.99, 1.0, 1.02]), (0.93, 0.8 * tand), (1.0, 0.55 * tand)]
    vs = [r[0] for r in rader]
    kol = np.stack([np.interp(v, vs, [r[1][k] for r in rader]) for k in range(3)], axis=1)
    skugga = 1 - 0.22 * np.abs(2 * u - 1) ** 10
    bild[64:128] = kol[:, None, :] * skugga[None, :, None]
    ut = io.BytesIO()
    Image.fromarray(np.clip(np.rint(bild), 0, 255).astype(np.uint8)).save(ut, format="PNG", compress_level=9)
    return ut.getvalue()


class _Delar:

    def __init__(self):
        self.pos, self.uv, self.tri, self.kak, self.folj, self.sida = [], [], [], [], [], []
        self.n = 0

    def lagg(self, pos, uv, tri, kak, folj=0.0, sida=0):
        pos = np.asarray(pos, dtype=np.float64)
        k = len(pos)
        self.pos.append(pos)
        self.uv.append(np.asarray(uv, dtype=np.float64))
        self.tri.append(np.asarray(tri, dtype=np.int64) + self.n)
        for lista, varde in ((self.kak, kak), (self.folj, folj), (self.sida, sida)):
            lista.append(np.broadcast_to(np.asarray(varde, dtype=np.float64), (k,)).copy())
        self.n += k


def _rutnat(rader: int, kolumner: int, slut: bool = False) -> np.ndarray:
    r, k = np.meshgrid(np.arange(rader - 1), np.arange(kolumner if slut else kolumner - 1), indexing="ij")
    a = (r * kolumner + k).ravel()
    b = (r * kolumner + (k + 1) % kolumner).ravel()
    c = ((r + 1) * kolumner + k).ravel()
    d = ((r + 1) * kolumner + (k + 1) % kolumner).ravel()
    return np.concatenate([np.c_[a, b, d], np.c_[a, d, c]])


def _vand_mot(pos: np.ndarray, tri: np.ndarray, riktning) -> np.ndarray:
    n = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    mitt = pos[tri].mean(1)
    if np.sum(n * riktning(mitt)) < 0:
        tri = tri[:, [0, 2, 1]]
    return tri


def _tandrad(D: _Delar, tander, undre: bool, xm, ys0, zf, X, Dp, mm, kak, kantlage):
    tau = np.linspace(0, 1, 400)
    bx, bz = X * tau, zf - Dp * tau ** 2.22
    langd = np.concatenate([[0], np.cumsum(np.hypot(np.diff(bx), np.diff(bz)))])
    start = 0.0
    tecken_y = -1.0 if undre else 1.0
    kant0 = ys0 + kantlage * mm
    antal = 0
    for i, (bredd, krona, lage, tjock) in enumerate(tander):
        l0, l1 = start, start + bredd * mm
        start = l1
        if l1 > langd[-1]:
            if langd[-1] - l0 < 0.5 * bredd * mm:
                break
            l1 = langd[-1]
        for hall in (1.0, -1.0):
            l = np.linspace(l0, l1, 5)
            x = np.interp(l, langd, bx)
            z = np.interp(l, langd, bz)
            dx, dz = np.gradient(x, l), np.gradient(z, l)
            ut_x, ut_z = -dz, dx
            norm = np.hypot(ut_x, ut_z)
            ut_x, ut_z = ut_x / norm, ut_z / norm
            x, ut_x = xm + hall * x, hall * ut_x
            bula = np.array([-0.2, 0.7, 1.0, 0.7, -0.2]) * 0.5 * mm
            spets = np.array([1.0, 0.4, 0.0, 0.4, 1.0]) if i == 2 else np.array([0.45, 0.05, 0.0, 0.05, 0.45]) * (1.0 if i < 2 else 0.6)
            kant = kant0 + lage * mm
            h, th = krona * mm, tjock * mm
            tvar = [(h + 4.5 * mm, -1.2 * mm, 0.0, 0.03), (h + 0.3 * mm, -0.2 * mm, 0.0, 0.27), (0.55 * h, 0.35 * mm, 1.0, 0.50),
                    (0.12 * h, 0.25 * mm, 1.0, 0.80), (0.0, -0.3 * th, 0.0, 0.90), (0.5 * h, -th, 0.0, 0.97)]
            pos, uv = [], []
            for hojd, ut, medbula, v in tvar:
                extra = spets * mm if hojd == 0.0 else 0.0
                y = kant + tecken_y * (hojd + extra)
                off = ut + medbula * bula
                pos.append(np.column_stack((x + off * ut_x, np.full(5, y) if np.isscalar(y) else y, z + off * ut_z)))
                uv.append(np.column_stack((0.02 + 0.96 * np.linspace(0, 1, 5), np.full(5, (64 + v * 64) / 128))))
            pos, uv = np.concatenate(pos), np.concatenate(uv)
            tri = _rutnat(len(tvar), 5)
            mittpunkt = pos.mean(0)
            tri = _vand_mot(pos, tri, lambda m: m - mittpunkt)
            D.lagg(pos, uv, tri, kak)
            antal += 1
    return antal


class Hudframsida:

    def __init__(self, nat, yta, d: np.ndarray, xm: float, ym: float, mm: float):
        self.vy = Vy(xm, ym, 120 * mm, 400)
        pos = nat.pos.astype(np.float64) + d
        c = pos[nat.tri].mean(1)
        tri = nat.tri[(np.abs(c[:, 0] - xm) < 62 * mm) & (np.abs(c[:, 1] - ym) < 62 * mm)]
        self.z = rasterisera(pos, tri, self.vy)[2]
        r, k = np.mgrid[0:self.vy.sida, 0:self.vy.sida]
        xy = self.vy.till_modell(np.column_stack((k.ravel(), r.ravel())))
        self.z[~(self.z > yta.hojd(xy).reshape(self.z.shape) - 20 * mm)] = np.inf

    def __call__(self, xy: np.ndarray) -> np.ndarray:
        px = np.rint(self.vy.till_bild(np.column_stack((xy, np.zeros(len(xy)))))).astype(int)
        inne = ((px >= 0) & (px < self.vy.sida)).all(1)
        z = np.full(len(xy), np.inf)
        z[inne] = self.z[px[inne, 1], px[inne, 0]]
        return z


PROV = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [1, 1, 0], [1, 0, 1], [0, 1, 1], [2, 1, 0], [0, 2, 1], [1, 0, 2],
                 [1, 2, 0], [0, 1, 2], [2, 0, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=np.float64)
PROV /= PROV.sum(1, keepdims=True)


def framfor(pos: np.ndarray, tri: np.ndarray, hojd, marginal: float) -> np.ndarray:
    p = np.einsum("pk,tkc->tpc", PROV, pos[tri])
    over = p[:, :, 2] - (hojd(p[:, :, :2].reshape(-1, 2)).reshape(len(tri), -1) - marginal)
    return np.maximum(over.max(1), 0.0)


def skjut_bakom(pos: np.ndarray, tri: np.ndarray, hojd, marginal: float, klart: float) -> np.ndarray:
    pos = pos.copy()
    z0 = pos[:, 2].copy()
    for _ in range(8):
        over = framfor(pos, tri, hojd, marginal)
        if over.max(initial=0) < klart:
            break
        bak = np.zeros(len(pos))
        np.maximum.at(bak, tri.ravel(), np.repeat(over, 3))
        pos[:, 2] -= bak
    return z0 - pos[:, 2]


def bygg(nat, kake, yta, s, zo, zu, hudsida, former, kakdelta, mm, f, ovre_kant=-2.0, halvor=(), halva=None) -> dict:
    xm, a = kake.xm, kake.a
    ys0 = float(s(xm))
    D = _Delar()
    zs = lambda xv: np.minimum(zo(xv), zu(xv))
    bakom = lambda xv, yv, zv, marginal: np.minimum(zv, yta.hojd(np.column_stack((xv, yv))) - marginal * mm)

    n = 41
    u = np.linspace(-1, 1, n)
    x = xm + a * u
    ys = s(x)
    form = np.sqrt(np.clip(1 - u ** 4, 0, 1))
    pos, uv, kak, folj, sida = [], [], [], [], []
    for nr, (djup, upp, ned, rak, xskala, foljer, golv, farg) in enumerate(RINGAR):
        k = form + (1 - form) * rak
        xr = xm + (x - xm) * xskala
        yo, yu = ys + upp * mm * k, ys - ned * mm * k
        zro = bakom(xr, yo, (zo(x) if nr < 3 else zs(x)) - djup * mm, 1.0 + 0.4 * nr)
        zru = bakom(xr, yu, (zu(x) if nr < 3 else zs(x)) - djup * mm, 1.0 + 0.4 * nr)
        if nr == 0:
            for steg in (2.0, 3.0):
                zro = bakom(xr, yo + (steg - upp) * mm * k, zro, 1.0)
                zru = bakom(xr, yu - (steg - ned) * mm * k, zru, 1.0)
        pos += [np.column_stack((xr, yo, zro)), np.column_stack((xr, yu, zru))[::-1]]
        uv += [np.column_stack((np.full(2 * n, 0.02 + 0.96 * farg), np.full(2 * n, 16 / 128)))]
        kak += [np.full(n, golv), np.full(n, golv)]
        folj += [np.full(2 * n, foljer)]
        sida += [np.ones(n), -np.ones(n)]
    pos = np.concatenate(pos)
    varv = 2 * n
    tri = _rutnat(len(RINGAR), varv, slut=True)
    sista = (len(RINGAR) - 1) * varv + np.arange(varv)
    lock = np.array([[xm, ys0 - 2 * mm, float(zs(xm)) - 56 * mm]])
    pos = np.concatenate([pos, lock])
    tri = np.concatenate([tri, np.c_[sista, np.roll(sista, -1), np.full(varv, len(pos) - 1)]])
    bak = skjut_bakom(pos, tri[(tri < 4 * varv).all(1)], yta.hojd, 1.0 * mm, 0.02 * mm)
    pos[:, 2] -= bak
    skjutet = float(bak.max())
    axel = np.array([xm, ys0, 0.0])
    tri = _vand_mot(pos, tri, lambda m: (axel - m) * [1, 1, 0])
    skjutet_mm = skjutet / mm
    D.lagg(pos, np.concatenate(uv + [np.array([[0.98, 16 / 128]])]), tri,
           np.concatenate(kak + [np.array([0.5])]), np.concatenate(folj + [np.zeros(1)]), np.concatenate(sida + [np.zeros(1)]))
    del_av = [np.zeros(len(pos), dtype=int)]

    zf = float(zs(xm)) - 3.0 * mm
    T = _Delar()
    antal_ovre = _tandrad(T, OVRE_TANDER, False, xm, ys0, zf, 27.0 * mm, 33.0 * mm, mm, 0.0, ovre_kant)
    antal_undre = _tandrad(T, UNDRE_TANDER, True, xm, ys0, zf - 2.4 * mm, 24.5 * mm, 31.0 * mm, mm, 1.0, ovre_kant + 3.5)
    tp = np.concatenate(T.pos)
    skjut = max(0.0, float(np.max(tp[:, 2] - (yta.hojd(tp[:, :2]) - 1.0 * mm))))
    zf -= skjut
    for p_, uv_, tri_, kak_ in zip(T.pos, T.uv, T.tri, T.kak):
        D.lagg(p_ - [0, 0, skjut], uv_, tri_ - (tri_.min() // 30) * 30, kak_)
        del_av.append(np.where(kak_ > 0, 2, 1))

    c = np.array([xm, ys0 - 9.5 * mm, zf - 25 * mm])
    r = np.array([18.0, 6.5, 24.0]) * mm
    lat, lon = 12, 20
    th = np.linspace(0, np.pi, lat + 1)[1:-1]
    ph = np.linspace(0, 2 * np.pi, lon, endpoint=False)
    T, P = np.meshgrid(th, ph, indexing="ij")
    enhet = np.column_stack((np.sin(T).ravel() * np.cos(P).ravel(), np.cos(T).ravel(), np.sin(T).ravel() * np.sin(P).ravel()))
    tp = np.concatenate([c + r * enhet, [c + r * [0, 1, 0]], [c - r * [0, 1, 0]]])
    tt = _rutnat(lat - 1, lon, slut=True)
    topp, botten = len(tp) - 2, len(tp) - 1
    forsta, sistarad = np.arange(lon), (lat - 2) * lon + np.arange(lon)
    tt = np.concatenate([tt, np.c_[np.full(lon, topp), np.roll(forsta, -1), forsta], np.c_[np.full(lon, botten), sistarad, np.roll(sistarad, -1)]])
    tt = _vand_mot(tp, tt, lambda m: m - c)
    fram = np.clip((tp[:, 2] - (c[2] - r[2])) / (2 * r[2]), 0, 1)
    D.lagg(tp, np.column_stack((0.05 + 0.9 * fram, np.full(len(tp), 48 / 128))), tt, 1.0)
    del_av = np.concatenate(del_av + [np.full(len(tp), 3)])

    pos = np.concatenate(D.pos)
    uv = np.concatenate(D.uv)
    tri = np.concatenate(D.tri)
    kak, folj, sida = np.concatenate(D.kak), np.concatenate(D.folj), np.concatenate(D.sida)

    hp = nat.pos.astype(np.float64)
    nara = np.flatnonzero((np.abs(hp[:, 0] - xm) < a + 20 * mm) & (np.abs(hp[:, 1] - ys0) < 45 * mm)
                          & (yta.djup(nat.pos) < 5 * mm))
    _, narmast = cKDTree(hp[nara]).query(pos)
    leder, vikter = nat.leder[nara[narmast]], nat.vikter[nara[narmast]]
    over = np.where(hudsida[nara] != 0, hudsida[nara] > 0, hp[nara, 1] >= s(np.clip(hp[nara, 0], kake.xa, kake.xb)))
    granne = np.zeros(len(pos), dtype=np.int64)
    for tecken, urval in ((1, nara[over]), (-1, nara[~over])):
        val = sida == tecken
        granne[val] = urval[cKDTree(hp[urval]).query(pos[val])[1]]
    foljer = np.where(sida != 0, folj, 0.0)[:, None]

    grp = np.arange(len(pos))
    n0 = ytnormaler(pos, tri, grp)
    nrm = n0.astype(np.float32)
    mal_pos, mal_nrm = {}, {}
    for formnamn, huddelta in former.items():
        d = foljer * huddelta[granne]
        d[np.linalg.norm(d, axis=1) < 2e-6] = 0
        mal_pos[formnamn] = d.astype(np.float32)
    for par, kakfall in halvor:
        hud = Hudframsida(nat, yta, former[f"{par}Left"].astype(np.float64) + former[f"{par}Right"], xm, ys0, mm)
        hel = mal_pos[f"{par}Left"].astype(np.float64) + mal_pos[f"{par}Right"]
        extra = np.zeros_like(hel)
        extra[:, 1] -= kakfall * np.where(del_av == 0, np.where(sida < 0, kak * (1 - foljer[:, 0]), 0.0), kak)
        for nr in range(4):
            val = del_av == nr
            t = tri[val[tri].all(1)]
            if nr == 0:
                extra[:, 2] -= skjut_bakom(pos + hel + extra, t, hud, 0.8 * mm, 0.05 * mm)
                continue
            over = framfor(pos + hel + extra, t, hud, 0.8 * mm)
            x = (pos + hel + extra)[t].mean(1)[:, 0]
            gx = np.linspace(xm - 45 * mm, xm + 45 * mm, 61)
            bak = np.array([over[np.abs(x - g_) < 4 * mm].max(initial=0.0) for g_ in gx])
            bak = np.maximum(gaussian_filter1d(bak, 2.0, mode="nearest"), bak)
            extra[val, 2] -= np.interp(pos[val, 0], gx, bak)
        h = halva(pos[:, 0])[:, None]
        mal_pos[f"{par}Left"] = (mal_pos[f"{par}Left"] + extra * h).astype(np.float32)
        mal_pos[f"{par}Right"] = (mal_pos[f"{par}Right"] + extra * (1 - h)).astype(np.float32)
    falt = kake.vikt(pos, np.zeros(len(pos), dtype=np.int8))
    vikt = np.where(sida > 0, falt * (1 - kak), np.where(sida < 0, falt + (1 - falt) * kak, kak))
    mal_pos["jawOpen"] = (foljer * kakdelta[granne] + (1 - foljer) * vikt[:, None] * kake.flytt(pos)).astype(np.float32)
    for formnamn, d in mal_pos.items():
        if np.any(d != 0):
            mal_nrm[formnamn] = normalandring(n0, ytnormaler(pos + d, tri, grp), nrm)
        else:
            mal_nrm[formnamn] = np.zeros((len(pos), 3), dtype=np.float32)

    class _Noll(dict):
        def __missing__(self, nyckel):
            return np.zeros((len(pos), 3), dtype=np.float32)

    return {
        "pos": pos.astype(np.float32), "nrm": nrm, "uv": uv.astype(np.float32), "tri": tri,
        "leder": leder, "vikter": vikter, "mal_pos": _Noll(mal_pos), "mal_nrm": _Noll(mal_nrm), "png": atlas(f),
        "matt": {"tander_ovre": antal_ovre, "tander_undre": antal_undre, "tandfront_bakom_springan_mm": 3.0 + skjut / mm,
                 "munhalans_djup_mm": 56.0, "framtandernas_kant_mot_springan_mm": ovre_kant, "mynningen_skjuten_bakat_mm": skjutet_mm, "farg_rgb": {k: [int(round(x)) for x in v] for k, v in f.items()}},
    }
