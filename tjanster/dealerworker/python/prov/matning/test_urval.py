# Urvalet, på påhittade mått.
# Speglad ur games (tester/test_personbygge.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from contextlib import contextmanager
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

from matning import urval, serie
from matning.filer import sha, spara
from matning.person import ny, kontroll, katalog, STEG
from matning.paket import VINKLAR


def post(n, vinkel=0, glipa=0.007, *, kallid="k001", nyckel=None):
    v = min(VINKLAR, key=lambda x: abs(VINKLAR[x] - vinkel))
    matt = dict(
        yaw=vinkel,
        pitch=0,
        roll=0,
        skarpa=200,
        lappglipa=glipa,
        blink=0.10,
        kak=0.01,
        ansiktshojd_px=410,
        leende=0,
        ljus=dict(medel=130, sidoskillnad=0, andel_utfratt=0),
    )
    return dict(
        kalla=kallid,
        ruta=n,
        tid_s=n / 30,
        resultat=dict(
            portratt=matt,
            bild={"bgr_sha256": nyckel or str(n)},
            beslut=dict(narmast=v, status="granska", skal=["bakgrund"]),
        ),
    )


class Kvalitet(unittest.TestCase):
    def test_samma_fem_original_och_lokala_miner_oavsett_ingang(self):
        for typ in ("kamera", "film", "foton"):
            with self.subTest(typ=typ):
                rader = [post(i, v) for i, v in enumerate(VINKLAR.values(), 1)]
                liten = post(6)
                liten["resultat"]["portratt"]["ansiktshojd_px"] = 220
                rader.append(liten)
                for n, (steg, gap, kak) in enumerate((
                    ("mimik_leende", .004, .02), ("mimik_leende_tander", .09, .2),
                    ("mimik_oppen_mun", .19, .65),
                ), 7):
                    r = post(n, glipa=gap)
                    m = r["resultat"]["portratt"]
                    m.update(ansikten=1, leende=.8, kak=kak, observerat=[
                        "mimik_leende_tander" if n == 9 else steg])
                    r["resultat"]["beslut"] = serie.matning.beslut(m)
                    if typ == "kamera":
                        r["referens"] = steg
                    rader.append(r)
                if typ != "film":
                    for r in rader:
                        r["tid_s"] = None
                u = urval.rangordna([("v", typ, r) for r in rader])
                self.assertEqual(u["forslag"], {k: f"v/k001/{i}" for i, k in enumerate(VINKLAR, 1)})
                self.assertEqual(u["referenser"], {
                    "mimik_leende": "v/k001/7", "mimik_leende_tander": "v/k001/8", "mimik_oppen_mun": "v/k001/9"})
                self.assertEqual(u["reserver"]["rakt-fram"], [] if typ == "film" else ["v/k001/6"])

    def test_oskarp_nick_blir_inte_blick_ned(self):
        r = post(20)
        m = r["resultat"]["portratt"]
        m.update(ansikten=1, skarpa=20, blickmatt={"ner": .80}, observerat=["blick_ner"])
        def val():
            return urval.rangordna([("v", "film", post(1)), ("v", "film", r)])["referenser"]
        self.assertNotIn("blick_ner", val())
        m["skarpa"] = 200
        self.assertEqual(val()["blick_ner"], "v/k001/20")
        m["lappglipa"] = .04
        self.assertNotIn("blick_ner", val())

    def test_sankt_haka_halls_utanfor_nya_portratt_och_reserver(self):
        for typ in ("film", "foton", "kamera"):
            for pitch in (-12, -13, -15):
                with self.subTest(typ=typ, pitch=pitch):
                    r = post(1)
                    m = r["resultat"]["portratt"]
                    m.update(ansikten=1, pitch=pitch)
                    r["resultat"]["beslut"] = serie.matning.beslut(m)
                    rad = ("v", typ, r)
                    kandidat = "v/k001/1"
                    u = urval.rangordna([rad])
                    self.assertFalse(u["forslag"])
                    self.assertEqual(u["referenser"], {"huvud_ner": kandidat})
                    u = urval.rangordna([rad, ("v", typ, post(2, kallid="k002"))])
                    self.assertEqual(u["forslag"]["rakt-fram"], "v/k002/2")
                    self.assertNotIn(kandidat, u["reserver"]["rakt-fram"])
                    self.assertEqual(u["referenser"], {"huvud_ner": kandidat})
                    gammalt = {"rakt-fram": kandidat}
                    self.assertEqual(urval.rangordna([rad], gammalt)["val"], gammalt)

    def test_blick_skild_fran_huvudvinkel_och_blinkning(self):
        m = post(1)["resultat"]["portratt"]
        m.update(ansikten=1, blickmatt={"ner": .78}, observerat=["blick_ner"])
        self.assertEqual(urval.referens(m), "blick_ner")
        self.assertEqual(urval.referens(dict(m, pitch=-19)), "huvud_ner")
        self.assertIsNone(urval.referens(dict(m, pitch=18)))
        self.assertIsNone(urval.referens(dict(m, ansikten=2)))
        self.assertIsNone(urval.referens(dict(m, blink=.8)))
        self.assertIsNone(urval.referens(dict(m, skarpa=3)))
        self.assertIsNone(urval.referens(dict(m, blickmatt={"ner": .2})))
        self.assertEqual(urval.referens(dict(m, blink=.9, observerat=["mimik_slutna_ogon"])), "mimik_slutna_ogon")
        self.assertEqual(urval.referens(dict(m, observerat=["mimik_oppen_mun"])), "mimik_oppen_mun")

    def test_blick_kraver_verkligt_underlag_vid_alla_tre_ingangar(self):
        for typ in ("kamera", "film", "foton"):
            p = post(1)
            p["resultat"]["portratt"].update(ansikten=1, blickmatt={"upp": .65}, observerat=["blick_upp"])
            p["resultat"]["beslut"] = dict(status="omtag", skal=["blick"])
            def prov(**extra):
                return urval.rangordna([("v", typ, dict(p, **extra))])
            self.assertEqual(prov()["referenser"], {"blick_upp": "v/k001/1"})
            self.assertFalse(prov()["forslag"])
            self.assertFalse(prov(syntetiskt=True)["referenser"])
            self.assertFalse(prov(referens="blick_ner")["referenser"])

    def test_kamera_med_tackande_alfakanal_bevarar_bildpunkter(self):
        from io import BytesIO
        from matning.filer import las_bild
        bild = Image.new("RGBA", (16, 16), (12, 72, 131, 255))
        def png():
            buf = BytesIO()
            bild.save(buf, format="PNG")
            return buf.getvalue()
        self.assertEqual(las_bild(png())[0].getpixel((4, 8)), (12, 72, 131))
        bild.putpixel((4, 8), (12, 72, 131, 254))
        with self.assertRaisesRegex(ValueError, "ogenomskinlig"):
            las_bild(png())

    def test_portratt_visar_tre_separata_vinklar(self):
        bild = post(1, -25)
        bild["resultat"]["portratt"].update(pitch=7.6, roll=-0.83)
        rad, = urval.rangordna([("v", "film", bild)])["rader"]
        self.assertEqual((rad["yaw"], rad["pitch"], rad["roll"]), (-25, 7.6, -0.83))

    def test_vila_forran_exakt_vinkel(self):
        rader = [post(i, 1.3) for i in range(1, 16)] + [post(16, 0, 0.032)]
        resultat = urval.rangordna([("v", "film", r) for r in rader])
        self.assertNotEqual(resultat["forslag"]["rakt-fram"], "v/k001/16")
        self.assertGreater(resultat["vila"]["antal"], 10)
        self.assertGreater(resultat["rader"][-1]["delar"]["stabilitet"], 0)

    def test_foton_blir_inte_grannrutor(self):
        rader = [("v", "foton", post(i, 0, 0.009, kallid=f"k{i}")) for i in range(1, 5)]
        rader.append(("v2", "kamera", post(1, 0, 0.007)))
        u = urval.rangordna(rader)
        self.assertTrue(all(x["grannar"] == 0 for x in u["rader"]))
        self.assertEqual(len(u["reserver"]["rakt-fram"]), 2)

    def test_skyddar_val_och_vinkelavstand(self):
        rader = [("v", "film", post(i, a)) for i, a in enumerate((0, 2, 34, 36, 45), 1)]
        u = urval.rangordna(rader, {"rakt-fram": "v/k001/2", "hoger-25": "v/k001/3"})
        self.assertNotIn("rakt-fram", u["forslag"])
        self.assertEqual(u["forslag"]["hoger-45"], "v/k001/5")
        with self.assertRaises(ValueError):
            urval.rangordna(rader, {"hoger-25": "v/k001/3", "hoger-45": "v/k001/4"})
        with self.assertRaises(ValueError):
            urval.rangordna(rader, {"overkropp": "v/k001/2", "rakt-fram": "v/k001/2"})

    def test_ogonpar_och_ljus(self):
        a, b = post(1), post(2)
        a["resultat"]["portratt"].update(ogon_skillnad=0.44)
        a["resultat"]["portratt"]["ljus"]["sidoskillnad"] = 0.2
        u = urval.rangordna([("v", "foton", x) for x in (a, b)])
        self.assertEqual(u["forslag"]["rakt-fram"], "v/k001/2")
