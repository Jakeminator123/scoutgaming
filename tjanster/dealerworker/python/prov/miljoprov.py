# Prövar en av Pythonmiljöerna i dealerworkerns avbild, utan nät. Körs av prov/avbild.ts:
#   /opt/python/<miljö>/bin/python -I -B miljoprov.py <miljö>
#
# De viktigaste paketen räknar något litet, så att deras programbibliotek läses. Svaret är raden "SVAR " och JSON med de
# installerade paketen. avbild.ts jämför dem med låsfilen.
import io
import json
import sys
from importlib import metadata

import cv2
import numpy
from PIL import Image


def krav(villkor, text):
    if not villkor:
        raise RuntimeError(text)


def prova_bilden():
    """OpenCV vänder färgerna, och Pillow skriver och läser bilden utan förlust."""
    matris = numpy.zeros((48, 64, 3), dtype=numpy.uint8)
    matris[:, :, 0] = 200
    vand = cv2.cvtColor(matris, cv2.COLOR_BGR2RGB)
    krav(vand[0, 0].tolist() == [0, 0, 200], "OpenCV vände inte färgerna.")
    fil = io.BytesIO()
    Image.fromarray(vand).save(fil, "PNG")
    krav(numpy.array_equal(numpy.asarray(Image.open(fil)), vand), "Pillow läste inte tillbaka samma bild.")
    return vand


def prova_matning():
    import mediapipe
    from mediapipe.tasks.python import vision

    matris = prova_bilden()
    # Först här läses programbiblioteket som behöver libEGL och libGLES.
    bild = mediapipe.Image(image_format=mediapipe.ImageFormat.SRGB, data=matris)
    krav((bild.width, bild.height) == (64, 48), "mediapipe läste inte bilden.")
    krav(numpy.array_equal(bild.numpy_view(), matris), "mediapipe ändrade bilden.")
    krav(callable(vision.FaceLandmarker.create_from_options), "mediapipe saknar ansiktsmätningen.")


def prova_rigg():
    from scipy.optimize import minimize
    from scipy.sparse import csc_matrix
    from scipy.sparse.linalg import spsolve
    from scipy.spatial import cKDTree

    prova_bilden()
    _, plats = cKDTree(numpy.eye(3)).query([0.1, 0.9, 0.1])
    krav(plats == 1, "cKDTree hittade fel punkt.")
    krav(numpy.allclose(spsolve(csc_matrix(numpy.diag([2.0, 4.0])), numpy.array([2.0, 8.0])), [1, 2]), "spsolve räknade fel.")
    krav(numpy.allclose(minimize(lambda x: ((x - 3) ** 2).sum(), numpy.zeros(2)).x, 3, atol=1e-3), "minimize hittade inte botten.")


{"matning": prova_matning, "rigg": prova_rigg}[sys.argv[1]]()
paket = [{"namn": ett.metadata["Name"], "version": ett.version} for ett in metadata.distributions()]
print("\nSVAR " + json.dumps({"python": sys.version.split()[0], "paket": paket}), flush=True)
