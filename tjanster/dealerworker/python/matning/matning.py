# Mäter en bild, och säger om den duger till en vinkel.
# Speglad ur games (motor/matning.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from contextlib import contextmanager
from importlib.metadata import version
import json
import os
from pathlib import Path

import cv2
import numpy as np

from . import kvalitet
from .filer import filhash, krav, sha
from .mediapipe_matt import matare
from .paket import VINKLAR

ROT = Path(__file__).resolve().parent
MODELLER = {
    "face_landmarker.task": "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    "pose_landmarker_heavy.task": "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
}


def profil():
    for namn, digest in MODELLER.items():
        krav(filhash(Path(os.environ["MATMODELLER"]) / namn) == digest, f"Fel modellversion för {namn}")
    data = dict(namn="portratt-1", format="BGR8", lage="IMAGE", enhet="CPU",
                modeller=MODELLER, mediapipe=version("mediapipe"), opencv=cv2.__version__,
                numpy=np.__version__, pillow=version("pillow"),
                kod={f: sha((ROT / f).read_bytes().replace(b"\r\n", b"\n"))
                     for f in ("matning.py", "mediapipe_matt.py", "kvalitet.py", "paket.py",
                               "filer.py", "kallor.py", "omtag.py", "video.py", "serie.py")})
    data["sha256"] = sha(json.dumps(data, sort_keys=True).encode())
    return data


def beslut(m):
    if fel := kvalitet.stopp(m):
        return {"status": "omtag", "skal": [fel]}
    if not all(kvalitet.tal(m.get(k)) for k in ("ansiktshojd_px", "skarpa", "blink", "lappglipa")):
        return {"status": "granska", "skal": ["ofullständig mätning"]}
    if m["ansiktshojd_px"] < 200 or m["skarpa"] < 12:
        return {"status": "omtag", "skal": ["ansiktet är för litet eller oskarpt"]}
    if m["blink"] > .45 or m["lappglipa"] > .035 or abs(m["pitch"]) > 15:
        return {"status": "omtag", "skal": ["blinkning, öppen mun eller för stor lutning"]}
    vinkel = m["yaw"]
    mojliga = [p for p, mitt in VINKLAR.items() if abs(vinkel-mitt) <= (8 if mitt == 0 else 10)]
    if not mojliga:
        return {"status": "granska", "skal": ["mellan porträttvyer"]}
    plats = min(mojliga, key=lambda p: abs(vinkel-VINKLAR[p]))
    skal = kvalitet.varningar(m, VINKLAR[plats])
    return {"status": "granska" if skal else "kandidat", "skal": skal, "narmast": plats}


def mat_bild(bgr, detektor):
    krav(bgr.dtype == np.uint8 and bgr.ndim == 3 and bgr.shape[2] == 3 and bgr.size,
         "Förväntade en BGR8-bild")
    bgr = np.ascontiguousarray(bgr)
    h, w = bgr.shape[:2]
    pixlar = sha(bgr.tobytes())
    gra = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    bild = dict(bredd=w, hojd=h, bgr_sha256=pixlar,
                medel=round(float(gra.mean()), 4), spridning=round(float(gra.std()), 4),
                andel_utfratt=round(float((gra > 245).mean()), 6))
    matt = detektor(bgr)
    for k in ("blink", "kak", "leende", "lappglipa"):
        if k in matt:
            matt[k] = round(matt[k], 4 if k == "lappglipa" else 3)
    return dict(bild=bild, portratt=matt, beslut=beslut(matt))


@contextmanager
def motor():
    uppgifter = profil()
    with matare(Path(os.environ["MATMODELLER"])) as detektor:
        yield uppgifter, lambda bgr: mat_bild(bgr, detektor)


def jamfor(a, b, sokvag=""):
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(a.keys() | b.keys()):
            stig = f"{sokvag}.{k}" if sokvag else k
            if k not in a or k not in b:
                yield stig
            else:
                yield from jamfor(a[k], b[k], stig)
    elif type(a) is not type(b) or a != b:
        yield sokvag
