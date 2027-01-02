# Reglerna för en bild: blick, min, ljus, skärpa och vad som stoppar den.
# Speglad ur games (motor/kvalitet.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from math import floor, isfinite

MAX_ROLL = 12.0

BLICK = {"upp": (.22, .15), "ner": (.45, .2), "vanster": (.45, .3), "hoger": (.45, .3)}


def tal(x):
    return type(x) in (float, int) and isfinite(x)


def signaler(v, glipa):
    def par(a, b=None):
        x, y = v.get(a + "Left"), v.get((b or a) + "Right")
        if all(tal(q) and 0 <= q <= 1 for q in (x, y)):
            return min(x, y)
        return None

    blick = {rikt: par(a, b) for rikt, a, b in (
        ("upp", "eyeLookUp", None), ("ner", "eyeLookDown", None),
        ("vanster", "eyeLookOut", "eyeLookIn"), ("hoger", "eyeLookIn", "eyeLookOut"))}
    le = par("mouthSmile")
    blink = par("eyeBlink")
    bryn = max((x for x in (v.get("browInnerUp"), par("browOuterUp")) if tal(x)), default=None)
    gap = v.get("jawOpen")
    miner = []
    if blink is not None and blink >= .7:
        miner.append("mimik_slutna_ogon")
    else:
        miner.extend("blick_" + r for r, x in blick.items() if x is not None and x >= BLICK[r][0])
        if tal(bryn) and bryn > .45:
            miner.append("mimik_ogonbryn")
        if tal(gap) and gap > .4 and tal(glipa) and glipa > .14 and (le is None or le < .45):
            miner.append("mimik_oppen_mun")
        elif tal(le) and tal(glipa):
            if le >= .45 and glipa >= .06:
                miner.append("mimik_leende_tander")
            elif le >= .25 and glipa < .03:
                miner.append("mimik_leende")
    return dict(blickmatt=blick, bryn=bryn, observerat=miner)


def personfel(r):
    if r.get("personfel_i_skanning"):
        return r["personfel_i_skanning"]
    a, k = r.get("ansikten"), r.get("kroppar")
    if any(tal(x) and x > 1 for x in (a, k)):
        return "flera personer"
    if tal(a) and a == 0:
        return "inget ansikte i rutan"
    if "ansikten" in r and (not tal(a) or a != 1):
        return "okänt antal ansikten"
    if k is not None and (not tal(k) or k not in (0, 1)):
        return "okänt antal kroppar"
    return None


def neutralbesked(b):
    portratt, blick = b.get("portratt"), b.get("blick")
    if (isinstance(portratt, dict) and portratt.get("neutral") is False
            or isinstance(blick, dict) and blick.get("instruerad_riktning")):
        return False
    u = b.get("uttryck")
    if isinstance(u, dict):
        if u.get("instruerat") not in (None, "neutral"):
            return False
        dom = u.get("bekraftat_i_bilden")
        if type(dom) is bool:
            return dom
    return None


def blickfel(r):
    bas, mat = r.get("blickbas"), r.get("blickmatt") or {}
    for k, (golv, okning) in BLICK.items():
        x = mat.get(k)
        if not tal(x) or not 0 <= x <= 1:
            continue
        vila = bas.get(k) if isinstance(bas, dict) else None
        grans = (floor(max(golv, vila + okning) * 1000 + .5) / 1000 if tal(vila) and 0 <= vila <= 1
                 else golv)
        if x >= grans:
            return "blick_" + k
    return None


def matbara_vinklar(r, *, gles=False):
    return tal(r.get("yaw")) and all(tal(r.get(k)) or (gles and r.get(k) is None) for k in ("pitch", "roll"))


def stopp(r, *, gles=False):
    if r.get("neutral_i_skanning") is False or neutralbesked(r) is False:
        return "neutral min underkänd i den sparade bilden"
    if r.get("ersatt") is True:
        return "ersatt bild"
    if fel := personfel(r):
        return fel
    if not matbara_vinklar(r, gles=gles):
        return "okänd huvudvinkel"
    if r.get("roll") is not None and abs(r["roll"]) > MAX_ROLL:
        return f"huvudet lutar mer än {MAX_ROLL:g} grader åt sidan"
    front = abs(r["yaw"]) <= 8
    for min_ in r.get("observerat", ()):
        if not min_.startswith("blick_"):
            return "möjlig referens för " + min_
    if front and (riktning := blickfel(r)):
        return "möjlig referens för " + riktning
    if (tal(r.get("leende")) and r["leende"] > .35 or tal(r.get("kak")) and r["kak"] > .45
            or tal(r.get("bryn")) and r["bryn"] > .45):
        return "inte neutral min"
    ljus = r.get("ljus") or {}
    medel, vitt, diff = (ljus.get(k) for k in ("medel", "andel_utfratt", "sidoskillnad"))
    if (tal(medel) and not 55 <= medel <= 215 or tal(vitt) and vitt > .10
            or front and tal(diff) and abs(diff) > .25):
        return "otillräckligt eller ojämnt ansiktsljus"
    return None


def varningar(r, mitt):
    def over(obj, namn, grans):
        v = obj.get(namn)
        return tal(v) and abs(v) > grans

    ljus, bg, kontur = (r.get(k) or {} for k in ("ljus", "bakgrund", "kontur"))
    blick = r.get("blickmatt") or {}
    kant, hojd = r.get("kantavstand"), r.get("ansiktshojd_px")
    return [namn for namn, varning in (
        ("vinkel", abs(r["yaw"] - mitt) > 3 or over(r, "pitch", 6) or over(r, "roll", 5)),
        ("utsnitt", tal(hojd) and hojd < 220 or tal(kant) and kant < .05),
        ("ljus", not tal(ljus.get("medel")) or not 85 <= ljus["medel"] <= 185
         or not tal(ljus.get("andel_utfratt")) or over(ljus, "andel_utfratt", .03)
         or mitt == 0 and (not tal(ljus.get("sidoskillnad")) or over(ljus, "sidoskillnad", .12))),
        ("bakgrund", not tal(bg.get("spridning")) or over(bg, "spridning", 12)
         or over(kontur, "spridning", 20)),
        ("uttryck", over(r, "blink", .15) or over(r, "leende", .20) or over(r, "kak", .20) or over(r, "bryn", .30)
         or over(r, "lappglipa", .025)),
        ("blick", mitt == 0 and any(not tal(blick.get(k)) or not 0 <= blick[k] < .32
                                    for k in ("upp", "ner", "vanster", "hoger"))),
    ) if varning]


def rang(r, mitt):
    return len(varningar(r, mitt)), floor(abs(r["yaw"] - mitt) * 2 + .5) / 2, -r["skarpa"]
