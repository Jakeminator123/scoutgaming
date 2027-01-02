# Tummens vikter mot hand och underarm, på påhittade punkter.
# Speglad ur games (tester/test_tumvikt.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import unittest

import numpy as np

from bygge.grundperson.avatar_digit_deformation import avgransa_tumme, stabilize_palm


def rigg(vrid):
    leder = {}
    for sida, tecken in (("Left", 1), ("Right", -1)):
        hand = sida + "Hand"
        x = tecken * .4
        leder[sida + "ForeArm"] = [x, 0, -.27]
        if vrid:
            leder[sida + "ForeArmTwist1"] = [x, 0, -.18]
            leder[sida + "ForeArmTwist2"] = [x, 0, -.09]
        leder[hand] = [x, 0, 0]
        for nr in (1, 2, 3):
            leder[hand + "Thumb" + str(nr)] = [x + tecken * .02 * nr, 0, .02 * nr]
            for finger in ("Index", "Middle", "Ring", "Pinky"):
                leder[hand + finger + str(nr)] = [x, 0, .06 + .03 * nr]
    return list(leder), np.array(list(leder.values()))


class Tumvikt(unittest.TestCase):
    def test_manschett_overgang_och_tumrorelse(self):
        namn, leder = rigg(True)
        xyz = np.array([[.44, 0, z] for z in (-.008, 0, .015, .04, .06)])
        led = [namn.index("Left" + n) for n in ("HandThumb1", "Hand", "HandThumb2", "ForeArmTwist2")]
        j = np.tile(np.array(led, np.uint16), (len(xyz), 1))
        w = np.tile(np.array([.72, .15, .03, .10], np.float32), (len(xyz), 1))
        kopior = [v.copy() for v in (xyz, leder, j, w)]
        nya, vikter, antal = avgransa_tumme(xyz, namn, leder, j, w)
        self.assertEqual(antal, {"Left": 3, "Right": 0})
        for v, kopia in zip((xyz, leder, j, w), kopior):
            np.testing.assert_array_equal(v, kopia)
        np.testing.assert_array_equal(nya, j)
        np.testing.assert_array_equal(vikter[3:], w[3:])
        np.testing.assert_allclose(vikter[:3], [[0, .6, 0, .4], [0, .6, 0, .4], [.48, .3, .02, .2]])
        np.testing.assert_allclose(vikter.sum(axis=1), 1, atol=2e-7)
        delta = xyz - leder[led[0]]
        flytt = np.column_stack((delta[:, 2], delta[:, 1], -delta[:, 0])) - delta
        rorelse = flytt * vikter[:, [0, 2]].sum(axis=1)[:, None]
        np.testing.assert_array_equal(rorelse[:2], 0)
        np.testing.assert_allclose(rorelse[-1], flytt[-1] * .75)
        self.assertGreater(np.linalg.norm(rorelse[-1]), .02)
        _, igen, antal = avgransa_tumme(xyz, namn, leder, nya, vikter)
        np.testing.assert_array_equal(igen, vikter)
        self.assertEqual(sum(antal.values()), 0)

    def test_svag_vridvikt_vid_tumroten_forstoras_inte_till_en_skarv(self):
        namn, leder = rigg(True)
        xyz = np.array([[.44, 0, .012], [.441, 0, .013], [.44, 0, -.005]])
        j = np.array([[namn.index('LeftHandThumb1'), namn.index('LeftHandThumb2'),
                       namn.index('LeftHand'), namn.index('LeftForeArmTwist2')]] * 3, np.uint16)
        w = np.array([[.81, .17, .011, .009], [.81, .17, .02, 0], [.75, .05, .12, .08]], np.float32)
        nya, v, _ = avgransa_tumme(xyz, namn, leder, j, w)
        np.testing.assert_array_equal(nya, j)
        self.assertLess(abs(v[0, 3] - v[1, 3]), .04)
        np.testing.assert_allclose(v[2], [0, 0, .6, .4], atol=1e-7)
        np.testing.assert_allclose(v.sum(1), 1, atol=2e-7)

    def test_spegel_skala_och_utanfor_armens_zon(self):
        namn, leder = rigg(True)
        xyz = np.array([[-.44, 0, -.04], [-.44, .2, -.04], [-.44, 0, -.35], [-.44, 0, .02]])
        led = [namn.index("Right" + n) for n in ("HandThumb3", "ForeArmTwist1", "ForeArmTwist2", "HandIndex1")]
        j = np.tile(np.array(led, np.uint16), (len(xyz), 1))
        w = np.tile([.1, .2, .6, .1], (len(xyz), 1))
        for skala in (.3, 2.5):
            def flytta(p):
                return p[:, [2, 0, 1]] * skala + [2, 3, -1]
            nya, vikter, antal = avgransa_tumme(flytta(xyz), namn, flytta(leder), j, w)
            self.assertEqual(antal, {"Left": 0, "Right": 1})
            np.testing.assert_array_equal(nya, j)
            np.testing.assert_array_equal(vikter[1:], w[1:])
            np.testing.assert_allclose(vikter[0], [0, .225, .675, .1])

    def test_nybindning_och_fyra_upptagna_platser(self):
        for vrid in (False, True):
            namn, leder = rigg(vrid)
            xyz = np.array([[.44, 0, -.008], [.44, 0, -.008]])
            tumme = namn.index("LeftHandThumb1")
            arm = namn.index("LeftForeArmTwist2" if vrid else "LeftForeArm")
            hand = namn.index("LeftHand")
            andra = [namn.index("LeftHand" + f + "1") for f in ("Index", "Middle", "Ring")]
            j = np.array([[tumme, arm, hand, hand], [tumme, *andra]], np.uint16)
            w = np.array([[.75, .1, .15, 0], [.7, .1, .1, .1]], np.float32)
            nya, vikter, antal = avgransa_tumme(xyz, namn, leder, j, w)
            self.assertEqual(antal["Left"], 2)
            np.testing.assert_allclose(vikter[0], [0, .4, .6, 0])
            self.assertEqual(nya[1, 0], arm)
            np.testing.assert_array_equal(nya[1, 1:], j[1, 1:])
            np.testing.assert_array_equal(vikter[1], w[1])
            if not vrid:
                bygd, resultat, statistik = stabilize_palm(xyz[:1], namn, leder, j[:1], w[:1])
                np.testing.assert_array_equal(bygd, nya[:1])
                np.testing.assert_array_equal(resultat, vikter[:1])
                self.assertEqual(statistik, {"Left": 1, "Right": 0})
