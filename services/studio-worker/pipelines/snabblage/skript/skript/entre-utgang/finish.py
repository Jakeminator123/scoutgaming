# Steg 4: Runways råklipp -> färdig helscen (v46): 1920x1080, 24 fps, 120 rutor, H.264 yuv420p (bt709), utan ljud, -bf 0.
#   python finish.py --raw <output.mp4> --kind enter|exit --stills <mapp med vila.png, empty.png, meta.json>
#                    --out <mapp> --name <filnamn utan .mp4> [--anchor 8] [--no-lock] [--measure-only]
#
# Mätningen (samma mått som agent AG:s v46-kontroll): andel pixlar vars största kanalskillnad är > 24/255.
#   endVila    ändrutan mot VILA-kompositionen (entré: sista, utgång: första), i robotrutan och i hela bilden. Mål < 1 %.
#   emptyEnd   den tomma änden mot den tomma scenen (entré: första, utgång: sista), hela bilden. Mål ~0 (roboten utanför bild).
#   otherMax   största andelen ändrade pixlar utanför robotens korridor (x >= dealerplanets vänsterkant - 60,
#              y <= kontaktraden + 70, och med --corridor-x X även x >= X i hela höjden) i någon ruta, mot den tomma scenen. Mål < 0,5 %.
# Efterarbete (efter rå-mätningen, kan stängas av):
#   lås      utanför korridoren och där rutan inte skiljer sig från den tomma scenen (> 20, rensad, fylld, +8 px, mjuk kant 3 px)
#            ritas den tomma scenen exakt; bakgrund, bord och stol blir pixelidentiska med scenen.
#   ankare   de --anchor rutorna närmast VILA-änden tonas mot VILA-kompositionen och de närmast den tomma änden mot den tomma scenen,
#            så att ändrutorna ÄR vila.png respektive empty.png (dealern ska stå still där; kontrollera kontaktarket).
import argparse, json, os, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi

# Linux (studio-workern): ffmpeg ur FFMPEG eller PATH; sökvägarna med os.path.join.
FF = os.environ.get('FFMPEG') or 'ffmpeg'
ap = argparse.ArgumentParser()
ap.add_argument('--raw', required=True); ap.add_argument('--kind', choices=['enter', 'exit'], required=True)
ap.add_argument('--stills', required=True); ap.add_argument('--out', required=True); ap.add_argument('--name', required=True)
ap.add_argument('--anchor', type=int, default=8); ap.add_argument('--corridor-x', type=int, default=None); ap.add_argument('--no-lock', action='store_true'); ap.add_argument('--measure-only', action='store_true')
A = ap.parse_args()
W, H, N = 1920, 1080, 120

def decode(path):
    raw = subprocess.run([FF, '-v', 'error', '-i', path, '-vf', f'scale={W}:{H}:flags=lanczos', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)

meta = json.load(open(os.path.join(A.stills, 'meta.json'), encoding='utf8'))
vila = np.asarray(Image.open(os.path.join(A.stills, 'vila.png')).convert('RGB')).astype(np.int16)
empty = np.asarray(Image.open(os.path.join(A.stills, 'empty.png')).convert('RGB')).astype(np.int16)
bx0, by0, bx1, by1 = meta['robotBox']
corr = np.zeros((H, W), bool); corr[:int(meta['contactY'] + 70), max(0, bx0 - 60):] = True
# Bord med fot (T2): dealern syns också under bordsskivan när den går vid bordets högra sida; --corridor-x X tar med x >= X i hela höjden.
if A.corridor_x is not None: corr[:, A.corridor_x:] = True

def pct(a, b, mask=None):
    d = np.abs(a.astype(np.int16) - b).max(-1) > 24
    return round(float((d[mask] if mask is not None else d).mean() * 100), 3)

def measure(frames):
    end, empt = (frames[-1], frames[0]) if A.kind == 'enter' else (frames[0], frames[-1])
    box = np.zeros((H, W), bool); box[by0:by1, bx0:bx1] = True
    other = [pct(f, empty, ~corr) for f in frames[::2]]
    return {'endVila': {'robotBox': pct(end, vila, box), 'frame': pct(end, vila)}, 'emptyEnd': {'frame': pct(empt, empty), 'corridor': pct(empt, empty, corr)},
            'otherMax': max(other), 'otherMean': round(float(np.mean(other)), 3),
            'robotInBox': [pct(frames[i], empty, box) for i in range(0, N, 10)] + [pct(frames[-1], empty, box)]}

def contact_sheet(frames, path, title):
    """10 rutor jämnt fördelade (av de 120), 384x216 vardera, två rader, rutnumret i gult."""
    try: font = ImageFont.truetype('segoeuib.ttf', 18)
    except OSError: font = ImageFont.load_default()
    pick = [round(i * (N - 1) / 9) for i in range(10)]
    sheet = Image.new('RGB', (5 * 384, 2 * 216 + 36), (16, 16, 20)); d = ImageDraw.Draw(sheet)
    d.text((10, 8), f'{title} · rutor {pick}', font=font, fill=(240, 240, 240))
    for k, i in enumerate(pick):
        sheet.paste(Image.fromarray(frames[i]).resize((384, 216), Image.LANCZOS), ((k % 5) * 384, 36 + (k // 5) * 216))
        d.text(((k % 5) * 384 + 6, 36 + (k // 5) * 216 + 4), str(i), font=font, fill=(255, 255, 0))
    sheet.save(path, quality=88)

src = decode(A.raw)
idx = np.round(np.linspace(0, len(src) - 1, N)).astype(int)
frames = src[idx]
import hashlib
report = {'raw': A.raw, 'rawSha256': hashlib.sha256(open(A.raw, 'rb').read()).hexdigest(), 'kind': A.kind, 'rawFrames': int(len(src)), 'pickedFrames': idx.tolist()[:3] + ['…'] + idx.tolist()[-3:], 'rawMeasure': measure(frames)}
print('rå', json.dumps(report['rawMeasure']))
if A.measure_only:
    contact_sheet(frames, os.path.join(A.out, f'{A.name}_kontaktark-ra.jpg'), f'{A.name} · rått (omsamplat till 120 rutor) · {meta["scene"]}')
    json.dump(report, open(os.path.join(A.out, f'{A.name}.measure.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1); raise SystemExit

out = frames.astype(np.float32)
E = empty.astype(np.float32)
if not A.no_lock:
    for i in range(N):
        m = (np.abs(frames[i].astype(np.int16) - empty).max(-1) > 20) & corr
        m = ndi.binary_opening(m, iterations=1)
        lab, n = ndi.label(m)
        if n:
            sizes = ndi.sum(m, lab, range(1, n + 1)); m = np.isin(lab, 1 + np.nonzero(sizes >= 150)[0])
        m = ndi.binary_fill_holes(ndi.binary_dilation(m, iterations=8)) & corr
        a = ndi.gaussian_filter(m.astype(np.float32), 3)[..., None]
        out[i] = E + (out[i] - E) * a
K = max(0, min(A.anchor, N))
V = vila.astype(np.float32)
for k in range(K):
    t = (k + 1) / K; w = t * t * (3 - 2 * t)
    i = N - K + k if A.kind == 'enter' else K - 1 - k          # VILA-änden: ändrutan blir vila.png
    j = K - 1 - k if A.kind == 'enter' else N - K + k          # tomma änden: ändrutan blir empty.png
    out[i] = out[i] * (1 - w) + V * w
    out[j] = out[j] * (1 - w) + E * w
final = np.clip(out + .5, 0, 255).astype(np.uint8)
mp4 = os.path.join(A.out, f'{A.name}.mp4')
enc = [FF, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', '24', '-i', '-',
       '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-bf', '0',
       '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-an', '-movflags', '+faststart', mp4]
subprocess.run(enc, input=final.tobytes(), check=True)
done = decode(mp4)
report.update(final=mp4, finalFrames=int(len(done)), lock=not A.no_lock, anchorFrames=K, finalMeasure=measure(done))
print('färdig', json.dumps(report['finalMeasure']))
for i in (0, 60, 119): Image.fromarray(done[i]).save(os.path.join(A.out, f'{A.name}_ruta{i:03d}.png'), optimize=True)
contact_sheet(done, os.path.join(A.out, f'{A.name}_kontaktark.jpg'), f'{A.name}.mp4 · 1920×1080 opak helscen · {meta["scene"]}')
json.dump(report, open(os.path.join(A.out, f'{A.name}.measure.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
