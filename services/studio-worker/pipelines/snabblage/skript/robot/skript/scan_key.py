"""Nyckelskanning per ruta med produktionens standardnyckel (0,23/0,15).
Mäter per ruta: andel ej bortnycklade pixlar under bordskanten (y > 1500 av 1920, där bara grönt ska finnas)
och i vänster/höger marginal (x < 200 eller x > 1000 ovanför bordet, y < 700).
python scan_key.py <ffmpeg> <video> [<video> ...]
"""
import subprocess
import sys

import numpy as np

W, H = 270, 480
import os  # noqa: E402
Y_LOW = int(os.environ.get("SCAN_Y", "1500"))   # gräns för "under bordet" i 1920-skala


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def frames(ffmpeg, path):
    p = subprocess.Popen([ffmpeg, "-v", "error", "-i", path, "-vf", f"scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         stdout=subprocess.PIPE)
    n = W * H * 3
    while True:
        buf = p.stdout.read(n)
        if len(buf) < n:
            break
        yield np.frombuffer(buf, np.uint8).reshape(H, W, 3).astype(np.float32) / 255
    p.wait()


ffmpeg = sys.argv[1]
for path in sys.argv[2:]:
    low, side = [], []
    for img in frames(ffmpeg, path):
        r, g, b = img[..., 0], img[..., 1], img[..., 2]
        dom = (g - np.maximum(r, b)) / np.maximum(g, 0.001)
        alpha = np.clip((1 - ss(0.23, 0.38, dom) * ss(0.012, 0.065, g) - 0.04) / 0.92, 0, 1)
        low.append(float(np.mean(alpha[int(H * Y_LOW / 1920):, :] > 0.1)))
        top = alpha[: int(H * 700 / 1920)]
        side.append(float(np.mean(np.concatenate([top[:, : int(W * 200 / 1080)].ravel(), top[:, int(W * 1000 / 1080):].ravel()]) > 0.1)))
    low, side = np.array(low), np.array(side)
    bad = np.where(low > 0.01)[0]
    name = path.replace("\\", "/").split("/")[-1]
    print(f"{name}: {len(low)} rutor; under y={Y_LOW} kvar max {low.max() * 100:.1f} % (rutor > 1 %: {len(bad)}"
          + (f", {bad.min()}–{bad.max()}" if len(bad) else "") + f"); marginal kvar max {side.max() * 100:.2f} %")
