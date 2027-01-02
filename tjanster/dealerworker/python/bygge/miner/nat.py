# Nätets hörn och trianglar, och hur en kant delas utan hål.
# Speglad ur games (motor/bygge/miner/nat.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import numpy as np


class Nat:
    def __init__(self, pos, nrm, uv, leder, vikter, tri, mal_pos, mal_nrm):
        self.pos = np.asarray(pos, dtype=np.float32)
        self.nrm = np.asarray(nrm, dtype=np.float32)
        self.uv = np.asarray(uv, dtype=np.float32)
        self.leder = np.asarray(leder, dtype=np.uint16)
        self.vikter = np.asarray(vikter, dtype=np.float32)
        self.tri = np.asarray(tri, dtype=np.int64)
        self.mal_pos = [np.asarray(m, dtype=np.float32) for m in mal_pos]
        self.mal_nrm = [np.asarray(m, dtype=np.float32) for m in mal_nrm]

    @property
    def n(self) -> int:
        return len(self.pos)

    def _nya_horn(self, a: np.ndarray, b: np.ndarray, t: np.ndarray) -> None:
        t1 = t.astype(np.float32)[:, None]
        blanda = lambda x: x[a] + t1 * (x[b] - x[a])
        nrm = blanda(self.nrm)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
        L = np.concatenate([self.leder[a], self.leder[b]], axis=1).astype(np.int64)
        V = np.concatenate([(1 - t1) * self.vikter[a], t1 * self.vikter[b]], axis=1)
        for i in range(4, 8):
            for k in range(4):
                samma = (L[:, i] == L[:, k]) & (V[:, i] > 0)
                V[samma, k] += V[samma, i]
                V[samma, i] = 0
        ordning = np.argsort(-V, axis=1, kind="stable")[:, :4]
        rad = np.arange(len(a))[:, None]
        V4 = V[rad, ordning]
        L4 = np.where(V4 > 0, L[rad, ordning], 0)
        V4 /= np.maximum(V4.sum(1, keepdims=True), 1e-12)
        self.pos = np.concatenate([self.pos, blanda(self.pos)])
        self.nrm = np.concatenate([self.nrm, nrm])
        self.uv = np.concatenate([self.uv, blanda(self.uv)])
        self.leder = np.concatenate([self.leder, L4.astype(np.uint16)])
        self.vikter = np.concatenate([self.vikter, V4.astype(np.float32)])
        self.mal_pos = [np.concatenate([m, blanda(m)]) for m in self.mal_pos]
        self.mal_nrm = [np.concatenate([m, blanda(m)]) for m in self.mal_nrm]

    def kopiera_horn(self, index: np.ndarray) -> np.ndarray:
        start = self.n
        for namn in ("pos", "nrm", "uv", "leder", "vikter"):
            x = getattr(self, namn)
            setattr(self, namn, np.concatenate([x, x[index]]))
        self.mal_pos = [np.concatenate([m, m[index]]) for m in self.mal_pos]
        self.mal_nrm = [np.concatenate([m, m[index]]) for m in self.mal_nrm]
        return np.arange(start, start + len(index))

    def dela(self, a: np.ndarray, b: np.ndarray, t: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        N = self.n
        nytt = np.arange(N, N + len(a))
        self._nya_horn(a, b, t)
        nyckel = np.minimum(a, b) * N + np.maximum(a, b)
        ordn = np.argsort(nyckel, kind="stable")
        sorterad = nyckel[ordn]
        tri = self.tri

        def mitt(u, v):
            k = np.minimum(u, v) * N + np.maximum(u, v)
            i = np.clip(np.searchsorted(sorterad, k), 0, len(sorterad) - 1)
            return np.where(sorterad[i] == k, N + ordn[i], -1)

        m = [mitt(tri[:, 0], tri[:, 1]), mitt(tri[:, 1], tri[:, 2]), mitt(tri[:, 2], tri[:, 0])]
        antal = sum((x >= 0).astype(int) for x in m)
        ut, fa = [tri[antal == 0]], [np.flatnonzero(antal == 0)]
        s = np.flatnonzero(antal == 3)
        if len(s):
            v0, v1, v2 = tri[s].T
            a0, a1, a2 = m[0][s], m[1][s], m[2][s]
            ut += [np.c_[v0, a0, a2], np.c_[a0, v1, a1], np.c_[a2, a1, v2], np.c_[a0, a1, a2]]
            fa += [s] * 4
        for r in range(3):
            s = np.flatnonzero((antal == 1) & (m[r] >= 0))
            if len(s):
                v0, v1, v2 = tri[s][:, [r, (r + 1) % 3, (r + 2) % 3]].T
                mm = m[r][s]
                ut += [np.c_[v0, mm, v2], np.c_[mm, v1, v2]]
                fa += [s] * 2
            s = np.flatnonzero((antal == 2) & (m[(r + 2) % 3] < 0))
            if len(s):
                v0, v1, v2 = tri[s][:, [r, (r + 1) % 3, (r + 2) % 3]].T
                ma, mb = m[r][s], m[(r + 1) % 3][s]
                ut += [np.c_[ma, v1, mb], np.c_[v0, ma, mb], np.c_[v0, mb, v2]]
                fa += [s] * 3
        self.tri = np.concatenate(ut)
        return nytt, np.concatenate(fa)

    def kanter(self, trianglar: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        t = self.tri[trianglar]
        e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
        e = np.unique(np.sort(e, axis=1), axis=0)
        a, b = e[:, 0], e[:, 1]
        pa, pb = self.pos[a], self.pos[b]
        skilj = pa != pb
        forst = np.argmax(skilj, axis=1)
        rad = np.arange(len(a))
        byt = skilj.any(1) & (pa[rad, forst] > pb[rad, forst])
        return np.where(byt, b, a), np.where(byt, a, b)

    def forfina(self, trianglar: np.ndarray) -> np.ndarray:
        a, b = self.kanter(trianglar)
        _, fa = self.dela(a, b, np.full(len(a), 0.5))
        return fa

    def ta_bort_trianglar(self, mask: np.ndarray) -> None:
        self.tri = self.tri[~mask]

    def packa_horn(self) -> np.ndarray:
        anv = np.zeros(self.n, dtype=bool)
        anv[self.tri] = True
        kvar = np.flatnonzero(anv)
        ny = np.full(self.n, -1, dtype=np.int64)
        ny[kvar] = np.arange(len(kvar))
        self.tri = ny[self.tri]
        for namn in ("pos", "nrm", "uv", "leder", "vikter"):
            setattr(self, namn, getattr(self, namn)[kvar])
        self.mal_pos = [m[kvar] for m in self.mal_pos]
        self.mal_nrm = [m[kvar] for m in self.mal_nrm]
        return kvar


def grupper(pos: np.ndarray) -> np.ndarray:
    return np.unique(pos, axis=0, return_inverse=True)[1].ravel()


def ytnormaler(pos: np.ndarray, tri: np.ndarray, grp: np.ndarray) -> np.ndarray:
    f = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]]).astype(np.float64)
    n = int(grp.max()) + 1
    g = grp[tri]
    ut = np.zeros((n, 3))
    for k in range(3):
        for h in range(3):
            ut[:, k] += np.bincount(g[:, h], weights=f[:, k], minlength=n)
    ut /= np.maximum(np.linalg.norm(ut, axis=1, keepdims=True), 1e-20)
    return ut[grp]


def normalandring(fore: np.ndarray, efter: np.ndarray, kalla: np.ndarray) -> np.ndarray:
    v = np.cross(fore, efter)
    c = np.sum(fore * efter, axis=1)
    k = np.cross(v, kalla)
    ny = kalla + k + np.cross(v, k) / np.maximum(1 + c[:, None], 1e-7)
    ny /= np.maximum(np.linalg.norm(ny, axis=1, keepdims=True), 1e-14)
    d = ny - kalla
    d[np.linalg.norm(d, axis=1) < 3e-5] = 0
    return d.astype(np.float32)
