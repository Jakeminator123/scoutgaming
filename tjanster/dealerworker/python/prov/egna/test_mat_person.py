# Vår egen ordning i mat_person.py, med en påhittad mätare på ett ritat färgfält: att en lång film får ta hela stegets tid, och
# att ett fel på datorn stannar steget i stället för att se ut som en trasig fil. korprov.py kör det i mätningens Python.
import errno
import subprocess
import sys
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "matning"))
import mat_person
from matning import matning, serie, video
from provkallor import tre_kallor


class Klocka:
    """Går bara när provet säger till, så svaret beror inte på datorns last."""

    igang = []

    def __init__(self, tid, gor):
        self.kvar, self.gor = tid, gor

    def start(self):
        self.igang.append(self)

    def cancel(self):
        self.igang.remove(self)

    @classmethod
    def ga(cls, tid):
        for klocka in cls.igang:
            klocka.kvar -= tid
            if klocka.kvar <= 0:
                klocka.gor()


class Ordningen(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.mapp = Path(temp.name)
        _, (_, self.film, _), (_, self.foto, _) = tre_kallor(self.mapp / "kallor")

    def mat(self, detektor=lambda bgr: dict(ansikten=1)):
        with patch.object(matning, "motor", lambda: nullcontext((dict(sha256="prov"), lambda bgr: matning.mat_bild(bgr, detektor)))):
            return mat_person.mat_filerna([self.film, self.foto], Path(tempfile.mkdtemp(dir=self.mapp)))[1:]

    def test_en_film_far_ta_hela_stegets_tid(self):
        def langsam(bgr):
            Klocka.ga(599)  # tre bilder tar strax under stegets 30 minuter
            return dict(ansikten=1)

        with patch.object(video, "Timer", Klocka, create=True), patch.object(subprocess, "run", wraps=subprocess.run) as run:
            kallor, olasta = self.mat(langsam)
        self.assertEqual(([(k["fil"], k["bilder"]) for k in kallor.values()], olasta), ([("film.avi", 3), ("foto.png", 1)], []))
        tider = [kall.kwargs.get("timeout") for kall in run.call_args_list if "ffprobe" in kall.args[0][0]]
        self.assertEqual(tider, [None])

    def test_ett_fel_pa_datorn_stannar_steget(self):
        for mal, namn, fel in [
            (serie.shutil, "copyfile", OSError(errno.ENOSPC, "fullt")),
            (serie.kallor, "las", MemoryError()),
            (serie.video, "undersok", subprocess.TimeoutExpired("ffprobe", 1)),
        ]:
            with self.subTest(namn), patch.object(mal, namn, side_effect=fel), self.assertRaises(type(fel)):
                self.mat()

    def test_ett_fel_i_mataren_ar_inte_filens(self):
        def trasig(bgr):
            raise ValueError("påhittat")

        with self.assertRaises(mat_person.Matfel):
            self.mat(trasig)


if __name__ == "__main__":
    unittest.main()
