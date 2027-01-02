# Bilder och filmer av den påhittade dockan, för provet av mätningen:
#   python -I -B pahittade_bilder.py <dockan, .glb> <mapp>
#
# Dockan är gjord ur formler av pahittad_docka.py, så ingen person ligger bakom bilderna. Huvudet vrids i kända vinklar, och
# minerna är dockans egna former. Körs i byggets Python, efter att kedjan har byggt dockan. Svaret är en rad JSON.
import io
import json
import struct
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bygge" / "miner"))
from glbfil import Glb
from raster import Vy, farglagg, rasterisera

SIDA = 720
HUVUDET = 1.40  # meter över golvet: bara det ritas
NACKEN = np.array([0, 1.60, 0])
BAKGRUND = (150, 154, 158)
# Dockans vridning i grader, prövad fram så att mätningen läser vinkeln i namnet: den ger ungefär tre fjärdedelar av vridningen.
# Vänster är personens egen vänstra sida.
VINKLAR = {"rakt-fram": 0, "vanster-25": 33, "hoger-25": -33, "vanster-45": 50, "hoger-45": -52}
# Mätningen läser dockans ögon i vila som en aning uppåt, så de sänks i alla bilder utom den där hon tittar upp.
VILA = dict(eyeLookDownLeft=1, eyeLookDownRight=1)
MINER = {
    "oppen-mun": dict(VILA, jawOpen=.7),
    "leende": dict(VILA, mouthSmileLeft=1, mouthSmileRight=1),
    "blick-upp": dict(eyeLookUpLeft=1, eyeLookUpRight=1),
}


def las_dockan(fil):
    glb = Glb(fil)
    mesh = glb.j["meshes"][0]
    delar = []
    for yta in mesh["primitives"]:
        falt, material = yta["attributes"], glb.j["materials"][yta["material"]]
        bild = glb.j["textures"][material["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
        textur = np.asarray(Image.open(io.BytesIO(glb.bild(bild))).convert("RGB"))
        punkter, trianglar = glb.las(falt["POSITION"]).astype(float), glb.las(yta["indices"]).reshape(-1, 3)
        delar.append((punkter, trianglar[punkter[trianglar][:, :, 1].min(1) > HUVUDET], glb.las(falt["TEXCOORD_0"]), textur, yta["targets"]))
    return glb, mesh["extras"]["targetNames"], delar


def rita(dockan, grader=0, **former):
    glb, namn, delar = dockan
    c, s = np.cos(np.radians(grader)), np.sin(np.radians(grader))
    vridning = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    vy, bild, djup = Vy(0, 1.62, 0.34, SIDA), None, None
    for punkter, trianglar, uv, textur, mal in delar:
        plats = punkter + sum(styrka * glb.las(mal[namn.index(form)]["POSITION"]) for form, styrka in former.items())
        nummer, vikter, z = rasterisera((plats - NACKEN) @ vridning.T + NACKEN, trianglar, vy, True)
        farg = farglagg(nummer, vikter, trianglar, uv, textur, BAKGRUND)
        if bild is None:
            bild, djup = farg, z
        else:
            framst = z > djup
            bild[framst], djup = farg[framst], np.maximum(z, djup)
    return bild


def ffmpeg(*argument, data=None):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, argument)], input=data, check=True, timeout=120)


def fel_exif():
    """Uppgifter om en liggande bild, med upplösningen som text i stället för tal. Pillow stannar när bilden ska vridas."""
    return (b"Exif\0\0" + struct.pack("<2sHIH", b"II", 42, 8, 2) + struct.pack("<HHIHH", 274, 3, 1, 6, 0)
            + struct.pack("<HHI4s", 282, 2, 4, b"fel\0") + struct.pack("<I", 0))


def film(bilder, fil, *val):
    """Varje bild i en femtedels sekund, tio bilder i sekunden."""
    hojd, bredd = bilder[0].shape[:2]
    ffmpeg("-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{bredd}x{hojd}", "-r", 10, "-i", "pipe:0", *val, fil,
           data=b"".join(bild.tobytes() for bild in bilder for _ in range(2)))


def main(docka, ut):
    ut.mkdir(parents=True)
    dockan = las_dockan(docka)
    bilder = {namn: rita(dockan, grader, **VILA) for namn, grader in VINKLAR.items()}
    Image.fromarray(bilder["rakt-fram"]).save(ut / "rakt-fram.png")
    for namn, former in MINER.items():
        bild = Image.fromarray(rita(dockan, **former))
        if namn == "leende":
            # Som en del telefoner sparar ett foto: en mindre bild till i samma jpg.
            bild.save(ut / f"{namn}.jpg", "MPO", quality=95, save_all=True, append_images=[bild.resize((SIDA // 2, SIDA // 2))])
        else:
            bild.save(ut / f"{namn}.png")
    # Samma bild en gång till, men oskarp: den ska inte bli den bästa.
    Image.fromarray(cv2.GaussianBlur(bilder["rakt-fram"], (0, 0), 2.5)).save(ut / "oskarp.png")
    # En bild med två ansikten, en utan, och två filer som inte går att läsa.
    Image.fromarray(np.hstack([bilder["rakt-fram"]] * 2)).save(ut / "tva-ansikten.png")
    Image.fromarray(np.tile(np.linspace(60, 190, SIDA).astype(np.uint8)[:, None, None], (1, SIDA, 3))).save(ut / "tom-vagg.png")
    (ut / "trasig.jpg").write_bytes(b"inte en bild")
    Image.fromarray(bilder["rakt-fram"]).save(ut / "fel-exif.jpg", exif=fel_exif())
    # En vanlig film, och en som en telefon gör den: liggande med en uppgift om vridningen, och i HLG.
    film([bilder["vanster-25"], bilder["vanster-45"]], ut / "film.mp4", "-c:v", "libx264", "-crf", 12, "-pix_fmt", "yuv420p")
    liggande = ut / "liggande.mp4"
    film([np.rot90(bilder[namn]).copy() for namn in ("hoger-25", "hoger-45")], liggande, "-c:v", "libx264", "-crf", 12, "-vf",
         "zscale=transferin=iec61966-2-1:primariesin=bt709:matrixin=gbr:transfer=arib-std-b67:primaries=bt2020:matrix=2020_ncl:range=tv:npl=203,format=yuv420p10le",
         "-color_trc", "arib-std-b67", "-color_primaries", "bt2020", "-colorspace", "bt2020nc")
    ffmpeg("-display_rotation", -90, "-i", liggande, "-c", "copy", ut / "telefon.mov")
    liggande.unlink()
    print(json.dumps(sorted(fil.name for fil in ut.iterdir())))


if __name__ == "__main__":
    main(*(Path(del_) for del_ in sys.argv[1:3]))
