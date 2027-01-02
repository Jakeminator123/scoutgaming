# Läsningen av film och av kamerans lista.
# Speglad ur games (tester/test_serie.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
from pathlib import Path
import tempfile
import unittest

import cv2
import numpy as np

from matning import video
from matning.filer import filhash, objekt, spara, sha
from matning.person import kontroll
from matning.serie import serie, aterlas, aterlas_flera, _vridning
from provkallor import tre_kallor


class Serie(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.hem = Path(temp.name)
        self.rot = self.hem / "kallor"
        self.camera, self.avi, self.foto = [k[1] for k in tre_kallor(self.rot)]
        self.man = self.rot / "manifest.json"
        self.m = objekt(self.man.read_bytes())

    def test_tid_avvisar_bakat_och_saknad(self):
        tal = [0, 0.12, 0.08, 0.10, 0.12, "NaN", None, 0.16, 0.17]
        self.assertEqual(
            list(video.tider([{"pts_time": t} for t in tal])),
            [0, 0.12, None, None, None, None, None, 0.16, 0.17],
        )

    def test_osaker_hdr_och_rotationsfel(self):
        for v in [
            dict(color_transfer="smpte2084"),
            dict(color_transfer="arib-std-b67"),
            dict(side_data_list=[dict(rotation=63)]),
        ]:
            with self.assertRaises(ValueError):
                video.profil(dict(v, width=5, height=6))

    def test_aktiv_och_ersatt_film(self):
        a = dict(id="a", fil="a.avi", steg="vridning", sha256="gammal")
        b = dict(id="b", fil="b.avi", steg="vridning", sha256="ny")
        for rader in ([a, b], [b, a]):
            m = dict(bilder=[], filmer=rader, steg=[dict(id="vridning", poster=["b"])])
            self.assertEqual(_vridning(m)["id"], "b")
            with self.assertRaises(ValueError):
                _vridning(dict(m, steg=[]))
            with self.assertRaises(ValueError):
                _vridning(dict(m, filmer=[dict(a, ersatt=True, sha256="ny"), b]))

    def test_gammal_vridning_raknas_inte_med(self):
        self.m["filmer"] = [
            dict(fil="saknas.avi", steg="vridning", ersatt=True, sha256="annan"),
            dict(fil=self.avi.name, id="val", steg="vridning", sha256=filhash(self.avi)),
        ]
        self.m["steg"].append(dict(id="vridning", poster=["val"]))
        self.m["bilder"].append(dict(fil="gammal.jpg", steg="rakt_fram", ersatt=True, sha256="gammal"))
        spara(self.man, self.m)
        serie("p", "v1", kamera=self.rot, hem=self.hem)
        s = kontroll(self.hem / "p" / "v1")["serie"]
        self.assertEqual(s["antal"], 4)
        self.assertEqual(len(s["undantag"]), 1)
        self.assertEqual(s["kallor"][-1]["avkodning"]["antal"], 3)

    def test_trasig_film_skapar_ingen_version(self):
        self.avi.write_bytes(b"fel")
        with self.assertRaises(ValueError):
            serie("p", "v1", filmer=[self.avi], hem=self.hem)
        self.assertFalse((self.hem / "p" / "v1").exists())

    def test_ersatta_filmens_avtryck_saknas(self):
        from matning.serie import _session

        gammal = self.rot / "gammal.avi"
        gammal.write_bytes(self.avi.read_bytes())
        self.m["filmer"] = [
            dict(fil=gammal.name, steg="vridning", ersatt=True),
            dict(fil=self.avi.name, id="val", steg="vridning", sha256=filhash(self.avi)),
        ]
        spara(self.man, self.m)
        with self.assertRaisesRegex(ValueError, "ersatt vridning"):
            list(_session(self.rot))
