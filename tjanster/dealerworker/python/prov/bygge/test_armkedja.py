# Skelettets geometri och hudens vikter, på påhittade rör.
# Speglad ur games (tester/test_armkedja.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import subprocess
import sys
import unittest


if __name__ != "__main__":
    from sys import executable as PYTHON

    class Armkalibrering(unittest.TestCase):
        def test_armkedjans_geometri_och_hudvikter(self):
            svar = subprocess.run(
                [PYTHON, "-B", "-I", str(Path(__file__).resolve())],
                capture_output=True,
                encoding="utf-8",
                errors="replace",
            )
            self.assertEqual(svar.returncode, 0, svar.stdout + svar.stderr)

else:
    import numpy as np

    motor = Path(__file__).resolve().parents[2] / "bygge" / "grundperson"
    sys.path[:0] = [str(motor / "rigg"), str(motor), str(motor.parent / "miner")]
    import armkedja as a
    import armbagsvikter
    from avatar_elbow import bandlangd
    import export
    import minfalt
    import rackvidd
    from glb import hierarchy

    def cylinder(x, hojd=1.0, radius=0.11):
        ring = np.linspace(0.0, 2 * np.pi, 81)
        y = np.linspace(-hojd / 2, hojd / 2, 41)
        pos = np.array([[x + radius * np.cos(t), v, radius * np.sin(t)] for v in y for t in ring])
        tri = []
        for i in range(len(y) - 1):
            for j in range(len(ring) - 1):
                k = i * len(ring) + j
                tri.extend([[k, k + 1, k + len(ring)], [k + 1, k + 1 + len(ring), k + len(ring)]])
        return pos, np.array(tri)

    class Geometri(unittest.TestCase):
        @staticmethod
        def halsmodell(kaklyft=0.0, haka=True):
            v = np.linspace(0, 2*np.pi, 40, endpoint=False)
            ringar = []
            for y, radie, fram in [(0, .2, .08), (.06, .14, .06), (.11, .055, .06),
                                   (.13+kaklyft, .055, .06), (.14+kaklyft, .057, .12 if haka else .06),
                                   (.20, .068, .13 if haka else .06), (.28, .085, .12), (.36, .01, .01)]:
                ringar.extend([[radie*np.cos(t), y, np.sin(t)*(fram if t<np.pi else .05)] for t in v])
            tri = []
            for i in range(len(ringar)-len(v)):
                j = i+1 if (i+1)%len(v) else i+1-len(v)
                tri.extend([[i, j, j+len(v)], [i, j+len(v), i+len(v)]])
            return np.array(ringar), np.array(tri), np.array([.17,0,0]), np.array([-.17,0,0])

        def test_hals_samma_regel_egen_kaklinje_och_skala(self):
            from hals import placera
            x, tri, a, b = self.halsmodell()
            n, h, k = placera(x, tri, a, b)
            self.assertTrue(.08 < n[1] < .11 < k["haka_y"] < h[1])
            flytt = np.array([.4,-1.7,.85])
            n2, h2, _ = placera(1.37*x+flytt, tri[::-1, ::-1], 1.37*a+flytt, 1.37*b+flytt)
            np.testing.assert_allclose([n2,h2], np.array([n,h])*1.37+flytt, atol=1e-8)
            n3, h3, _ = placera(*self.halsmodell(.02))
            self.assertAlmostEqual(n3[1], n[1], places=3)
            self.assertAlmostEqual(h3[1]-h[1], .02, places=3)
            self.assertIsNone(placera(*self.halsmodell(haka=False))[2]["haka_y"])
            with self.assertRaisesRegex(ValueError, "Halskalibrering"):
                placera(x, tri, b, a)
            with self.assertRaisesRegex(ValueError, "Halskalibrering"):
                placera(x, tri[:2], a, b)

        def test_hals_andrar_bara_tva_vridpunkter_och_deras_bindmatriser(self):
            from glb import Glb
            x, tri, v, h = self.halsmodell()
            namn = ["Chest", "Neck", "Head", "HeadTop_End", "LeftArm", "RightArm"]
            punkter = np.array([[0,-.1,0],[0,.05,0],[0,.18,.025],[.01,.36,.025],v,h])
            g = Glb.__new__(Glb)
            g.bin = bytearray()
            g.doc = dict(nodes=[], accessors=[], bufferViews=[])
            for i, p in enumerate(punkter):
                j = [None,0,1,2,0,0][i]
                g.doc["nodes"].append(dict(name=namn[i],translation=(p if j is None else p-punkter[j]).tolist()))
                if j is not None:
                    g.doc["nodes"][j].setdefault("children",[]).append(i)
            bind = np.tile(np.eye(4),(6,1,1))
            bind[:,3,:3] = -punkter
            ibm = g.accessor(bind, "MAT4")
            g.doc["skins"] = [dict(joints=list(range(6)),inverseBindMatrices=ibm,extras={"personLeder":{}})]
            g.doc["meshes"] = [dict(primitives=[dict(attributes={"POSITION":g.accessor(x,"VEC3")},
                                                       indices=g.accessor(tri,"SCALAR",5125))])]
            for _ in range(2):
                k = export.kalibrera_hals(g)
                w = np.array(export.rigg(g)[4])
                nytt = punkter.copy()
                nytt[1:3] = [k["Neck"],k["Head"]]
                np.testing.assert_allclose(w[:,:3,3],nytt,atol=1e-7)
                np.testing.assert_allclose(w @ g.read(ibm).reshape(-1,4,4).transpose(0,2,1),
                                           np.tile(np.eye(4),(6,1,1)),atol=1e-7)
            g.doc["animations"] = [dict(channels=[dict(target=dict(node=2,path="rotation"))])]
            with self.assertRaisesRegex(ValueError, "rörelser"):
                export.kalibrera_hals(g)

        def test_blickprov_ar_ett_separat_formklipp_utan_kroppskanaler(self):
            from glb import Glb
            g = Glb.__new__(Glb)
            g.bin = bytearray()
            g.doc = dict(nodes=[{}, {"mesh": 0}], bufferViews=[], accessors=[],
                         asset=dict(extras=dict(munBlick=dict(drivning=dict(
                             ogon={s: {"stangt_vid": .88} for s in a.SIDOR})))))
            former = ["jawOpen", "mouthSmileLeft"] + [n+s for n in ("eyeLookDown", "eyeLookUp", "eyeBlink")
                                                     for s in a.SIDOR]
            mesh = {"extras": {"targetNames": former}}
            export.blickprov(g, mesh)
            klipp, = g.doc["animations"]
            self.assertTrue(klipp["extras"]["syntetiskt"])
            self.assertEqual(klipp["channels"][0]["target"], {"node": 1, "path": "weights"})
            kurva, = klipp["samplers"]
            sek = g.read(kurva["input"]).ravel()
            vikt = g.read(kurva["output"]).reshape(len(sek), len(former))
            self.assertTrue(np.all(np.diff(sek)>0))
            self.assertFalse(vikt[[0, -1]].any())
            self.assertFalse(vikt[:, 1].any())
            self.assertAlmostEqual(float(vikt[:, -1].max()), .88)
            self.assertFalse((vikt[:, 2]*vikt[:, 4]).any())
            self.assertTrue((vikt[:, 2:].max(axis=0)>0).all())

        def test_nasskuggan_foljer_bara_sakra_punkter_i_ansiktet(self):
            import mun_blick
            l = np.full((478, 3), np.nan)
            l[2] = [0,0,0]
            l[98] = [-16,2,0]
            l[99] = l[60] = [-8,2,0]
            pos = np.array([[-8,2,0],[-8,2,-10],[0,2,0],[8,2,0]])
            np.testing.assert_allclose(mun_blick.nasskugga(pos,l,1),[.68,1,1,1])
            self.assertEqual(mun_blick.formglipa({"oppen_mun":{"glipa_per_jawOpen":.7}}),.4)
            self.assertEqual(mun_blick.formglipa({"oppen_mun":{"glipa_per_jawOpen":.3}}),.3)

        def test_backenpunkt_utgar_fran_hoftbredd(self):
            v, h = np.array([.11, .0, .02]), np.array([-.11, .0, .02])
            rygg = np.array([.0, .19, .02])
            p = export.backenpunkt(v, h, rygg)
            np.testing.assert_allclose(p, [0, .049304 * .22 / .22046, .02])
            np.testing.assert_allclose(export.backenpunkt(v*2,h*2,rygg*2), p*2)
            self.assertLess(export.backenpunkt(v,h,rygg/3)[1], .03)
            with self.assertRaises(ValueError):
                export.backenpunkt(h,v,rygg)

        def test_kakens_lokala_rattning_haller_lappar_och_vila_fasta(self):
            p = np.array([[0., 0, 0], [.01, 0, 0], [.004, .0005, 0], [.005, -.01, 0]])
            t = np.array([[0,1,2],[0,3,1]])
            g = np.array([[0., -.004, 0],[0., -.004, 0],[0., -.005, 0],[0., 0, 0]])
            self.assertEqual(len(minfalt.vanda(p,t,g)), 1)
            ny = minfalt.ratta_yta(p,t,g,[0,1])
            self.assertFalse(len(minfalt.vanda(p,t,ny)))
            np.testing.assert_array_equal(ny[[0,1,3]],g[[0,1,3]])
            np.testing.assert_array_equal(minfalt.ratta_yta(p,t,g,[0,1,2]),g)

        def test_nyckelben_foljer_axeln_och_stannar_under_halsen(self):
            axel = np.array([.19, .55, -.04])
            hals = np.array([.0, .60, -.05])
            x = np.linspace(.10, .22, 400)
            for sida in (1, -1):
                punkter = np.column_stack((x*sida, .72-.55*x, np.zeros_like(x)))
                ax = axel * [sida, 1, 1]
                start = a.nyckelben(punkter, 0, ax, hals, 1.9)
                self.assertTrue(.04 < start[0]*sida < .10)
                self.assertTrue(ax[1] < start[1] < hals[1])
                self.assertIsNone(a.nyckelben(punkter[:2], 0, ax, hals, 1.9))

        def test_skilda_ytor_och_som(self):
            x, t = cylinder(0.0)
            a1, t1 = cylinder(0.24, radius=0.076)
            a2, t2 = cylinder(-0.24, radius=0.076)
            tri = np.vstack([t, t1 + len(x), t2 + len(x) + len(a1)])
            xyz = np.vstack([x, a1, a2])
            p = {"Hips": np.array([0.0, -0.17, 0.0])}
            for s, k in zip(a.SIDOR, (0.24, -0.24)):
                p[s + "Arm"] = np.array([k, 0.39, 0.0])
                p[s + "Hand"] = np.array([k, -0.24, 0.0])
            bal, (v, h), cut = a.dela(xyz, tri, p)
            for mask, center in ((bal, 0), (v, 0.24), (h, -0.24)):
                self.assertGreater(mask.sum(), 500)
                self.assertTrue(np.all(abs(xyz[mask, 0] - center) < 0.12))
            self.assertLess(abs(a.mittplan(xyz, bal, p)), 0.001)
            with self.assertRaises(ValueError):
                a.dela(xyz, np.vstack([tri, [1, 2, len(x) + 3]]), p)

        def test_ledens_djup(self):
            x, t = cylinder(0.16)
            mat = a.Kulsnitt(x, t)
            start = np.array([0.177, 0.095, 0.073])
            mitt = mat.centrum(start, np.array([0.0, -1.0, 0.0]), 0.11, 0.95)
            self.assertLess(np.linalg.norm(mitt[[0, 2]] - [0.16, 0]), 0.0045)
            self.assertAlmostEqual(mitt[1], start[1], places=8)
            self.assertTrue(mat.inuti(mitt, 0.11))

        def test_fingerdjup_bevarar_fronten_och_kraver_ett_entydigt_snitt(self):
            x, t = cylinder(0., hojd=.08, radius=.011)
            p = np.array([.002, .0053, -.022])
            for skala in (.5, 1., 2.):
                mat = a.Kulsnitt(x * skala, t)
                r = .015 * skala
                self.assertFalse(mat.inuti(p * skala, r))
                led = mat.fingerdjup(p * skala, r)
                np.testing.assert_allclose(led, [p[0] * skala, p[1] * skala, 0.], atol=1e-8)
                self.assertTrue(mat.inuti(led, r))
                self.assertIsNone(mat.fingerdjup(np.array([.016, .0053, 0.]) * skala, r))
                self.assertIsNone(mat.fingerdjup(np.array([.002, .0053, -.04]) * skala, r))
                dubbel = a.Kulsnitt(np.vstack([x, x + [0., 0., .045]]) * skala,
                                    np.vstack([t, t + len(x)]))
                self.assertIsNone(dubbel.fingerdjup(p * skala, r))

        def test_spegelstod_kraver_ytstod_i_bada_riktningarna(self):
            v, t = cylinder(0.22, 1.0, 0.04)
            h, _ = cylinder(-0.22, 1.0, 0.04)
            p = np.array([0.22, 0.012, 0.0])
            q = np.array([-0.22, 0.012, 0.0])
            vikt, _ = a.likhet(a.cKDTree(np.vstack((v, h))), 0, p, q, 0.08, 1.0)
            self.assertAlmostEqual(vikt, 1.0)
            h[:, 2] += 0.02
            vikt, _ = a.likhet(a.cKDTree(np.vstack((v, h))), 0, p, q + [0, 0, 0.02], 0.08, 1.0)
            self.assertEqual(vikt, 0.0)

        def test_asymmetrisk_arm_och_fingrar_bevaras(self):
            n = len(a.LEDER)
            mal = np.zeros((2, n, 3))
            mal[0, 2, 2] = 0.010
            mal[0, 3:, 1] = -0.028
            stod = np.ones(n)
            stod[3:] = 0
            ut = a.gemensam(mal, stod, np.zeros_like(mal[0]))
            np.testing.assert_allclose(ut[:, 3:], mal[:, 3:], atol=1.0e-10)
            self.assertLess(np.linalg.norm(ut[0, 2] - ut[1, 2]), 0.0015)
            np.testing.assert_allclose(ut.mean(0), mal.mean(0), atol=1.0e-10)

        def test_skiljer_armvikt_fran_bal_och_sparar_hand(self):
            namn = ["Chest", "LeftForeArm", "Spine", "RightArm", "LeftArm", "LeftHand", "LeftHandThumb1"]
            js = np.array([[1, 2, 0, 4], [1, 2, 0, 4], [3, 0, 1, 2], [5, 6, 5, 4]], dtype=np.uint16)
            w = np.array(
                [
                    [0.10, 0.4, 0.3, 0.2],
                    [0.4, 0.15, 0.25, 0.20],
                    [0.0, 0.2, 0.3, 0.5],
                    [0.4, 0.3, 0.2, 0.1],
                ],
                np.float32,
            )
            gammal = (js.copy(), w.copy())
            a.avgransa(
                namn,
                js,
                w,
                np.arange(4) == 0,
                [(np.arange(4) == 1) | (np.arange(4) == 3), np.arange(4) == 2],
            )
            np.testing.assert_allclose(w.sum(1), 1.0, atol=1.0e-6)
            self.assertEqual(set(js[0, w[0] > 0]), {0, 2})
            self.assertEqual(set(js[1, w[1] > 0]), {1, 4})
            self.assertEqual(set(js[2, w[2] > 0]), {3})
            np.testing.assert_array_equal(w[3], gammal[1][3])
            np.testing.assert_array_equal(js[3], gammal[0][3])

        def test_armband_lamnar_balen_och_handvikterna_ororda(self):
            js = np.array([[0, 1, 2, 3]] * 5, dtype=np.uint16)
            w = np.array(
                [[0.4, 0.4, 0.2, 0], [0, 0, 1, 0], [0.8, 0, 0, 0.2], [1, 0, 0, 0], [0.57, 0, 0.43, 0]],
                np.float32,
            )
            gammal = (js.copy(), w.copy())
            antal = armbagsvikter.samla(
                js, w, np.array([0.0, 0.0, 0.0, -0.9, 0.2]), np.zeros(5), 1.0, 0.18, [0, 1], [3]
            )
            self.assertEqual(antal, 2)
            np.testing.assert_array_equal(js[1:4], gammal[0][1:4])
            np.testing.assert_array_equal(w[1:4], gammal[1][1:4])
            np.testing.assert_allclose(w[0], [0.5, 0.5, 0, 0])
            np.testing.assert_allclose(w.sum(1), 1.0, atol=1.0e-6)
            self.assertTrue(np.all(w >= 0))
            self.assertLess(bandlangd(0.9, 1.0), 0.8)
            self.assertAlmostEqual(bandlangd(0.07, 1.0), 2 * bandlangd(0.035, 0.5))

        def test_export_later_midjan_och_handvikter_vara_ifred(self):
            namn = ["Chest", "LeftArm", "LeftForeArm", "LeftElbowBend1", "RightArm", "LeftHandThumb1"]

            class Prov:
                doc = {
                    "nodes": [
                        dict(name=n, translation=p)
                        for n, p in zip(
                            namn,
                            [[0, 0, 0], [0.2, 0.6, 0], [0.3, 0.3, 0], [0.3, 0.3, 0],
                             [-0.2, 0.6, 0], [0.45, 0, 0]],
                        )
                    ],
                    "skins": [dict(joints=list(range(6)), extras={"avatarElbows": {"bands": {"Left": {}}}})],
                    "meshes": [dict(primitives=[dict(attributes=dict(POSITION=0, JOINTS_0=1, WEIGHTS_0=2))])],
                }
                data = [
                    np.array([[0.18, 0.19, 0], [0.18, 0.4, 0], [0.23, 0.4, 0], [0.3, 0.3, 0]]),
                    np.array([[0, 0, 0, 0], [0, 0, 0, 0], [3, 2, 1, 0], [3, 2, 5, 0]], dtype=np.uint16),
                    np.array([[1, 0, 0, 0], [1, 0, 0, 0], [0.7, 0.2, 0.1, 0], [0.6, 0.3, 0.1, 0]], np.float32),
                ]

                def read(self, index):
                    return self.data[index]

            g = Prov()
            j, w = g.data[1:]
            j0, w0 = j.copy(), w.copy()
            export.axelovergang(g)
            for i in [0, 3]:
                np.testing.assert_array_equal(j[i], j0[i])
                np.testing.assert_array_equal(w[i], w0[i])
            self.assertEqual(set(j[1, w[1] > 0]), {0, 1})
            self.assertIn(3, j[2, w[2] > 0])
            self.assertTrue(np.all(w >= 0))
            np.testing.assert_allclose(w.sum(1), 1.0, atol=1e-6)

        def test_alla_rackviddsposer_ar_speglade(self):
            nodes = [dict(name="root", children=[1, 4])]
            for s, k in zip(a.SIDOR, (1, -1)):
                nodes.extend(
                    [
                        dict(name=s + "Arm", children=[len(nodes) + 1]),
                        dict(name=s + "ForeArm", children=[len(nodes) + 2]),
                        dict(name=s + "Hand"),
                    ]
                )
            names = {n["name"]: i for i, n in enumerate(nodes)}
            parents, world = hierarchy(nodes)
            rest = np.tile(np.eye(4), (len(nodes), 1, 1))
            for s, k in zip(a.SIDOR, (1, -1)):
                rest[names[s + "Arm"], :3, 3] = [k * 0.2, 0.45, 0]
                rest[names[s + "ForeArm"], :3, 3] = [k * 0.1, -0.28, 0]
                rest[names[s + "Hand"], :3, 3] = [k * 0.10, -0.28, 0]
            poses = list(rackvidd.reach(rest, np.array(world(rest)), names, parents, world))
            self.assertEqual(len(poses), 45)
            for (lift, forward, bend), (pose, _) in zip(rackvidd.grid(), poses, strict=True):
                w = world(pose)
                for k in ("Arm", "ForeArm", "Hand"):
                    np.testing.assert_allclose(
                        w[names["Left" + k]][:3, 3],
                        w[names["Right" + k]][:3, 3] * [-1, 1, 1],
                        atol=1.0e-7,
                    )
                if lift == 20 and forward == 0 and bend == 60:
                    self.assertTrue(
                        all(w[names[s + "Hand"]][2, 3] > w[names[s + "ForeArm"]][2, 3] for s in a.SIDOR)
                    )

    unittest.main()
