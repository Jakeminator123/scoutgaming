# Mäter personens miner i bilder, och väljer förvalet där en bild saknas.
# Speglad ur games (motor/bygge/miner/minbilder.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

HAR = Path(__file__).resolve().parent
if str(HAR.parent) not in sys.path:
    sys.path.insert(1, str(HAR.parent))
from lokalt import BARN
FORVAL = Path(os.environ.get("MUNNENS_FORVAL", "MUNNENS_FORVAL saknas"))
STEG = ("mimik_neutral", "rakt_fram", "mimik_leende", "mimik_leende_tander", "mimik_oppen_mun", "mimik_ogonbryn",
        "mimik_slutna_ogon", "blick_upp", "blick_ner", "blick_vanster", "blick_hoger")
SIDOR = ("Left", "Right")
PUNKTER = 468
STILLA = [168, 6, 197, 195, 5, 4, 33, 133, 362, 263, 127, 356, 234, 454]
OGA = {"Left": dict(yttre=263, inre=362, iris=473, ovre=386, undre=374), "Right": dict(yttre=33, inre=133, iris=468, ovre=159, undre=145)}
BRYN = {"inre": {"Left": (336, 296), "Right": (107, 66)}, "yttre": {"Left": (334, 293), "Right": (105, 63)}}

BLICKSTEG = {("Up", "Left"): "blick_upp", ("Up", "Right"): "blick_upp", ("Down", "Left"): "blick_ner", ("Down", "Right"): "blick_ner",
             ("In", "Left"): "blick_hoger", ("Out", "Left"): "blick_vanster", ("In", "Right"): "blick_vanster", ("Out", "Right"): "blick_hoger"}

STORSTA_YAW, STORSTA_PITCH = 10.0, 20.0


class Forkastad(Exception):
    pass


def las_punkter(filer: list[Path], svarsfil: Path, mp: Path) -> dict:
    if not filer:
        return {}
    subprocess.run([str(mp), "-B", str(HAR / "mp_las.py"), str(svarsfil), *map(str, filer)], check=True, stdout=subprocess.DEVNULL, **BARN)
    return json.loads(svarsfil.read_text("utf-8"))


class Bild:

    def __init__(self, fil: Path, svar: dict):
        self.fil, self.svar = fil, svar
        self.varden = svar["varden"]
        R = np.array(svar["matris"], dtype=np.float64)[:3, :3]
        R /= np.linalg.norm(R, axis=0, keepdims=True)
        P = np.array(svar["punkter"], dtype=np.float64) * [svar["bredd"], -svar["hojd"], -svar["bredd"]]
        self.P = P @ R
        self.yaw = float(np.degrees(np.arctan2(-R[0, 2], R[2, 2])))
        self.pitch = float(np.degrees(np.arcsin(np.clip(R[1, 2], -1, 1))))
        self.e = float(np.linalg.norm(self.P[33] - self.P[263]))
        self.glipa = float(np.linalg.norm(self.P[13] - self.P[14]) / self.e)

    def medel(self, *namn: str) -> float:
        return float(np.mean([self.varden.get(n, 0.0) for n in namn]))

    def oppning(self, sida: str) -> float:
        o = OGA[sida]
        return float(np.linalg.norm(self.P[o["ovre"], :2] - self.P[o["undre"], :2]) / np.linalg.norm(self.P[o["inre"], :2] - self.P[o["yttre"], :2]))

    def iris(self, sida: str) -> tuple[float, float]:
        o = OGA[sida]
        a, b = self.P[o["inre"], :2] - self.P[o["yttre"], :2], self.P[o["iris"], :2] - self.P[o["yttre"], :2]
        w = float(np.linalg.norm(a))
        n = np.array([-a[1], a[0]]) / w
        n = n if n[1] > 0 else -n
        return float(a @ b / w ** 2), float(b @ n / w)


def las(session: Path | None, arbete: Path, mp: Path) -> tuple[dict[str, Bild], dict[str, str]]:
    if session is None:
        return {}, {s: "ingen skanning" for s in STEG}
    fil = session / "manifest.json"
    if not fil.is_file():
        return {}, {s: "sessionen saknar manifest.json" for s in STEG}
    filer, saknas, dom = {}, {}, {}
    for steg, b in poster(session).items():
        filer[steg] = session / b["fil"]
        dom[steg] = skanningens_dom(b)
    svar = las_punkter(list(filer.values()), arbete / "minbilder-punkter.json", mp)
    ut = {}
    for s in STEG:
        if s not in filer:
            saknas[s] = "bilden finns inte i skanningen"
        elif not svar.get(str(filer[s])):
            saknas[s] = f"{filer[s].name}: MediaPipe hittar inget ansikte"
        else:
            ut[s] = Bild(filer[s], svar[str(filer[s])])
            ut[s].dom = dom.get(s)
    return ut, saknas


def poster(session: Path) -> dict[str, dict]:
    valda = {}
    for b in json.loads((session / "manifest.json").read_text("utf-8")).get("bilder", []):
        if b.get("steg") in STEG and b.get("fil") and not b.get("ersatt") and (session / b["fil"]).is_file():
            valda[b["steg"]] = b
    return valda


def skanningens_dom(post: dict) -> bool | None:
    blick = post.get("blick")
    if isinstance(blick, dict) and "bekraftad_i_bilden" in blick:
        return bool(blick["bekraftad_i_bilden"] and blick.get("huvudet_rakt_i_bilden", True))
    uttryck = post.get("uttryck")
    if str(post.get("steg", "")).startswith("mimik_") and post.get("steg") != "mimik_neutral" and isinstance(uttryck, dict) and "bekraftat_i_bilden" in uttryck:
        return bool(uttryck["bekraftat_i_bilden"])
    return None


def valj_vila(bilder: dict[str, Bild], saknas: dict[str, str]) -> tuple[Bild | None, dict]:
    skal = {}
    for steg in ("mimik_neutral", "rakt_fram"):
        b = bilder.get(steg)
        if b is None:
            skal[steg] = saknas.get(steg, "saknas")
            continue
        leende, kak = b.medel("mouthSmileLeft", "mouthSmileRight"), b.varden.get("jawOpen", 0)
        blink = max(b.varden.get("eyeBlinkLeft", 0), b.varden.get("eyeBlinkRight", 0))
        if abs(b.yaw) > STORSTA_YAW or abs(b.pitch) > STORSTA_PITCH:
            skal[steg] = f"huvudet är vridet (yaw {b.yaw:+.1f}°, pitch {b.pitch:+.1f}°)"
        elif leende > 0.25 or kak > 0.3 or b.glipa > 0.05 or blink > 0.5:
            skal[steg] = f"inte en neutral min (leende {leende:.2f}, käke {kak:.2f}, läppglipa {b.glipa:.3f}, blink {blink:.2f})"
        else:
            return b, {"steg": steg, "fil": b.fil.name, "yaw": round(b.yaw, 1), "pitch": round(b.pitch, 1), "valdes_bort": skal}
    return None, {"steg": None, "valdes_bort": skal}


def forflyttning(b: Bild, vila: Bild) -> np.ndarray:
    N, A = vila.P / vila.e, b.P
    ca, cb = A[STILLA].mean(0), N[STILLA].mean(0)
    U, s, Vt = np.linalg.svd((A[STILLA] - ca).T @ (N[STILLA] - cb))
    d = np.array([1.0, 1.0, np.sign(np.linalg.det(U @ Vt))])
    skala = float((s * d).sum() / ((A[STILLA] - ca) ** 2).sum())
    return (skala * (A - ca) @ (U @ np.diag(d) @ Vt) + cb - N)[:PUNKTER]


def vilans_vridning(bilder: dict[str, Bild], vila: Bild):
    N = [b for steg, b in bilder.items() if (steg in ("mimik_neutral", "rakt_fram") or steg.startswith("blick")) and b.glipa < 0.05
         and b.medel("mouthSmileLeft", "mouthSmileRight") < 0.15 and b.varden.get("jawOpen", 0) < 0.3 and abs(b.yaw) < 15]
    if len(N) < 4:
        return lambda b: 0.0
    A = np.array([[1.0, b.yaw - vila.yaw, b.pitch - vila.pitch] for b in N])
    Y = np.array([forflyttning(b, vila).ravel() for b in N])
    K = np.linalg.solve(A.T @ A + np.diag([0.2, 60.0, 60.0]), A.T @ Y)
    return lambda b: (np.array([1.0, b.yaw - vila.yaw, b.pitch - vila.pitch]) @ K).reshape(PUNKTER, 3)


def _krav(villkor: bool, text: str) -> None:
    if not villkor:
        raise Forkastad(text)


def _hamta(bilder, saknas, vila, steg) -> tuple[Bild, np.ndarray]:
    if vila is None:
        raise Forkastad("ingen skanning" if not bilder else "inget användbart viloansikte")
    if steg not in bilder:
        raise Forkastad(saknas.get(steg, "bilden saknas"))
    b = bilder[steg]
    _krav(getattr(b, "dom", None) is not False, f"{b.fil.name}: skanningen godkände inte bilden för steget")
    _krav(abs(b.yaw - vila.yaw) <= STORSTA_YAW + 2 and abs(b.pitch - vila.pitch) <= STORSTA_PITCH,
          f"{b.fil.name}: huvudet är vridet mot viloansiktet (yaw {b.yaw - vila.yaw:+.1f}°, pitch {b.pitch - vila.pitch:+.1f}°)")
    return b, forflyttning(b, vila)


def _okning(b: Bild, vila: Bild, namn: str) -> float:
    return float(np.clip(b.varden.get(namn, 0) - vila.varden.get(namn, 0), 0, 1))


def matt(bilder: dict[str, Bild], saknas: dict[str, str], forval: dict) -> dict:
    vila, vilopost = valj_vila(bilder, saknas)
    ut = {"vila": vilopost}
    vridning = vilans_vridning(bilder, vila) if vila is not None else None

    def ogat(b: Bild) -> dict:
        return {"ogat_oppet": {s: b.oppning(s) / vila.oppning(s) for s in SIDOR}, "blink": {s: _okning(b, vila, f"eyeBlink{s}") for s in SIDOR}}

    def post(namn: str, mat) -> None:
        try:
            varde, text = mat()
            ut[namn] = {**varde, "kalla": f"mätt: {text}"}
        except Forkastad as skal:
            ut[namn] = {**forval[namn], "kalla": f"förval: {skal}"}

    def mungipor(b):
        return 0.5 * (_okning(b, vila, "mouthSmileLeft") + _okning(b, vila, "mouthSmileRight"))

    def leende_stangt():
        b, d = _hamta(bilder, saknas, vila, "mimik_leende")
        d = d - vridning(b)
        _krav(mungipor(b) >= 0.2, f"{b.fil.name}: inget tydligt leende (värde {mungipor(b):.2f}, krav 0,2)")
        _krav(b.glipa - vila.glipa < 0.05, f"{b.fil.name}: munnen är öppen (läppglipa {b.glipa:.3f})")
        upp, ut_ = 0.5 * (d[61, 1] + d[291, 1]), d[291, 0] - d[61, 0]
        _krav(upp + 0.5 * ut_ > 0.03, f"{b.fil.name}: mungiporna rör sig knappt (upp {upp:+.3f}, bredare {ut_:+.3f})")
        return {"falt": d, "varde": {s: max(0.25, _okning(b, vila, f"mouthSmile{s}")) for s in SIDOR}, **ogat(b)}, b.fil.name

    def leende_tander():
        b, d = _hamta(bilder, saknas, vila, "mimik_leende_tander")
        d = d - vridning(b)
        g = b.glipa - vila.glipa
        _krav(mungipor(b) >= 0.4, f"{b.fil.name}: inget tydligt leende (värde {mungipor(b):.2f}, krav 0,4)")
        _krav(0.05 <= g <= 0.30, f"{b.fil.name}: läppglipan {g:.3f} ligger utanför 0,05–0,30 ögonavstånd")
        lappar = float(np.mean([b.varden.get(n, 0) - vila.varden.get(n, 0) for n in
                                ("mouthUpperUpLeft", "mouthUpperUpRight", "mouthLowerDownLeft", "mouthLowerDownRight")]))
        return {"falt": d, "glipa": g, "lappvarde": max(0.0, lappar), "varde": {s: max(0.4, _okning(b, vila, f"mouthSmile{s}")) for s in SIDOR},
                **ogat(b)}, b.fil.name

    def oppen():
        b, d = _hamta(bilder, saknas, vila, "mimik_oppen_mun")
        d = d - vridning(b)
        v, g = _okning(b, vila, "jawOpen"), b.glipa - vila.glipa
        _krav(v >= 0.3 and g >= 0.12, f"{b.fil.name}: munnen är inte öppen nog (jawOpen {v:.2f}, läppglipa {g:.3f})")
        per = g / v
        _krav(0.3 <= per <= 0.9, f"{b.fil.name}: glipan per jawOpen {per:.2f} är orimlig")
        le = ut["leende_tander"]
        v_le = float(np.mean([min(1.0, _okning(b, vila, f"mouthSmile{s}") / le["varde"][s]) for s in SIDOR]))
        kakglipa = g - v_le * le["glipa"]
        upp = 0.5 * (d[61, 1] + d[291, 1]) - v_le * 0.5 * (le["falt"][61, 1] + le["falt"][291, 1])
        gipa = float(np.clip(-upp / max(kakglipa, 0.05), 0.3, 0.6))
        return {"glipa_per_jawOpen": per, "mungipans_vikt": gipa, "glipa_i_bilden": g, "varde": v}, b.fil.name

    def bryn():
        b, d = _hamta(bilder, saknas, vila, "mimik_ogonbryn")
        lyft = {del_: {s: float(np.mean(d[list(p), 1])) for s, p in BRYN[del_].items()} for del_ in BRYN}
        medel = float(np.mean([x for p in lyft.values() for x in p.values()]))
        v = {n: _okning(b, vila, n) for n in ("browInnerUp", "browOuterUpLeft", "browOuterUpRight")}
        _krav(0.03 <= medel <= 0.2, f"{b.fil.name}: brynen lyfts {medel:+.3f} ögonavstånd, utanför 0,03–0,20")
        _krav(v["browInnerUp"] >= 0.25, f"{b.fil.name}: browInnerUp ökar bara {v['browInnerUp']:.2f}")
        return {"lyft": lyft, "varde": v}, b.fil.name

    def blunda(sida):
        def mat():
            b, _ = _hamta(bilder, saknas, vila, "mimik_slutna_ogon")
            v, kvar = _okning(b, vila, f"eyeBlink{sida}"), b.oppning(sida) / vila.oppning(sida)
            _krav(kvar <= 0.5, f"{b.fil.name}: ögat är inte slutet ({100 * kvar:.0f} % av öppningen kvar)")
            _krav(v >= 0.25, f"{b.fil.name}: blinkvärdet ökar bara {v:.2f}")
            return {"varde": v, "oppning_kvar": kvar}, b.fil.name
        return mat

    def blink_ner(sida):
        def mat():
            b, _ = _hamta(bilder, saknas, vila, "blick_ner")
            v = _okning(b, vila, f"eyeLookDown{sida}")
            _krav(v >= 0.25, f"{b.fil.name}: blicken är inte nedåt (eyeLookDown ökar {v:.2f})")
            return {"andel": float(np.clip(_okning(b, vila, f"eyeBlink{sida}") / ut[f"blunda_{sida}"]["varde"], 0, 0.75))}, b.fil.name
        return mat

    def blick(riktning):
        vagratt = riktning in ("In", "Out")
        plus, minus = ("In", "Out") if vagratt else ("Up", "Down")
        minst_utan_dom = 0.4
        minsta_skillnad = 0.15

        def mat():
            _krav(bool(bilder), "ingen skanning")
            _krav(vila is not None, "inget användbart viloansikte")
            varde = lambda b, s: b.varden.get(f"eyeLook{plus}{s}", 0) - b.varden.get(f"eyeLook{minus}{s}", 0)
            lut, anvanda, skal = [], [], []
            for s in SIDOR:
                steg = BLICKSTEG[(riktning, s)]
                b = bilder.get(steg)
                if b is None:
                    skal.append(f"{steg}: {saknas.get(steg, 'bilden saknas')}")
                    continue
                dom = getattr(b, "dom", None)
                dx = varde(b, s) - varde(vila, s)
                egen = dx if riktning == plus else -dx
                if dom is False:
                    skal.append(f"{b.fil.name}: skanningen godkände inte bilden")
                elif dom is None and egen < minst_utan_dom:
                    skal.append(f"{b.fil.name}: skanningen har inte dömt bilden och eyeLook{riktning} når inte {minst_utan_dom:.1f}".replace("0.", "0,"))
                elif b.oppning(s) < (0.2 if vagratt else 0.1) or abs(b.yaw) > 15:
                    skal.append(f"{b.fil.name}: ögat är för slutet eller huvudet för vridet för att irisen ska gå att mäta")
                elif egen < minsta_skillnad:
                    skal.append(f"{b.fil.name}: blickvärdet skiljer {egen:.2f} från viloansiktet")
                else:
                    lut.append(float((b.iris(s)[0 if vagratt else 1] - vila.iris(s)[0 if vagratt else 1]) / dx))
                    anvanda.append(f"{b.fil.name} ({'vänster' if s == 'Left' else 'höger'} öga, värde {egen:.2f})")
            _krav(bool(lut), "; ".join(skal))
            v = float(np.mean(lut))
            lo, hi = (0.10, 0.45) if vagratt else (0.04, 0.25)
            _krav(lo <= v <= hi, f"irisens väg {v:.3f} ögonbredder är orimlig ({', '.join(anvanda)})")
            return {"vag": v}, f"stegets egen bild mot viloansiktet: {', '.join(anvanda)}" + (f"; inte mätt: {'; '.join(skal)}" if skal else "")
        return mat

    post("leende_stangt", leende_stangt)
    post("leende_tander", leende_tander)
    post("oppen_mun", oppen)
    post("bryn", bryn)
    for s in SIDOR:
        post(f"blunda_{s}", blunda(s))
    for s in SIDOR:
        post(f"blick_ner_lock_{s}", blink_ner(s))
    for r in ("Up", "Down", "In", "Out"):
        post(f"blick_{r}", blick(r))
    return ut


def las_forval() -> dict:
    d = json.loads(FORVAL.read_text("utf-8"))["matt"]
    for n in ("leende_stangt", "leende_tander"):
        d[n]["falt"] = np.array(d[n]["falt"], dtype=np.float64)
    return d
