# Steg 2: den tomma scenen (empty.png) = studions rendering utan dealer + det ur VILA-kompositionen som hör till bordet
# och ska stå kvar när dealern har gått (t.ex. kortskon), inom en ruta i dealerplanets pixlar.
#   python prep.py <mapp> [--keep x0,y0,x1,y1]     (dealerplan-px, 1080x1920; utan --keep: bara renderingen)
# Bara pixlar som skiljer mot renderingen (> 12) inom rutan kopieras, med 1 px mjuk kant.
import json, os, sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi

D = sys.argv[1]
keep = None
if '--keep' in sys.argv: keep = [float(v) for v in sys.argv[sys.argv.index('--keep') + 1].split(',')]
meta = json.load(open(os.path.join(D, 'meta.json'), encoding='utf8'))
vila = np.asarray(Image.open(os.path.join(D, 'vila.png')).convert('RGB')).astype(np.float32)
empty = np.asarray(Image.open(os.path.join(D, 'empty-render.png')).convert('RGB')).astype(np.float32)
out = empty.copy()
if keep:
    p = meta['placement']
    x0, y0, x1, y1 = [int(round(v)) for v in (p['x'] + keep[0] * p['s'], p['y'] + keep[1] * p['s'], p['x'] + keep[2] * p['s'], p['y'] + keep[3] * p['s'])]
    m = np.zeros(vila.shape[:2], bool); m[y0:y1, x0:x1] = True
    m &= np.abs(vila - empty).max(-1) > 12
    a = ndi.gaussian_filter(ndi.binary_dilation(m, iterations=1).astype(np.float32), 0.7)[..., None]
    out = empty * (1 - a) + vila * a
    meta['keepBoxScene'] = [x0, y0, x1, y1]; meta['keepPixels'] = int(m.sum())
Image.fromarray(np.clip(out + .5, 0, 255).astype(np.uint8)).save(os.path.join(D, 'empty.png'))
d = np.abs(vila - out).max(-1) > 24
bx0, by0, bx1, by1 = meta['robotBox']
meta['vilaVsEmpty'] = {'robotBoxPctOver24': round(float(d[by0:by1, bx0:bx1].mean() * 100), 3), 'framePctOver24': round(float(d.mean() * 100), 3)}
json.dump(meta, open(os.path.join(D, 'meta.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
print(json.dumps({k: meta.get(k) for k in ('keepBoxScene', 'keepPixels', 'vilaVsEmpty', 'robotBox', 'contactY')}))
