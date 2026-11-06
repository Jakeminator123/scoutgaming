"""Golvfix (förslag, rör inga originalfiler): under bordskanten (y >= Y0) ersätts varje pixel som produktionens
standardnyckel (0,23/0,15) INTE nycklar bort med samma pixel ur PAOW-källblocket (samma ruta). Där ska bara grönt
bord/golv finnas; korten landar som lägst runt y 1170 och händerna når aldrig dit.
python patch_floor.py <ffmpeg> <vera_block.mp4> <paow_block.mp4> <ut.mp4> [Y0=1450]
"""
import subprocess
import sys

import numpy as np

ffmpeg, gen, src, out = sys.argv[1:5]
Y0 = int(sys.argv[5]) if len(sys.argv) > 5 else 1450
W, H = 1080, 1920
N = W * H * 3


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def reader(path):
    return subprocess.Popen([ffmpeg, "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)


a, b = reader(gen), reader(src)
w = subprocess.Popen([ffmpeg, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "24", "-i", "-",
                      "-an", "-c:v", "libx264", "-crf", "12", "-preset", "medium", "-pix_fmt", "yuv420p", "-r", "24",
                      "-movflags", "+faststart", out], stdin=subprocess.PIPE)
n = changed = 0
while True:
    fa, fb = a.stdout.read(N), b.stdout.read(N)
    if len(fa) < N:
        break
    img = np.frombuffer(fa, np.uint8).reshape(H, W, 3).copy()
    ref = np.frombuffer(fb, np.uint8).reshape(H, W, 3) if len(fb) == N else None
    low = img[Y0:].astype(np.float32) / 255
    r, g, bl = low[..., 0], low[..., 1], low[..., 2]
    dom = (g - np.maximum(r, bl)) / np.maximum(g, 0.001)
    alpha = np.clip((1 - ss(0.23, 0.38, dom) * ss(0.012, 0.065, g) - 0.04) / 0.92, 0, 1)
    mask = alpha > 0.05
    if ref is not None:
        img[Y0:][mask] = ref[Y0:][mask]
    else:
        img[Y0:][mask] = (40, 200, 60)
    changed += int(mask.sum())
    w.stdin.write(img.tobytes())
    n += 1
w.stdin.close()
w.wait()
a.wait()
b.wait()
print(f"{out}: {n} rutor, {changed / max(n, 1):.0f} pixlar/ruta ersatta under y={Y0}")
