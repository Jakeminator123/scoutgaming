# Gör ansiktspunkternas rörelse till en mjuk rörelse i huden, och rättar trianglar som vänds.
# Speglad ur games (motor/bygge/miner/minfalt.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import numpy as np
from scipy.interpolate import PchipInterpolator, RBFInterpolator
from scipy.sparse import coo_matrix

LAPP_OVRE = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 76, 184, 74, 73, 72, 11, 302, 303, 304, 408, 306,
             62, 183, 42, 41, 38, 12, 268, 271, 272, 407, 292, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]
LAPP_UNDRE = [146, 91, 181, 84, 17, 314, 405, 321, 375, 77, 90, 180, 85, 16, 315, 404, 320, 307,
              96, 89, 179, 86, 15, 316, 403, 319, 325, 95, 88, 178, 87, 14, 317, 402, 318, 324]
MUNGIPOR = [61, 76, 62, 78, 291, 306, 292, 308]
INRE_PAR = [(191, 95), (80, 88), (81, 178), (82, 87), (13, 14), (312, 317), (311, 402), (310, 318), (415, 324)]
UNDRE_LOCK = [33, 7, 163, 144, 145, 153, 154, 155, 133, 168, 362, 382, 381, 380, 374, 373, 390, 249, 263]
UTJAMNING = 2e-4
HALVA_MM = 14.0
DAMPADE_VARV = 120
KVAR_MINST = 0.9


def S(x, a=0.0, b=1.0):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Minfalt:
    def __init__(self, pos: np.ndarray, sida: np.ndarray, L: np.ndarray, R: np.ndarray, kake, mm: float):
        self.pos, self.sida, self.L, self.R, self.kake, self.mm = pos.astype(np.float64), sida, L[:468], R, kake, mm
        self.e = float(np.linalg.norm(L[33, :2] - L[263, :2]))
        self.ok = np.isfinite(self.L).all(1)
        self._zon()

    def _zon(self) -> None:
        L, mm, e, k = self.L, self.mm, self.e, self.kake
        x, y, z = self.pos.T
        lock = L[UNDRE_LOCK]
        ordn = np.argsort(lock[:, 0])
        xl, i = np.unique(lock[ordn, 0], return_index=True)
        taket = np.interp(x, xl, PchipInterpolator(xl, lock[ordn, 1][i])(xl))
        ymun = float(k.s(k.xm))
        vikt = S(taket - 1.5 * mm - y, 0, 8 * mm)
        vikt *= 1 - S(np.abs(x - k.xm), 0.62 * e, 0.88 * e)
        vikt *= 1 - S(k.yhaka - y, 2 * mm, 38 * mm)
        vikt *= S(z, k.led[1] + 5 * mm, k.led[1] + 45 * mm)
        inne = np.flatnonzero((vikt > 0) & (np.abs(y - ymun) < 1.2 * e))
        djup = RBFInterpolator(L[self.ok, :2] / e, L[self.ok, 2], kernel="thin_plate_spline", smoothing=1e-3)(self.pos[inne, :2] / e)
        fram = z[inne] - djup
        v = np.zeros(len(x))
        v[inne] = vikt[inne] * (1 - S(-fram, 14 * mm, 26 * mm)) * (1 - S(fram, 12 * mm, 22 * mm))
        self.index = np.flatnonzero(v > 1e-4)
        self.vikt = v[self.index]
        p = self.pos[self.index]
        au = np.abs(k.u(p[:, 0]))
        dv = p[:, 1] - k.s(np.clip(p[:, 0], k.xa, k.xb))
        bredd = np.maximum((au - 1) * k.a * 0.9, 1e-9)
        over = np.where(au <= 1, (dv >= 0).astype(float), S(dv, -bredd, bredd))
        si = self.sida[self.index]
        self.over = np.where(si > 0, 1.0, np.where(si < 0, 0.0, over))

    def lappform(self, N: np.ndarray) -> tuple[np.ndarray, dict]:
        A = self.L @ self.R / self.e
        rad = [(61, 61), (78, 78), *INRE_PAR, (308, 308), (291, 291)]
        a, b = np.array(rad).T
        def kurva(P):
            x, y = 0.5 * (P[a, 0] + P[b, 0]), 0.5 * (P[a, 1] + P[b, 1])
            return (x - x[0]) / (x[-1] - x[0]) * 2 - 1, y - 0.5 * (P[13, 1] + P[14, 1])
        u0, y0 = kurva(N)
        u1, y1 = kurva(A)
        D = np.zeros((468, 3))
        u = (A[:, 0] - A[61, 0]) / (A[291, 0] - A[61, 0]) * 2 - 1
        skillnad = np.clip(np.interp(u, u0, y0) - np.interp(u, u1, y1), -0.04, 0.04)
        springa = np.interp(u, u1, y1) + 0.5 * (A[13, 1] + A[14, 1])
        halv = 0.5 * (A[291, 0] - A[61, 0])
        avst = np.hypot(np.maximum(np.abs(u) - 1, 0) * halv, np.maximum(np.abs(A[:, 1] - springa) - 0.06, 0))
        D[:, 1] = skillnad * (1 - S(avst, 0, 0.2))
        return D, {"mungipa_hoger": float(D[61, 1]), "mungipa_vanster": float(D[291, 1])}

    def falt(self, D: np.ndarray, delad: bool) -> np.ndarray:
        D = np.array(D, dtype=np.float64)
        if not delad:
            for a, b in INRE_PAR:
                D[a] = D[b] = 0.5 * (D[a] + D[b])
        D = D @ self.R.T * self.e
        ned = S(self.L[18, 1] - self.L[:, 1], 0, self.L[18, 1] - self.L[152, 1])
        D[:, 1] = np.where(D[:, 1] > 0, D[:, 1] * (1 - 0.75 * ned), D[:, 1])
        L, k, e = self.L, self.kake, self.e
        utanfor = np.abs(L[:, 0] - k.xm) > 1.12 * k.a
        hojd = L[:, 1] - k.s(np.clip(L[:, 0], k.xa, k.xb))
        ar = lambda lista: np.isin(np.arange(len(L)), lista)
        nara = self.ok & (L[:, 1] > k.yhaka - 0.2 * e)
        fran = {True: nara & (utanfor | ar(MUNGIPOR) | ar(LAPP_OVRE) | (hojd > 0)) & ~(ar(LAPP_UNDRE) & ~ar(MUNGIPOR)),
                False: nara & (utanfor | ar(MUNGIPOR) | ar(LAPP_UNDRE) | (hojd < 0)) & ~(ar(LAPP_OVRE) & ~ar(MUNGIPOR))}
        if not delad:
            fran = {True: nara, False: nara}
        q = self.pos[self.index, :2] / e
        f = {}
        for over, urval in fran.items():
            if not delad and not over:
                f[over] = f[True]
                continue
            f[over] = RBFInterpolator(L[urval, :2] / e, D[urval], kernel="thin_plate_spline", smoothing=UTJAMNING)(q)
        d = self.over[:, None] * f[True] + (1 - self.over[:, None]) * f[False]
        d *= self.vikt[:, None]
        d[np.linalg.norm(d, axis=1) < 5e-5 * e] = 0
        ut = np.zeros((len(self.pos), 3))
        ut[self.index] = d
        return ut

    def halva(self, x: np.ndarray) -> np.ndarray:
        return S(x - self.kake.xm, -HALVA_MM * self.mm, HALVA_MM * self.mm)

    def halvor(self, d: np.ndarray) -> dict[str, np.ndarray]:
        h = self.halva(self.pos[:, 0])[:, None]
        return {"Left": d * h, "Right": d * (1 - h)}


def vanda(pos: np.ndarray, tri: np.ndarray, d: np.ndarray, grans: float = 1e-3) -> np.ndarray:
    rors = np.flatnonzero(np.any(d != 0, axis=1)[tri].any(1))
    t = tri[rors]
    n0 = np.cross(pos[t[:, 1]] - pos[t[:, 0]], pos[t[:, 2]] - pos[t[:, 0]])
    p = pos + d
    n1 = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    a0 = np.sum(n0 * n0, axis=1)
    return rors[(np.sum(n0 * n1, axis=1) < -grans * a0) & (a0 > 1e-22)]


def ratta_yta(p, t, g, fasta, varv=80):
    fri = np.linalg.norm(g, axis=1) >= 2e-6
    fri[fasta] = False
    t = t[fri[t].any(1)]
    if not len(t):
        return g
    ref = p[t]
    normal = np.cross(ref[:, 1]-ref[:, 0], ref[:, 2]-ref[:, 0])
    area = np.linalg.norm(normal, axis=1)
    normal /= np.maximum(area[:, None], 1e-11)
    nu = g.copy()
    bast = g
    poang = None
    for i in range(varv+1):
        q = ref + nu[t]
        riktad = np.sum(normal*np.cross(q[:, 1]-q[:, 0], q[:, 2]-q[:, 0]), axis=1)
        fel = (riktad < -.001*area) & (area > 1e-11)
        vikt = (area[fel].sum(), int(fel.sum()))
        if poang is None or (vikt < poang and vikt[1] <= poang[1]):
            bast, poang = nu.copy(), vikt
        if not vikt[1] or i == varv:
            break
        j = t[fel]
        kant = np.roll(q[fel], -1, axis=1) - np.roll(q[fel], -2, axis=1)
        grad = np.cross(kant, normal[fel,None,:]) * fri[j,None]
        steg = (.04*area[fel]-riktad[fel])/np.maximum((grad*grad).sum(axis=(1,2)),1e-18)
        delta = (grad*steg[:,None,None]).reshape(-1,3)
        ids, inv, antal = np.unique(j.ravel(), return_inverse=True, return_counts=True)
        flytt = np.zeros((len(ids),3))
        np.add.at(flytt, inv, delta)
        nu[ids] += .85*flytt/antal[:,None]
        diff = nu[ids]-g[ids]
        nu[ids] = g[ids]+diff/np.maximum(1, np.linalg.norm(diff,axis=1,keepdims=True)/.0015)
    return bast


def rata_ut(pos: np.ndarray, tri: np.ndarray, d: np.ndarray, grp: np.ndarray, varv: int = 400, *, fasta=None) -> tuple[np.ndarray, dict]:
    pos = pos.astype(np.float64)
    d = d.astype(np.float64).copy()
    kvar = vanda(pos, tri, d)
    fore = len(kvar)
    if not fore:
        return d, {"vanda_fore": 0, "vanda_efter": 0, "horn_andrade": 0}
    n = int(grp.max()) + 1
    forst = np.zeros(n, dtype=np.int64)
    forst[grp[::-1]] = np.arange(len(grp))[::-1]
    G0, P = d[forst], pos[forst]
    G = G0.copy()
    las = np.unique(grp[fasta]) if fasta is not None else np.empty(0, dtype=np.int64)
    nara = np.zeros(n, dtype=bool)
    nara[grp[np.any(d != 0, axis=1)]] = True
    tg = grp[tri]
    for _ in range(6):
        nara[tg[nara[tg].any(1)].ravel()] = True
    tn = tg[nara[tg].any(1)]
    kant = np.unique(np.sort(np.concatenate([tn[:, [0, 1]], tn[:, [1, 2]], tn[:, [2, 0]]]), axis=1), axis=0)
    kant = kant[kant[:, 0] != kant[:, 1]]
    A = coo_matrix((np.ones(2 * len(kant)), (np.r_[kant[:, 0], kant[:, 1]], np.r_[kant[:, 1], kant[:, 0]])), shape=(n, n)).tocsr()
    grad = np.maximum(np.asarray(A.sum(1)).ravel(), 1)

    def folj_kanten():
        for i in kvar:
            h = tg[i]
            p = P[h]
            langd = np.sum((p - np.roll(p, -1, axis=0)) ** 2, axis=1)
            k = int(np.argmax(langd))
            a, b, c = h[k], h[(k + 1) % 3], h[(k + 2) % 3]
            e0 = P[b] - P[a]
            if (e0 + G[b] - G[a]) @ e0 < 0.15 * langd[k]:
                m = 0.5 * (G[a] + G[b])
                G[a], G[b] = 0.5 * (G[a] + m), 0.5 * (G[b] + m)
            t = np.clip((P[c] - P[a]) @ e0 / langd[k], 0, 1)
            G[c] = G[a] + t * (G[b] - G[a])

    bast = (len(kvar), G0.copy(), 0)
    for v in range(1, varv + 1):
        folj_kanten()
        G[las] = G0[las]
        if v % 12 == 0:
            omr = np.zeros(n, dtype=bool)
            omr[tg[kvar].ravel()] = True
            for _ in range(min(10, v // 24)):
                omr |= A @ omr.astype(np.float64) > 0
            j = np.flatnonzero(omr)
            Aj = A[j]
            for _ in range(4):
                G[j] = 0.3 * G[j] + 0.7 * (Aj @ G) / grad[j, None]
                G[las] = G0[las]
        d = G[grp]
        kvar = vanda(pos, tri, d)
        if len(kvar) < bast[0] and kvar_av_formen(G0, G) >= KVAR_MINST:
            bast = (len(kvar), G.copy(), v)
        if not len(kvar):
            break
    dampad = 0
    while len(kvar) and dampad < DAMPADE_VARV:
        dampad += 1
        vikt = np.zeros(n)
        vikt[tg[kvar].ravel()] = 1
        for _ in range(1 + dampad // 20):
            vikt = np.maximum(vikt, 0.5 * (A @ vikt) / grad)
        G *= (1 - 0.05 * vikt)[:, None]
        folj_kanten()
        G[las] = G0[las]
        if kvar_av_formen(G0, G) < KVAR_MINST:
            break
        d = G[grp]
        kvar = vanda(pos, tri, d)
        if len(kvar) < bast[0]:
            bast = (len(kvar), G.copy(), v + dampad)
    if len(kvar) or kvar_av_formen(G0, G) < KVAR_MINST:
        G = bast[1]
        d = G[grp]
        kvar = vanda(pos, tri, d)
    if len(kvar) and fasta is not None:
        prov = ratta_yta(P, tg, G, las)
        if kvar_av_formen(G0, prov) >= KVAR_MINST:
            G = prov
            d = G[grp]
            kvar = vanda(pos, tri, d)
    andrad = np.linalg.norm(G - G0, axis=1)
    return d, {"vanda_fore": int(fore), "vanda_efter": int(len(kvar)), "varv": v, "horn_andrade": int((andrad > 1e-7).sum()),
               "storsta_andring_mm": round(float(andrad.max()) * 1000, 2), "kvar_av_formen": kvar_av_formen(G0, G),
               **({"dampade_varv": dampad} if dampad else {}), **({"basta_varv": bast[2]} if len(kvar) else {})}


def kvar_av_formen(fore: np.ndarray, efter: np.ndarray) -> float:
    return round(float(np.linalg.norm(efter, axis=1).sum() / max(float(np.linalg.norm(fore, axis=1).sum()), 1e-12)), 4)
