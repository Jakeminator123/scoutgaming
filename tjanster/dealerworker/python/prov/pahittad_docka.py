# En påhittad docka för proven av byggkedjan: /opt/python/rigg/bin/python -I -B pahittad_docka.py <ut.glb> <ut.json>
#
# Ingen bild, ingen film och ingen person ligger bakom den. Kroppen är klot, ellipser och rör som smälter ihop, och ansiktet
# är ritat med streck och fläckar. Den är stel och kantig, men har det som kedjan kräver: en enda yta i stående A-pose,
# armarna fria från bålen, fem skilda fingrar på varje hand, och ett ansikte med öppna ögon, bryn, näsa och mun.
#
# +Y är upp, +Z är fram och +X är dockans vänstra sida. Måtten är i meter. Samma kod ger alltid samma fil. Svaret är raden
# "SVAR " och JSON. Samma uppgifter skrivs i den andra filen, med var lederna sitter i formen: dem ska kedjan hitta utan att
# få veta dem.
import io
import json
import struct
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

OGON = np.array([0.032, 1.626])
BILD = 2048
AXEL, ARMBAGE, HANDLED = (0.172, 1.395, -0.01), (0.345, 1.165, -0.005), (0.492, 0.965, 0.02)
HOFT, KNA, FOTLED = (0.088, 0.88, 0.0), (0.095, 0.49, 0.012), (0.10, 0.09, -0.02)
# Fingrarna: hur långt ut på handen de börjar, hur långt mot tummen, längd, vinkel mot tummen och radie.
FINGRAR = {
    "Index": (0.082, 0.030, 0.074, 9, 0.0088), "Middle": (0.088, 0.010, 0.083, 1, 0.009),
    "Ring": (0.085, -0.010, 0.076, -7, 0.0086), "Pinky": (0.076, -0.029, 0.060, -16, 0.0078),
}
TUMMEN = ((0.018, 0.020), (0.046, 0.046), (0.074, 0.066), (0.098, 0.079))


# ---------------------------------------------------------------------------------------------------------------
# Formen: ett avstånd till ytan i varje punkt i ett rutnät, negativt inuti


def axel(grans, fint, steg):
    """Punkter längs en axel: täta i de fina intervallen, glesa däremellan."""
    ut = [grans[0]]
    while ut[-1] < grans[1]:
        tat = any(a - steg[1] <= ut[-1] <= b for a, b in fint)
        ut.append(ut[-1] + (steg[0] if tat else steg[1]))
    return np.array(ut)


class Form:
    def __init__(self, x, y, z):
        self.axlar = (x, y, z)
        self.falt = np.full((len(x), len(y), len(z)), 1.0, np.float32)

    def _ruta(self, lag, hog):
        return tuple(slice(max(np.searchsorted(a, l) - 1, 0), np.searchsorted(a, h) + 1) for a, l, h in zip(self.axlar, lag, hog))

    def _in(self, ruta, avstand, mjuk):
        gammal = self.falt[ruta]
        h = np.maximum(mjuk - np.abs(gammal - avstand), 0) / mjuk
        self.falt[ruta] = np.minimum(gammal, avstand) - h * h * mjuk / 4

    def ror(self, a, b, ra, rb, mjuk, platt=1.0):
        """Ett rör mellan två punkter, med var sin radie. platt under 1 gör det tunnare i djupled."""
        a, b = np.array(a, float), np.array(b, float)
        r = max(ra, rb) + mjuk
        ruta = self._ruta(np.minimum(a, b) - r, np.maximum(a, b) + r)
        x, y, z = np.meshgrid(*(axel[s] for axel, s in zip(self.axlar, ruta)), indexing="ij", sparse=True)
        v = b - a
        t = np.clip(((x - a[0]) * v[0] + (y - a[1]) * v[1] + (z - a[2]) * v[2]) / (v @ v), 0, 1)
        dz = (z - a[2] - t * v[2]) / platt
        avstand = np.sqrt((x - a[0] - t * v[0]) ** 2 + (y - a[1] - t * v[1]) ** 2 + dz**2) - (ra + t * (rb - ra))
        self._in(ruta, avstand * min(1.0, platt), mjuk)

    def klot(self, mitt, radier, mjuk):
        mitt, radier = np.array(mitt, float), np.array(radier, float)
        ruta = self._ruta(mitt - radier - mjuk, mitt + radier + mjuk)
        x, y, z = np.meshgrid(*(axel[s] for axel, s in zip(self.axlar, ruta)), indexing="ij", sparse=True)
        p = [(v - m) / r for v, m, r in zip((x, y, z), mitt, radier)]
        k0 = np.sqrt(sum(q * q for q in p))
        k1 = np.sqrt(sum((q / r) ** 2 for q, r in zip(p, radier)))
        self._in(ruta, k0 * (k0 - 1) / np.maximum(k1, 1e-6), mjuk)


def kroppen(form):
    for mitt, radier in (((0, 1.29, 0), (0.158, 0.17, 0.105)), ((0, 1.10, 0.004), (0.138, 0.18, 0.095)), ((0, 0.93, 0), (0.16, 0.12, 0.108))):
        form.klot(mitt, radier, 0.06)
    form.ror((0, 1.38, -0.012), (0, 1.56, 0.005), 0.056, 0.05, 0.03)
    for s in (1, -1):
        form.ror((s * 0.05, 1.405, -0.01), (s * 0.168, 1.395, -0.01), 0.05, 0.05, 0.03)
        form.ror(sidan(HOFT, s), sidan(KNA, s), 0.078, 0.052, 0.03)
        form.ror(sidan(KNA, s), sidan(FOTLED, s), 0.052, 0.036, 0.02)
        form.ror((s * 0.10, 0.05, -0.035), (s * 0.118, 0.034, 0.15), 0.036, 0.03, 0.02)


def sidan(punkt, s):
    return (s * punkt[0], *punkt[1:])


def handens_punkt(s, fram, mot_tummen, djup=0.0):
    """En punkt på handen: fram längs underarmen från handleden, och åt sidan mot tummen, som pekar mot kroppen."""
    x, y = HANDLED[0] - ARMBAGE[0], HANDLED[1] - ARMBAGE[1]
    langd = np.hypot(x, y)
    x, y = x / langd, y / langd
    return (s * (HANDLED[0] + fram * x + mot_tummen * y), HANDLED[1] + fram * y - mot_tummen * x, HANDLED[2] + djup)


def fingrets_punkter(finger):
    """Fyra punkter från knogen till spetsen. Fingret böjer sig lite mot handflatan, som är vänd bakåt."""
    if finger == "Thumb":
        return [(*punkt, 0.003) for punkt in TUMMEN]
    bas, mot_tummen, langd, vinkel, _ = FINGRAR[finger]
    v = np.radians(vinkel)
    return [(bas + langd * del_ * np.cos(v), mot_tummen + langd * del_ * np.sin(v), -0.002 * nr * nr) for nr, del_ in enumerate((0, 0.46, 0.76, 1))]


def armarna(form):
    """Armen går rakt ut och ner, och fingrarna ligger som en solfjäder i bildens plan."""
    for s in (1, -1):
        form.ror(sidan(AXEL, s), sidan(ARMBAGE, s), 0.05, 0.04, 0.025)
        form.ror(sidan(ARMBAGE, s), sidan(HANDLED, s), 0.04, 0.026, 0.02, 0.9)
        for mot in (-0.026, -0.009, 0.009, 0.026):
            form.ror(handens_punkt(s, 0.012, mot * 0.55), handens_punkt(s, 0.082 - abs(mot) * 0.2, mot), 0.016, 0.013, 0.012, 0.85)
        for finger, (*_, r) in FINGRAR.items():
            punkter = [handens_punkt(s, *p) for p in fingrets_punkter(finger)]
            for nr, (a, b) in enumerate(zip(punkter, punkter[1:])):
                form.ror(a, b, r * (1 - 0.08 * nr), r * (0.92 - 0.08 * nr), 0.005)
        tummen = [handens_punkt(s, *p) for p in fingrets_punkter("Thumb")]
        for nr, (a, b) in enumerate(zip(tummen, tummen[1:])):
            form.ror(a, b, 0.0135 - 0.0015 * nr, 0.0115 - 0.0012 * nr, 0.007)


def lederna():
    """Var lederna sitter i formen, med skelettets namn."""
    ut = {}
    for sida, s in (("Left", 1), ("Right", -1)):
        for namn, plats in (("Arm", AXEL), ("ForeArm", ARMBAGE), ("Hand", HANDLED), ("UpLeg", HOFT), ("Leg", KNA), ("Foot", FOTLED)):
            ut[sida + namn] = sidan(plats, s)
        for finger in ("Thumb", *FINGRAR):
            for nr, p in zip(("1", "2", "3", "4_End"), fingrets_punkter(finger)):
                ut[f"{sida}Hand{finger}{nr}"] = handens_punkt(s, *p)
    return {namn: [round(float(v), 5) for v in plats] for namn, plats in ut.items()}


def huvudet(form):
    form.klot((0, 1.645, -0.006), (0.077, 0.098, 0.094), 0.02)
    form.klot((0, 1.578, 0.022), (0.058, 0.066, 0.066), 0.03)
    form.klot((0, 1.527, 0.056), (0.022, 0.016, 0.02), 0.02)
    form.ror((0, 1.628, 0.083), (0, 1.590, 0.101), 0.0075, 0.0105, 0.012)
    form.klot((0, 1.5495, 0.082), (0.024, 0.0085, 0.010), 0.008)
    for s in (1, -1):
        form.klot((s * 0.0095, 1.586, 0.094), (0.0075, 0.006, 0.008), 0.006)
        form.klot((s * OGON[0], OGON[1], 0.068), (0.0145, 0.0125, 0.0125), 0.006)
        form.klot((s * 0.038, 1.590, 0.054), (0.022, 0.02, 0.02), 0.025)
        form.klot((s * 0.078, 1.612, -0.008), (0.008, 0.030, 0.018), 0.005)


# ---------------------------------------------------------------------------------------------------------------
# Ytan: en punkt i varje ruta som ytan går genom, och en fyrkant över varje kant som byter tecken


def ytan(form):
    inne = form.falt < 0
    horn = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    storlek = tuple(n - 1 for n in inne.shape)
    antal = np.zeros(storlek, np.int8)
    for i, j, k in horn:
        antal += inne[i : storlek[0] + i, j : storlek[1] + j, k : storlek[2] + k]
    rutor = np.argwhere((antal > 0) & (antal < 8))
    nummer = np.full(storlek, -1, np.int64)
    nummer[tuple(rutor.T)] = np.arange(len(rutor))

    summa, traffar = np.zeros((len(rutor), 3)), np.zeros(len(rutor))
    for a in horn:
        for riktning in range(3):
            if a[riktning]:
                continue
            b = tuple(1 if n == riktning else v for n, v in enumerate(a))
            pa, pb = rutor + a, rutor + b
            va, vb = form.falt[tuple(pa.T)].astype(float), form.falt[tuple(pb.T)].astype(float)
            byter = (va < 0) != (vb < 0)
            t = np.where(byter, va / np.where(byter, va - vb, 1), 0)
            plats = np.stack([ax[pa[:, n]] + t * (ax[pb[:, n]] - ax[pa[:, n]]) for n, ax in enumerate(form.axlar)], axis=1)
            summa[byter] += plats[byter]
            traffar += byter
    punkter = summa / traffar[:, None]

    fyrkanter = []
    for riktning in range(3):
        u, v = (riktning + 1) % 3, (riktning + 2) % 3
        har = np.take(inne, range(inne.shape[riktning] - 1), axis=riktning)
        dar = np.take(inne, range(1, inne.shape[riktning]), axis=riktning)
        kant = np.argwhere(har != dar)
        ut = har[tuple(kant.T)]
        ring = []
        for du, dv in ((1, 1), (0, 1), (0, 0), (1, 0)):
            ruta = kant.copy()
            ruta[:, u] -= du
            ruta[:, v] -= dv
            ring.append(nummer[tuple(ruta.T)])
        ring = np.stack(ring, axis=1)
        fyrkanter.append(np.where(ut[:, None], ring, ring[:, ::-1]))
    f = np.concatenate(fyrkanter)
    # Dela varje fyrkant längs den kortare diagonalen.
    kort = np.linalg.norm(punkter[f[:, 0]] - punkter[f[:, 2]], axis=1) <= np.linalg.norm(punkter[f[:, 1]] - punkter[f[:, 3]], axis=1)
    trianglar = np.concatenate((f[kort][:, [0, 1, 2]], f[kort][:, [0, 2, 3]], f[~kort][:, [0, 1, 3]], f[~kort][:, [1, 2, 3]]))
    return punkter, trianglar


def jamna(punkter, trianglar, varv=6):
    """Slätar ut trappan från rutnätet. Varannan gång utåt, så att fingrarna inte krymper."""
    kanter = np.concatenate((trianglar[:, [0, 1]], trianglar[:, [1, 2]], trianglar[:, [2, 0]]))
    kanter = np.concatenate((kanter, kanter[:, ::-1]))
    grad = np.bincount(kanter[:, 0], minlength=len(punkter))[:, None]
    for nr in range(varv):
        medel = np.stack([np.bincount(kanter[:, 0], punkter[kanter[:, 1], n], len(punkter)) for n in range(3)], axis=1) / grad
        punkter = punkter + (0.5 if nr % 2 == 0 else -0.52) * (medel - punkter)
    return punkter


def normaler(punkter, trianglar):
    a, b, c = (punkter[trianglar[:, n]] for n in range(3))
    yta = np.cross(b - a, c - a)
    ut = np.stack([sum(np.bincount(trianglar[:, h], yta[:, n], len(punkter)) for h in range(3)) for n in range(3)], axis=1)
    return ut / np.maximum(np.linalg.norm(ut, axis=1), 1e-12)[:, None], yta


# ---------------------------------------------------------------------------------------------------------------
# Färgen: tre bilder rakt framifrån och bakifrån, med ljuset målat i färgen för att kedjan ritar utan ljus

# namn: (x från, y från, x till, y till) i meter, och (kolumn, rad, punkter per meter) i bilden
RUTOR = {
    "fram": ((-0.68, -0.02, 0.68, 1.77), (0, 0, 740)),
    "bak": ((-0.68, -0.02, 0.68, 1.77), (1030, 0, 740)),
    "huvud": ((-0.115, 1.49, 0.115, 1.755), (0, 1340, 2600)),
}
HUD, HAR, TROJA, BYXOR, SKOR = ((224, 178, 150), (52, 38, 30), (38, 62, 104), (44, 44, 50), (24, 22, 22))


def ljuset(form, bakifran):
    """Ljusets styrka i varje punkt av ytan sedd rakt framifrån, eller bakifrån."""
    x, y, z = form.axlar
    falt = form.falt[:, :, ::-1] if bakifran is False else form.falt
    djup = z[::-1] if bakifran is False else z
    traff = falt < 0
    finns = traff.any(axis=2)
    k = np.clip(traff.argmax(axis=2), 1, len(z) - 1)
    i, j = np.indices(k.shape)
    va, vb = falt[i, j, k - 1], falt[i, j, k]
    hojd = djup[k - 1] + np.clip(va / np.where(va - vb == 0, 1, va - vb), 0, 1) * (djup[k] - djup[k - 1])
    hojd = np.where(finns, hojd if bakifran is False else -hojd, -0.1)
    gx, gy = np.gradient(hojd, x, y)
    langd = np.sqrt(gx**2 + gy**2 + 1)
    mot = np.array([0.25, 0.55, 0.80])
    styrka = (-gx * mot[0] - gy * mot[1] + mot[2]) / langd
    return np.clip(0.42 + 0.60 * styrka, 0.25, 1.05)


def mala(form):
    bild = np.zeros((BILD, BILD, 3), np.float32)
    x, y, _ = form.axlar
    for namn, ((x0, y0, x1, y1), (kol, rad, skala)) in RUTOR.items():
        px, py = np.arange(x0, x1, 1 / skala), np.arange(y1, y0, -1 / skala)
        xx, yy = np.meshgrid(px, py)
        farg = np.empty((*xx.shape, 3), np.float32)
        farg[:] = TROJA
        farg[yy < 0.93] = BYXOR
        farg[yy < 0.075] = SKOR
        # Ärmen slutar tvärs över handleden, och halsringningen är en båge.
        farg[(np.abs(xx) > 0.33) & ((np.abs(xx) - 0.492) * 0.592 - (yy - 0.965) * 0.806 > -0.012)] = HUD
        farg[yy > 1.425 + 1.6 * xx**2] = HUD
        farg[(yy > 1.43) & (yy > (1.56 if namn == "bak" else 1.703 - 9.5 * xx**2)) & (np.abs(xx) < 0.12)] = HAR
        ljus = cv2.remap(ljuset(form, namn == "bak").astype(np.float32), np.interp(yy, y, np.arange(len(y))).astype(np.float32),
                         np.interp(xx, x, np.arange(len(x))).astype(np.float32), cv2.INTER_LINEAR)
        ruta = farg * ljus[..., None]
        if namn == "huvud":
            ruta = ansiktet(ruta, lambda p: ((np.array(p) - [x0, y1]) * [skala, -skala]), skala)
        bild[rad : rad + ruta.shape[0], kol : kol + ruta.shape[1]] = ruta
    return np.clip(bild, 0, 255).astype(np.uint8)


def ansiktet(bild, plats, skala):
    """Ögon, bryn, näsa och mun som streck och fläckar. Höger och vänster är spegelbilder."""
    fin = 4  # cv2 ritar i fjärdedels punkter med shift

    def lager(rita, farg, mjuk=0.0006, styrka=1.0):
        mask = np.zeros(bild.shape[:2], np.float32)
        rita(mask)
        mask = cv2.GaussianBlur(mask, (0, 0), max(mjuk * skala, 0.3)) * styrka
        bild[:] = bild * (1 - mask[..., None]) + np.array(farg, np.float32) * mask[..., None]

    def punkter(lista):
        return [np.rint(np.array([plats(p) for p in lista]) * 2**fin).astype(np.int32)]

    def yta(lista):
        return lambda mask: cv2.fillPoly(mask, punkter(lista), 1.0, cv2.LINE_AA, fin)

    def streck(lista, bredd):
        return lambda mask: cv2.polylines(mask, punkter(lista), False, 1.0, max(1, round(bredd * skala)), cv2.LINE_AA, fin)

    def rund(mitt, r):
        v = np.linspace(0, 2 * np.pi, 40)
        return [(mitt[0] + r * np.cos(t), mitt[1] + r * np.sin(t)) for t in v]

    for s in (1, -1):
        mx, my = s * OGON[0], OGON[1]
        t = np.linspace(-1, 1, 21)
        ovre = [(mx + 0.0145 * u, my + 0.0058 * (1 - u * u) + 0.0006 * s * u) for u in t]
        undre = [(mx + 0.0145 * u, my - 0.0042 * (1 - u * u) + 0.0006 * s * u) for u in t]
        lager(yta([(mx + 0.021 * u, my + 0.013 * (1 - u * u)) for u in t] + [(mx + 0.021 * u, my - 0.010 * (1 - u * u)) for u in t[::-1]]), (150, 104, 88), 0.004, 0.45)
        lager(yta(ovre + undre[::-1]), (238, 236, 232), 0.0003)
        for r, farg in ((0.0056, (84, 58, 38)), (0.0025, (12, 10, 10))):
            # Regnbågshinnan syns bara inom ögonspringan.
            inom = np.zeros(bild.shape[:2], np.float32)
            yta(ovre + undre[::-1])(inom)
            hel = np.zeros_like(inom)
            yta(rund((mx, my + 0.0006), r))(hel)
            mask = cv2.GaussianBlur(inom * hel, (0, 0), 0.5)[..., None]
            bild[:] = bild * (1 - mask) + np.array(farg, np.float32) * mask
        lager(streck(ovre, 0.0014), (40, 26, 22), 0.0003)
        lager(streck(undre, 0.0006), (120, 78, 66), 0.0004, 0.8)
        lager(streck([(mx + 0.0165 * u, my + 0.0088 * (1 - 0.7 * u * u)) for u in t], 0.0006), (140, 94, 78), 0.0005, 0.7)
        brynet = [(mx + s * 0.0195 * u, my + 0.0185 + 0.0035 * (1 - (u - 0.2) ** 2)) for u in t]
        lager(yta(brynet + [(a, b - 0.0042 * (1 - 0.35 * (u + 1))) for (a, b), u in zip(brynet[::-1], t[::-1])]), (58, 40, 32), 0.0007, 0.9)
        lager(yta(rund((s * 0.0062, 1.5805), 0.0026)), (70, 36, 30), 0.0008, 0.9)
        lager(streck([(s * 0.0125, 1.592), (s * 0.0150, 1.586), (s * 0.0120, 1.5815)], 0.0012), (150, 98, 82), 0.0010, 0.7)
        lager(streck([(s * 0.0075, 1.622), (s * 0.0085, 1.605)], 0.004), (176, 126, 106), 0.003, 0.45)
        lager(yta(rund((s * 0.040, 1.585), 0.012)), (226, 150, 130), 0.006, 0.35)
    u = np.linspace(-1, 1, 41)
    over = [(0.0245 * v, 1.5500 + 0.0062 * (1 - abs(v) ** 1.6) - 0.0016 * np.exp(-((v / 0.14) ** 2))) for v in u]
    mitten = [(0.0245 * v, 1.5500 - 0.0006 * (1 - v * v)) for v in u]
    under = [(0.0245 * v, 1.5500 - 0.0086 * (1 - v * v)) for v in u]
    lager(yta(over + mitten[::-1]), (176, 86, 80), 0.0006, 0.9)
    lager(yta(mitten + under[::-1]), (196, 104, 96), 0.0006, 0.9)
    lager(streck(mitten, 0.0011), (84, 30, 30), 0.0004)
    lager(streck([(0.013 * v, 1.5375 - 0.001 * (1 - v * v)) for v in u], 0.003), (160, 112, 94), 0.002, 0.4)
    return bild


# ---------------------------------------------------------------------------------------------------------------
# Filen


def lagg_ut(punkter, trianglar, riktning):
    """Varje triangel får en av bildens tre rutor. En punkt på gränsen mellan två blir två, på samma plats."""
    mitt = punkter[trianglar].mean(1)
    ruta = np.where(riktning[:, 2] >= 0, 0, 1)
    ruta[(ruta == 0) & (punkter[trianglar][:, :, 1].min(1) > 1.495) & (np.abs(mitt[:, 0]) < 0.11)] = 2
    par = np.stack((trianglar.ravel(), np.repeat(ruta, 3)), axis=1)
    unika, index = np.unique(par, axis=0, return_inverse=True)
    uv = np.empty((len(unika), 2))
    for nr, ((x0, _, _, y1), (kol, rad, skala)) in enumerate(RUTOR.values()):
        val = unika[:, 1] == nr
        p = punkter[unika[val, 0]]
        uv[val] = np.stack((kol + (p[:, 0] - x0) * skala + 0.5, rad + (y1 - p[:, 1]) * skala + 0.5), axis=1) / BILD
    return unika[:, 0], uv, index.reshape(-1, 3)


def glb(punkter, riktningar, uv, trianglar, bild):
    jpg = io.BytesIO()
    Image.fromarray(bild).save(jpg, "JPEG", quality=92)
    delar = [punkter.astype("<f4"), riktningar.astype("<f4"), uv.astype("<f4"), trianglar.astype("<u4").ravel()]
    data, vyer = b"", []
    for bit in [d.tobytes() for d in delar] + [jpg.getvalue()]:
        vyer.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(bit)})
        data += bit + bytes(-len(bit) % 4)
    punktlista = {"bufferView": 0, "componentType": 5126, "count": len(punkter), "type": "VEC3",
                  "min": delar[0].min(0).tolist(), "max": delar[0].max(0).tolist()}
    dok = {
        "asset": {"version": "2.0", "generator": "pahittad_docka.py"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "pahittad"}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 0.9}}],
        "textures": [{"source": 0}], "images": [{"bufferView": 4, "mimeType": "image/jpeg"}],
        "accessors": [punktlista, {"bufferView": 1, "componentType": 5126, "count": len(punkter), "type": "VEC3"},
                      {"bufferView": 2, "componentType": 5126, "count": len(uv), "type": "VEC2"},
                      {"bufferView": 3, "componentType": 5125, "count": trianglar.size, "type": "SCALAR"}],
        "bufferViews": vyer, "buffers": [{"byteLength": len(data)}],
    }
    text = json.dumps(dok, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    return (struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(data), len(text), 0x4E4F534A) + text
            + struct.pack("<II", len(data), 0x004E4942) + data)


def gor(ut, ut_json):
    handen = (0.42, 0.68)
    form = Form(
        axel((-0.68, 0.68), (handen, (-0.10, 0.10), (-handen[1], -handen[0])), (0.0025, 0.007)),
        axel((-0.02, 1.77), ((0.74, 0.99), (1.49, 1.72)), (0.0025, 0.007)),
        axel((-0.15, 0.21), ((-0.02, 0.12),), (0.0025, 0.005)),
    )
    kroppen(form)
    armarna(form)
    huvudet(form)
    punkter, trianglar = ytan(form)
    punkter = jamna(punkter, trianglar)
    riktningar, yta = normaler(punkter, trianglar)
    nr, uv, trianglar = lagg_ut(punkter, trianglar, yta)
    Path(ut).write_bytes(glb(punkter[nr], riktningar[nr], uv, trianglar, mala(form)))
    svar = {"punkter": len(nr), "trianglar": len(trianglar), "byte": Path(ut).stat().st_size}
    Path(ut_json).write_text(json.dumps(svar | {"leder": lederna()}), "utf-8")
    print("SVAR " + json.dumps(svar))


if __name__ == "__main__":
    gor(*sys.argv[1:3])
