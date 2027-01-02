# Filavtryck, säkra filnamn, och läsningen av en bild.
# Speglad ur games (motor/filer.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib
import io
import json
import math
import ntpath
import time
from pathlib import Path

from PIL import Image, ImageOps


def krav(ok, meddelande):
    if not ok:
        raise ValueError(meddelande)


def byt_namn(fran, till, *, ersatt=False):
    byt = fran.replace if ersatt else fran.rename
    for tid in (0.02, 0.05, 0.1, 0.2, 0.4, 0.8):
        try:
            return byt(till)
        except PermissionError:
            time.sleep(tid)
    return byt(till)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def filhash(fil):
    with fil.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def tal(x):
    return type(x) in (float, int) and math.isfinite(x)


def lokal(rot: Path, namn: str) -> Path:
    krav(isinstance(namn, str) and namn not in ("", ".", "..")
         and not any(c in namn for c in "/\\:\0") and not namn.endswith((" ", "."))
         and not ntpath.isreserved(namn), "Otillåtet filnamn i paketet")
    p = rot / namn
    krav(not p.is_symlink() and not p.is_junction() and p.resolve().parent == rot.resolve(),
         "En länk leder utanför paketet")
    return p


def objekt(data):
    def unika(par):
        d = dict(par)
        krav(len(d) == len(par), "Dubblerad nyckel i JSON")
        return d

    def fel(_):
        raise ValueError("Ogiltigt tal i JSON")

    x = json.loads(data, object_pairs_hook=unika, parse_constant=fel)
    krav(isinstance(x, dict), "Förväntade ett JSON-objekt")
    return x


def spara(fil, data):
    fil.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                   encoding="utf-8")


def kontrollerad(data, rad):
    krav(type(rad.get("byte")) is int and len(data) == rad["byte"], "Fel byteantal")
    krav(sha(data) == rad.get("sha256"), "Kontrollsumman stämmer inte")


def las_bild(data, *, paket=False):
    with Image.open(io.BytesIO(data), formats=["JPEG"] if paket else ["JPEG", "PNG", "WEBP"]) as im:
        krav(im.width*im.height <= 40_000_000 and (im.format == "MPO" or not getattr(im, "is_animated", False)),
             "Förväntade en stillbild på högst 40 megapixel")
        orientering = im.getexif().get(274, 1)
        krav(orientering in range(1, 9), "Ogiltig EXIF-orientering")
        krav(not paket or orientering == 1, "JPEG i paketet måste vara rättvänd")
        im = ImageOps.exif_transpose(im)
        if im.mode.startswith("I;16"):
            import numpy as np
            im = Image.fromarray((np.asarray(im) >> 8).astype("uint8"))
        if "A" in im.getbands() or "transparency" in im.info:
            krav(im.convert("RGBA").getchannel("A").getextrema() == (255, 255),
                 "Använd en ogenomskinlig originalbild")
        return im.convert("RGB"), orientering
