# En bild ur kameran, en film eller ett foto, alltid som samma slags bildpunkter.
# Speglad ur games (motor/kallor.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .filer import filhash, krav, las_bild, lokal, sha
from .paket import manifest, original, syntetisk_kalla


@dataclass
class Bild:
    pixlar: np.ndarray
    kalla: dict


def _stillbild(data, info):
    rgb, orientering = las_bild(data)
    bgr = cv2.cvtColor(np.asarray(rgb), cv2.COLOR_RGB2BGR)
    return Bild(bgr, dict(info, sha256=sha(data), byte=len(data), exif=orientering))


def kamera(fil):
    man = lokal(fil.parent, "manifest.json").read_bytes()
    m = manifest(man)
    krav(m.get("ingang", "kamera") == "kamera", "Fel typ av kamerapost")
    b, data = original(fil.parent, m, fil.name)
    krav(b.get("ospeglad") is True, "Kamerans spegling är okänd eller fel")
    bild = _stillbild(data, dict(ingang="kamera", fil=fil.name, manifest_sha256=sha(man),
                                 steg=b.get("steg"), syntetiskt=syntetisk_kalla(m, b)))
    for k, v in zip(("hojd", "bredd"), bild.pixlar.shape):
        krav(k not in b or b[k] == v, "Kamerans mått motsäger originalet")
    return bild


def foton(fil):
    return _stillbild(fil.read_bytes(), dict(ingang="foton", fil=fil.name))


def film(fil, ruta):
    from .video import en_ruta
    krav(type(ruta) is int and ruta > 0, "Numrera rutorna från 1")
    digest=filhash(fil)
    meta,(nr,tid,bgr)=en_ruta(fil,ruta)
    krav(filhash(fil)==digest, "Filmen ändrades under läsning")
    return Bild(bgr, dict(ingang="film", fil=fil.name, sha256=digest, ruta=nr,
                          tid_s=tid, codec=meta["codec"], avkodning=meta, byte=fil.stat().st_size))


def las(ingang, fil, ruta=None):
    fil = Path(fil)
    krav(fil.is_file(), "Källfilen saknas")
    if ingang == "film":
        return film(fil, ruta)
    krav(ruta is None, "Ange bara rutnummer för film")
    return {"kamera": kamera, "foton": foton}[ingang](fil)
