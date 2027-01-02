# Mätningen av en bild, med påhittade punkter efter igenkänningen.
# Speglad ur games (tester/test_matning.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import tempfile
from types import SimpleNamespace as S
import unittest
from unittest.mock import patch, MagicMock

import cv2
import numpy as np
from PIL import Image

from matning import kallor, matning
from matning.filer import objekt, spara
from matning.person import kontroll
from provkallor import monster, tre_kallor


class Matning(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.rot = Path(tmp.name)
        self.kallor = tre_kallor(self.rot / "kallor")

    def test_samma_ansiktspunkter_simulerade(self):
        from mediapipe.tasks.python import vision

        punkter = [S(x=0.5, y=0.5) for _ in range(478)]
        punkter[168], punkter[152] = S(x=0.5, y=0.15), S(x=0.5, y=0.85)
        punkter[10], punkter[300] = S(x=0.25, y=0.35), S(x=0.75, y=0.45)
        blend = [
            "eyeBlink",
            "mouthSmile",
            "eyeLookUp",
            "eyeLookDown",
            "eyeLookIn",
            "eyeLookOut",
            "browOuterUp",
        ]
        namn = [b + s for b in blend for s in ("Left", "Right")] + ["jawOpen", "browInnerUp"]
        ans = S(
            face_landmarks=[punkter],
            facial_transformation_matrixes=[np.eye(4)],
            face_blendshapes=[[S(category_name=n, score=0.01) for n in namn]],
        )
        fake = MagicMock()
        fake.__enter__.return_value.detect.return_value = ans
        pose = MagicMock()
        pose.__enter__.return_value.detect.return_value = S(
            pose_landmarks=[], pose_world_landmarks=[], segmentation_masks=[]
        )
        with (
            patch.object(vision.FaceLandmarker, "create_from_options", return_value=fake),
            patch.object(vision.PoseLandmarker, "create_from_options", return_value=pose),
            matning.motor() as (_, detektor),
        ):
            result = [detektor(kallor.las(*k).pixlar) for k in self.kallor]
        self.assertEqual(result[0], result[1])
        self.assertEqual(result[0], result[2])
        r = result[0]["portratt"]
        self.assertEqual(r["ansikten"], 1)
        self.assertEqual(r["ansiktshojd_px"], 252)
        self.assertEqual(r["yaw"], 0)
        self.assertIsNone(r["bakgrund"])
        self.assertIn("ljus", r)
        self.assertGreater(r["skarpa"], 0)
        self.assertNotEqual(result[0]["beslut"]["status"], "kandidat")

    def test_positiv_kandidat_och_avslag(self):
        m = dict(
            ansikten=1,
            kroppar=1,
            ansiktshojd_px=280,
            skarpa=80,
            yaw=0,
            pitch=0,
            roll=0,
            blink=0.01,
            leende=0.02,
            kak=0.01,
            bryn=0.01,
            kantavstand=0.12,
            lappglipa=0.01,
            ljus=dict(medel=125, andel_utfratt=0, sidoskillnad=0),
            bakgrund=dict(spridning=4),
            kontur=dict(spridning=5),
            blickmatt={s: 0.03 for s in ("upp", "ner", "vanster", "hoger")},
        )
        self.assertEqual(matning.beslut(m)["status"], "kandidat")
        self.assertEqual(matning.beslut(dict(m, bakgrund=None))["status"], "granska")
        self.assertEqual(matning.beslut(dict(m, yaw=-44))["narmast"], "vanster-45")
        for fel in [
            dict(roll=25),
            dict(ansikten=2),
            dict(kroppar=2),
            dict(blink=0.8),
            dict(ljus=dict(medel=54)),
            dict(ansiktshojd_px=199.9),
        ]:
            self.assertEqual(matning.beslut(dict(m, skarpa=500, **fel))["status"], "omtag")

    def test_ratt_ruta(self):
        _, f, _ = self.kallor[1]
        for i in [1, 2, 3]:
            b = kallor.las("film", f, i)
            self.assertEqual(np.array_equal(b.pixlar, monster()), i == 2)
            self.assertEqual(b.kalla["ruta"], i)
        for i in (0, 4, None):
            with self.assertRaises(ValueError):
                kallor.las("film", f, i)

    def test_kamera_med_ersatt_original(self):
        fil = self.rot / "kallor" / "manifest.json"
        m = objekt(fil.read_bytes())
        m["bilder"][0]["ersatt"] = True
        spara(fil, m)
        with self.assertRaisesRegex(ValueError, "ersatt"):
            kallor.las(*self.kallor[0])

    def test_png_gra16_och_orientering(self):
        p = self.rot / "gra.png"
        v = np.array([[54, 55, 215, 216], [0, 255, 1, 2]], dtype=np.uint16)
        Image.fromarray(v * 256 + 14).save(p)
        np.testing.assert_array_equal(kallor.foton(p).pixlar[:, :, 1], v)
        image = Image.fromarray(monster()[:, :, ::-1])
        e = image.getexif()
        e[274] = 6
        image.save(p, exif=e)
        np.testing.assert_array_equal(
            kallor.foton(p).pixlar, cv2.rotate(monster(), cv2.ROTATE_90_CLOCKWISE)
        )

    def test_jamfor_ser_varje_avvikelse(self):
        self.assertEqual(
            list(matning.jamfor({"x": {"a": 1, "b": None}}, {"x": {"a": 2}})), ["x.a", "x.b"]
        )
