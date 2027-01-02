# Ett ritat färgfält som bild, film och foto, för proven av mätningen.
# Speglad ur games (tester/kallor.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import gzip
from pathlib import Path
import shutil

import cv2
import numpy as np

from matning.filer import krav, spara, sha

def monster():
    y, x = np.indices((360, 640))
    return np.dstack((30 + 70 * (x // 80 % 2), 30 + y // 2, 220 - x // 3)).astype(np.uint8)


def tre_kallor(rot):
    rot.mkdir(parents=True)
    bgr = monster()
    k, f, p = rot / "kamera.png", rot / "film.avi", rot / "foto.png"
    for fil, n in [(k, 2), (p, 8)]:
        ok, png = cv2.imencode(".png", bgr, [cv2.IMWRITE_PNG_COMPRESSION, n])
        krav(ok, "Kan inte skapa prov-PNG")
        fil.write_bytes(png.tobytes())
    spara(
        rot / "manifest.json",
        dict(
            ingang="kamera",
            syntetiskt=True,
            bilder=[
                dict(
                    fil=k.name,
                    id="f1",
                    steg="rakt_fram",
                    byte=k.stat().st_size,
                    sha256=sha(k.read_bytes()),
                    bredd=640,
                    hojd=360,
                    ospeglad=True,
                )
            ],
            steg=[dict(id="rakt_fram", poster=["f1"])],
        ),
    )
    video = cv2.VideoWriter(str(f), cv2.VideoWriter_fourcc(*"FFV1"), 25, (640, 360))
    try:
        krav(video.isOpened(), "OpenCV behöver stöd för förlustfri FFV1")
        for bild in (255 - bgr, bgr, bgr // 2):
            video.write(bild)
    finally:
        video.release()
    return [("kamera", k, None), ("film", f, 2), ("foton", p, None)]
