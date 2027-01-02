# Från ansiktsmätningens värden till formernas styrka.
# Speglad ur games (motor/bygge/miner/drivning.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

SIDOR = ("Left", "Right")


def _k(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return min(hi, max(lo, x))


def skatta_glipa(v: dict, d: dict) -> float:
    g = d["glipa"]
    ut = g["per_jawOpen"] * v.get("jawOpen", 0.0)
    if g["lappvarde"] >= 0.1:
        lappar = sum(v.get(n, 0.0) for n in ("mouthUpperUpLeft", "mouthUpperUpRight", "mouthLowerDownLeft", "mouthLowerDownRight")) / 4
        ut = max(ut, g["tander"] * _k(lappar / g["lappvarde"]))
    return ut


def driv(v: dict, glipa: float | None, d: dict) -> dict:
    ut = dict(v)
    G = max(0.0, skatta_glipa(v, d) if glipa is None else glipa)
    G *= _k((G - 0.01) / 0.02)
    g = d["glipa"]
    T = _k(G / g["tander"])
    tand = {}
    for s in SIDOR:
        le, m = v.get(f"mouthSmile{s}", 0.0), d["leende"][s]
        stangt, tand[s] = _k(le / m["stangt"]) * (1 - T), _k(le / m["tander"]) * T
        ut[f"personSmile{s}"], ut[f"personTeeth{s}"] = stangt, tand[s]
        ut[f"mouthSmile{s}"] = 0.0
        ut[f"mouthPress{s}"] = v.get(f"mouthPress{s}", 0.0) * (1 - T)
        ut[f"cheekSquint{s}"] = max(v.get(f"cheekSquint{s}", 0.0), m["kind_stangt"] * stangt + m["kind_tander"] * tand[s])
    ut["jawOpen"] = _k((G - g["tander"] * 0.5 * (tand["Left"] + tand["Right"])) / g.get("form", g["per_jawOpen"]))
    for s in SIDOR:
        m = d["ogon"][s]
        b = _k(v.get(f"eyeBlink{s}", 0.0) / m["blunda"])
        oppet = _k((1 - b) / 0.25)
        ner = v.get(f"eyeLookDown{s}", 0.0) * _k((1 - b) / (1 - m["blink_vid_blick_ner"]))
        ut[f"eyeBlink{s}"] = m["stangt_vid"] * _k(b - ner * m["blick_ner_sanker_locket"])
        ut[f"eyeLookDown{s}"] = ner
        for r in ("Up", "In", "Out"):
            ut[f"eyeLook{r}{s}"] = v.get(f"eyeLook{r}{s}", 0.0) * oppet
    for n, m in d["bryn"].items():
        ut[n] = min(m["hogst"], v.get(n, 0.0) * m["per_varde"] + v.get("browInnerUp", 0.0) * m["per_inre"])
    return ut
