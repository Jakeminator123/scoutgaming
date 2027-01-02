# Ritar ytan rakt framifrån med djup.
# Speglad ur games (motor/bygge/miner/raster.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import numpy as np


class Vy:

    def __init__(self, mitt_x: float, mitt_y: float, bredd: float, sida: int = 1024):
        self.x0 = mitt_x - bredd / 2
        self.y1 = mitt_y + bredd / 2
        self.bredd = bredd
        self.sida = sida
        self.skala = sida / bredd

    def till_bild(self, pos: np.ndarray) -> np.ndarray:
        return np.column_stack(((pos[:, 0] - self.x0) * self.skala - 0.5, (self.y1 - pos[:, 1]) * self.skala - 0.5))

    def till_modell(self, px: np.ndarray) -> np.ndarray:
        return np.column_stack((self.x0 + (px[:, 0] + 0.5) / self.skala, self.y1 - (px[:, 1] + 0.5) / self.skala))


def rasterisera(pos: np.ndarray, tri: np.ndarray, vy: Vy, bara_framvanda: bool = False):
    S = vy.sida
    xy = vy.till_bild(pos)
    t = xy[tri]
    lo = np.floor(t.min(1)).astype(int)
    hi = np.ceil(t.max(1)).astype(int)
    val = (hi[:, 0] >= 0) & (lo[:, 0] < S) & (hi[:, 1] >= 0) & (lo[:, 1] < S)
    d1, d2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
    val &= np.abs(det) > 1e-12
    if bara_framvanda:
        val &= det < 0
    idbuf = np.full((S, S), -1, dtype=np.int64)
    zbuf = np.full((S, S), -np.inf)
    bary = np.zeros((S, S, 3), dtype=np.float32)
    z = pos[:, 2]
    for i in np.flatnonzero(val):
        x0, y0 = max(lo[i, 0], 0), max(lo[i, 1], 0)
        x1, y1 = min(hi[i, 0], S - 1), min(hi[i, 1], S - 1)
        if x1 < x0 or y1 < y0:
            continue
        a = t[i, 0]
        xv = np.arange(x0, x1 + 1)[None, :] - a[0]
        yv = np.arange(y0, y1 + 1)[:, None] - a[1]
        b1 = (xv * d2[i, 1] - yv * d2[i, 0]) / det[i]
        b2 = (d1[i, 0] * yv - d1[i, 1] * xv) / det[i]
        b0 = 1 - b1 - b2
        ids = tri[i]
        djup = b0 * z[ids[0]] + b1 * z[ids[1]] + b2 * z[ids[2]]
        ruta = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        ok = (b0 >= -1e-6) & (b1 >= -1e-6) & (b2 >= -1e-6) & (djup > zbuf[ruta])
        if not ok.any():
            continue
        zbuf[ruta][ok] = djup[ok]
        idbuf[ruta][ok] = i
        bary[ruta][ok] = np.stack(np.broadcast_arrays(b0, b1, b2), -1)[ok]
    return idbuf, bary, zbuf


def farglagg(idbuf, bary, tri, uv, textur: np.ndarray, bakgrund=(40, 48, 52)) -> np.ndarray:
    H, W = textur.shape[:2]
    traff = idbuf >= 0
    t = tri[idbuf[traff]]
    w = bary[traff]
    u = (uv[t] * w[:, :, None]).sum(1)
    px = np.clip((u[:, 0] % 1.0) * W, 0, W - 1).astype(int)
    py = np.clip((u[:, 1] % 1.0) * H, 0, H - 1).astype(int)
    ut = np.empty(idbuf.shape + (3,), dtype=np.uint8)
    ut[:] = bakgrund
    ut[traff] = textur[py, px, :3]
    return ut
