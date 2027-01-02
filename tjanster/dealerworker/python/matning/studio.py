# En rad per bild till urvalet.
# Speglad ur games (motor/studio.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
import re
import sys

from .filer import filhash, krav, lokal, objekt, spara
from .kvalitet import rang
from .paket import VINKLAR, UNDERLAG
from .person import HEM, STEG, katalog, kontroll
from .serie import serie


def bedom(post, version, ingang):
    r = post["resultat"]
    m, b = r["portratt"], r["beslut"]
    plats = b.get("narmast")
    rank = rang(m, VINKLAR[plats]) if plats and b["status"] != "omtag" else None
    return dict(id=f'{version}/{post["kalla"]}/{post["ruta"]}', ingang=ingang,
                plats=plats, rang=rank, status=b["status"], skal=b["skal"],
                yaw=m.get("yaw"), skarpa=m.get("skarpa"), sha256=r["bild"]["bgr_sha256"])
