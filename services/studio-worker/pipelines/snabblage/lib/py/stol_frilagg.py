# Frilägger en stol ur Runways råbild på grönt. Samma formel som material/38-nordisk-stol/skript/chairs_final.py key() och
# orient(): dealernyckeln (tröskel 0,23, mjukhet 0,15), despill G <= max(R, B) + 2, lösa fläckar < 400 px bort, och
# spegling så att ryggen står till höger som i S1. (chairs_final.py kör allt vid import med fasta sökvägar och kan därför
# inte importeras; formeln är kopierad rad för rad.) Portabel: bara argument, inga Windows-sökvägar.
#   python -I stol_frilagg.py <ra-pa-gront.png> <ut-alfa.png>      -> skriver JSON på stdout
import hashlib, json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


def key(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    k = ss(0.23, 0.38, (g - np.maximum(r, b)) / np.maximum(g, .001)) * ss(.012, .065, g)
    a = np.clip((1 - k - .04) / .92, 0, 1)
    lab, n = ndi.label(a > 0.5); sizes = ndi.sum(np.ones_like(a), lab, range(1, n + 1))
    keep = np.isin(lab, 1 + np.nonzero(sizes >= 400)[0]); keep = ndi.binary_dilation(keep, iterations=3)
    a = a * keep
    c = im.copy(); c[..., 1] = np.minimum(c[..., 1], np.maximum(c[..., 0], c[..., 2]) + 2 / 255)
    return np.dstack([c, a])


def orient(a):
    ys, xs = np.nonzero(a > 0.5); top = ys.min(); h = ys.max() - top
    return float(xs[ys < top + 0.2 * h].mean() - xs.mean())


src, out = sys.argv[1], sys.argv[2]
rgba = key(src)
flipped = orient(rgba[..., 3]) < 0
if flipped: rgba = rgba[:, ::-1]
im = Image.fromarray((np.clip(rgba, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
im.save(out, optimize=True)
a = np.asarray(im)[..., 3]; ys, xs = np.nonzero(a > 128); g = np.asarray(im).astype(int)
green = int(((a > 128) & (g[..., 1] > g[..., 0] + 30) & (g[..., 1] > g[..., 2] + 30)).sum())
print(json.dumps({'out': out, 'sha256': hashlib.sha256(open(out, 'rb').read()).hexdigest(), 'size': list(im.size), 'speglad': bool(flipped), 'gronaOpakaPx': green,
                  'alphaBox': [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]}))
