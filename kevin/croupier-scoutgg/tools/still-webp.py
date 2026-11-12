# The rooms' stills and the keyed dealers' rest plates as WebP beside their PNG (Emil 12 Nov, "it must flow on a worse
# line too"): the page fetched 2.8 MB of PNG for them before the table showed; as WebP at quality 95 they are 0.3 MB.
# The PNGs stay: they are the source, and the studio and the tools read them.
#   python tools/still-webp.py            (from kevin/croupier-scoutgg; needs Pillow with WebP)
# Pillow, not ffmpeg: ffmpeg's RGB->YUV for libwebp darkened every channel by about one level (measured); Pillow's does
# not (mean signed difference below 0.3 of a level, a 64 px block's mean within about one level).
import glob, io, os, sys
import numpy as np
from PIL import Image

QUALITY = 95
files = sorted(glob.glob('public/media/dealers/rooms-v2/*.png') + glob.glob('public/media/dealers/*/v2/vila.png'))
if not files: sys.exit('run from kevin/croupier-scoutgg')
for png in files:
    im = Image.open(png).convert('RGB'); out = png[:-4] + '.webp'
    b = io.BytesIO(); im.save(b, 'WEBP', quality=QUALITY, method=6)
    a = np.asarray(im).astype(np.int16); d = np.asarray(Image.open(io.BytesIO(b.getvalue())).convert('RGB')).astype(np.int16) - a
    shift = float(np.abs(d.reshape(-1, 3).mean(0)).max()); h, w = a.shape[0] // 64 * 64, a.shape[1] // 64 * 64
    block = float(np.abs(d[:h, :w].reshape(h // 64, 64, w // 64, 64, 3).mean((1, 3))).max())
    if shift > .4 or block > 1.5: sys.exit(f'{png}: the WebP differs too much (shift {shift:.2f}, block {block:.2f})')
    open(out, 'wb').write(b.getvalue())
    print(f'{out}: {os.path.getsize(png) // 1000} kB -> {len(b.getvalue()) // 1000} kB (shift {shift:.2f}, block {block:.2f})')
