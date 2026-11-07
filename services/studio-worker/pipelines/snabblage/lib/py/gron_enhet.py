# Grön enhet: dealerklippets förarbete före spelets nyckel (gron-enhet, 6 nov 2026). Gratis: ffmpeg och pixelräkning.
#   python -I gron_enhet.py <ffmpeg> <in.mp4> <ut.mp4> --storlek 1080x1920 --fps 24 --rutor N [--crf 16] [--utan-skydd]
#   -> JSON på stdout. ut.mp4 skrivs bara när klippet blev förarbetat (status "forarbetad"); annars "oforandrad" med orsak.
# Per ruta (variant A i provets rapport, och skyddet P):
#   löst grönt = g − max(r,b) > 0,04 och g > 0,06 (skärm, bord, ljus reling, mörka gröna skuggor, gröna kanter)
#   bakgrund   = komponenter (8-granne) av löst grönt med minst 3000 px och medianens dominans (g − max)/g > 0,4,
#                eller med dominans > 0,5 oavsett storlek (luckor mellan arm och kropp)
#   fri        = pixlar som spelets nyckel redan tar bort helt (dominans ≥ 0,38 och G ≥ 0,32)
#   A          = bakgrund inom 6 px från fri får klippets nyckelgröna (medianen av ruta 0:s skärmpixlar med dominans > 0,6).
#                Gränsen är inte provets: där färgades hela bakgrundskomponenten, och på hela klipp åt det ärmens grönskuggade
#                undersida (clownens flip, 1 380 px mer än 8 px in) och ett mörkgrönt kort som vänds (Veras flip, 3 364 px).
#                Kontaktskuggan ligger 1–6 px från skärmen och försvinner ändå.
#   P (skydd)  = allt som inte är bakgrund och ligger mer än 3 px från den får högst 0,02 grönt överskott
#                (g ≤ max(r,b) + 0,02): tänder och andra grönaktiga detaljer passerar då inte skuggningens kantgräns 0,1
#   undantag   = relingens mätkolumner (inramning.mjs relingAv och clip-fit-measure measureFrame: x 1,9 % in, 12 % bred, på
#                båda sidor, rad 31–52 % av höjden, med 4 px marginal) lämnas orörda, så att relingens rad mäts som förut.
# Spärrar (per ruta; slår en till lämnas hela klippet oförändrat). Dealern = spelnyckelns täckning (alfa > 0,5) i
# komponenter som når torsons ruta (x 41–59 %, y 24–36,5 %); kantzonen = dess yttersta 8 px.
#   A: ingen pixel innanför kantzonen får bli omfärgad. Med gränsen på 6 px håller det av sig självt (en pixel inom 6 px
#      från fri ligger högst 6 px innanför konturen); spärren vaktar regeln om den ändras (--nara större än 8 i provet).
#      Ett mörkgrönt plagg som hänger ihop med skärmen kan alltså bara förlora sina yttersta 6 px, som kontaktskuggan.
#   P: högst 20 000 px per ruta får ändras mer än 0,05 av skyddet (clownens tänder: cirka 3 000–4 000). Ett grönt plagg,
#      som skyddet skulle göra grått, fäller klippet. Skyddet kan också stängas av per dealer (--utan-skydd).
import json, os, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from scipy import ndimage as ndi

VERSION = 1
LOS_GX, LOS_G, X_MIN, DOM_STOR, DOM_ALLTID, SKARM_DOM = .04, .06, 3000, .4, .5, .6
FRI_DOM, FRI_G, NARA = .38, .32, 6   # spelets nyckel tar bort pixeln helt (dominans ≥ 0,38 och G ≥ 0,32); A når 6 px därifrån
KANT = 8                    # A-spärrens kantzon (px innanför dealerns kontur där omfärgning är tillåten)
SKYDD_AVSTAND, SKYDD_GRANS = 3, .02
SKYDD_STOR, SKYDD_MAX = .05, 20000   # P-spärren: pixlar per ruta där skyddet sänker G mer än 0,05
RESERV_NYCKEL = np.array([.11, .77, .24], np.float32)


def tradar():
    """SNABBLAGE_TRADAR (workerns stegmiljö, kinds/snabblage.mjs threadEnv): containerns kvot i trådar, annars None."""
    t = os.environ.get('SNABBLAGE_TRADAR', '')
    return int(t) if t.isdigit() and 0 < int(t) < 1000 else None


def med_tradar(args):
    """ffmpeg-argument (utan programmet) med trådarna begränsade till tradar(): -threads före varje indata och före utdatat,
    och filtrens trådar (som util.mjs ffmpegTradar). Utan gräns, utan indata eller med -threads redan: oförändrade."""
    n = tradar()
    if not n or '-i' not in args or '-threads' in args:
        return list(args)
    out = []
    for i, a in enumerate(args):
        if a == '-i' or (i == len(args) - 1 and args[i - 1] != '-i'):
            out += ['-threads', str(n)]
        out.append(a)
    return ['-filter_threads', str(n), '-filter_complex_threads', str(n)] + out


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def spelAlfa(img):
    """Spelets nyckel (clip-fit-measure keyAlpha, tröskel 0,23, mjukhet 0,15) per pixel."""
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    dom = (g - np.maximum(r, b)) / np.maximum(g, .001)
    return np.clip((1 - ss(.23, .38, dom) * ss(.18, .32, g) - .04) / .92, 0, 1)


def skyddade(w, h, marg=4):
    """Relingens mätkolumner (rader och kolumner) som förarbetet inte rör: [(y0, y1, x0, x1), …]."""
    sx, sw = round(w * .019), round(w * .12)
    y0, y1 = round(h * .31) - 2 - marg, round(h * .52) + 2 + marg
    return [(max(0, y0), min(h, y1), max(0, sx - marg), min(w, sx + sw + marg)),
            (max(0, y0), min(h, y1), max(0, w - sx - sw - marg), min(w, w - sx + marg))]


def bakgrund(img):
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    gx = g - np.maximum(r, b)
    dom = gx / np.maximum(g, .001)
    los = (gx > LOS_GX) & (g > LOS_G)
    lab, n = ndi.label(los, structure=np.ones((3, 3), bool))
    if n == 0:
        return np.zeros(los.shape, bool), dom
    idx = np.arange(1, n + 1)
    size = ndi.sum(los, lab, idx)
    med = ndi.median(dom, lab, idx)
    keep = np.zeros(n + 1, bool)
    keep[1:] = ((size >= X_MIN) & (med > DOM_STOR)) | (med > DOM_ALLTID)
    return keep[lab], dom


def nyckelgront(img):
    bg, dom = bakgrund(img)
    skarm = img[(dom > SKARM_DOM) & bg]
    return np.median(skarm, 0).astype(np.float32) if len(skarm) > 1000 else RESERV_NYCKEL


def dealern(img):
    """Dealerns täckning: spelnyckelns opaka pixlar i komponenter som når torsons ruta (x 41–59 %, y 24–36 %)."""
    h, w = img.shape[:2]
    fg = spelAlfa(img) > .5
    lab, n = ndi.label(fg, structure=np.ones((3, 3), bool))
    torso = lab[round(h * .24):round(h * .365), round(w * .41):round(w * .59)]
    ids = np.unique(torso[torso > 0])
    return np.isin(lab, ids) if len(ids) else np.zeros(fg.shape, bool)


def bearbeta(img, key, skydd=True, nara=NARA):
    """En ruta (float32 0–1, h×w×3) → (ny ruta, mått). Mått: omfärgade, inreA (omfärgade innanför kantzonen), kantA
    (omfärgade i dealerns kantzon), dealerPx, skyddPx."""
    h, w = img.shape[:2]
    bg, dom = bakgrund(img)
    # A rör bara bakgrund inom NARA px från det som spelets nyckel redan tar bort helt (fri): skärmen, bordet och de
    # tunna mörka skuggorna intill dem. Längre in lämnas en grönskuggad yta orörd (clownens ärmundersida, ett mörkgrönt
    # kort som vänds), som spelet i dag visar.
    fri = (dom > FRI_DOM) & (img[..., 1] > FRI_G)
    a = bg & ndi.binary_dilation(fri, structure=np.ones((3, 3), bool), iterations=nara)
    ut = img.copy()
    ut[a] = key
    dl = dealern(img)
    inre = ndi.binary_erosion(dl, structure=np.ones((3, 3), bool), iterations=KANT, border_value=1)
    skyddPx = skyddStorPx = 0
    if skydd:
        r, g, b = ut[..., 0], ut[..., 1], ut[..., 2]
        tak = np.maximum(r, b) + SKYDD_GRANS
        val = ~ndi.binary_dilation(bg, structure=np.ones((3, 3), bool), iterations=SKYDD_AVSTAND) & (g > tak)
        for y0, y1, x0, x1 in skyddade(w, h):
            val[y0:y1, x0:x1] = False
        skyddPx = int(val.sum())
        skyddStorPx = int((val & (g - tak > SKYDD_STOR)).sum())
        ut[..., 1] = np.where(val, tak, g)
    for y0, y1, x0, x1 in skyddade(w, h):
        a[y0:y1, x0:x1] = False
        ut[y0:y1, x0:x1] = img[y0:y1, x0:x1]
    return ut, {'omfargade': int(a.sum()), 'inreA': int((a & inre).sum()), 'kantA': int((a & dl & ~inre).sum()), 'dealerPx': int(dl.sum()), 'skyddPx': skyddPx, 'skyddStorPx': skyddStorPx}


def sparr(m, i):
    """Spärrarnas bedömning av en rutas mått: en text när en slår till, annars None."""
    if m['inreA'] > 0:
        return f'spärren A: ruta {i} färgar om {m["inreA"]} px innanför dealerns kantzon ({KANT} px från konturen)'
    if m['skyddStorPx'] > SKYDD_MAX:
        return f'spärren P: skyddet ändrar {m["skyddStorPx"]} px mer än {SKYDD_STOR} i ruta {i} (högst {SKYDD_MAX}; ett grönt plagg?)'
    return None


def u8(arr):
    return (np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8)


def _ruta(args):
    buf, w, h, key, skydd, nara = args
    img = np.frombuffer(buf, np.uint8).reshape(h, w, 3).astype(np.float32) / 255
    ut, matt = bearbeta(img, key, skydd, nara)
    return u8(ut).tobytes(), matt


def arbetare(cpu_max='/sys/fs/cgroup/cpu.max'):
    """Bildprocesser: workerns trådgräns (SNABBLAGE_TRADAR), annars containerns CPU-kvot (cgroup v2 cpu.max) före värdens
    kärnor, högst 4 (minnet på Renders Standard)."""
    if tradar():
        return max(1, min(4, tradar()))
    try:
        karnor = len(os.sched_getaffinity(0))
    except AttributeError:
        karnor = os.cpu_count() or 1
    try:
        with open(cpu_max, encoding='ascii') as f:
            kvot, period = f.read().split()[:2]
        if kvot != 'max':
            karnor = min(karnor, int(kvot) // int(period) or 1)
    except (OSError, ValueError):
        pass
    return max(1, min(4, karnor))


def klipp(ffmpeg, src, dst, w, h, fps, rutor, crf=16, skydd=True, nara=NARA):
    t0 = time.perf_counter()
    n = w * h * 3
    dec = subprocess.Popen([ffmpeg, *med_tradar(['-hide_banner', '-loglevel', 'error', '-i', src, '-vf', f'scale={w}:{h}:flags=lanczos,setsar=1',
                            '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])], stdout=subprocess.PIPE)
    tmp = dst + '.tmp.mp4'
    enc = subprocess.Popen([ffmpeg, *med_tradar(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}',
                            '-framerate', str(fps), '-i', '-', '-frames:v', str(rutor), '-c:v', 'libx264', '-crf', str(crf), '-preset', 'medium',
                            '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', tmp])], stdin=subprocess.PIPE)
    matt, fel, key = [], None, None
    pool = ProcessPoolExecutor(arbetare())
    try:
        vantar, las = [], True
        while las or vantar:
            while las and len(vantar) < 2 * pool._max_workers:
                buf = dec.stdout.read(n)
                if len(buf) < n:
                    las = False
                    break
                if key is None:
                    key = nyckelgront(np.frombuffer(buf, np.uint8).reshape(h, w, 3).astype(np.float32) / 255)
                vantar.append(pool.submit(_ruta, (buf, w, h, key, skydd, nara)))
            if not vantar:
                break
            data, m = vantar.pop(0).result()
            i = len(matt)
            matt.append(m)
            fel = sparr(m, i)
            if fel:
                break
            enc.stdin.write(data)
    finally:
        pool.shutdown(wait=True, cancel_futures=True)
        dec.stdout.close()
        dec.kill() if fel else dec.wait()
        dec.wait()
        try:
            enc.stdin.close()
        except OSError:
            pass
        enc.wait()
    ms = round((time.perf_counter() - t0) * 1000)
    bas = {'version': VERSION, 'skydd': skydd, **({} if nara == NARA else {'nara': nara}), 'rutor': len(matt), 'ms': ms, 'msPerRuta': round(ms / max(1, len(matt))),
           'nyckel': None if key is None else [round(float(v) * 255) for v in key],
           'omfargadeMax': max((m['omfargade'] for m in matt), default=0),
           'kantAndelMaxPct': round(max((m['kantA'] / max(m['dealerPx'], 1) for m in matt), default=0) * 100, 2),
           'skyddPxMax': max((m['skyddPx'] for m in matt), default=0), 'skyddStorPxMax': max((m['skyddStorPx'] for m in matt), default=0)}
    if fel is None and len(matt) != rutor:
        fel = f'avkodningen gav {len(matt)} rutor, väntade {rutor}'
    if fel is None and enc.returncode != 0:
        fel = f'omkodningen misslyckades (ffmpeg {enc.returncode})'
    if fel:
        if os.path.exists(tmp):
            os.remove(tmp)
        return {**bas, 'status': 'oforandrad', 'orsak': fel}
    os.replace(tmp, dst)
    return {**bas, 'status': 'forarbetad'}


def main(argv):
    def opt(name, default):
        if f'--{name}' in argv:
            i = argv.index(f'--{name}')
            v = argv[i + 1]
            del argv[i:i + 2]
            return type(default)(v)
        return default
    skydd = '--utan-skydd' not in argv
    argv = [a for a in argv if a != '--utan-skydd']
    storlek, fps, rutor, crf, nara = opt('storlek', '1080x1920'), opt('fps', 24.0), opt('rutor', 0), opt('crf', 16), opt('nara', NARA)
    w, h = (int(v) for v in storlek.split('x'))
    ffmpeg, src, dst = argv
    fps = int(fps) if float(fps).is_integer() else fps
    print(json.dumps(klipp(ffmpeg, src, dst, w, h, fps, rutor, crf, skydd, nara), ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1:])
