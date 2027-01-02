# Väljer bästa bild per vinkel, reserverna och personens egna miner.
# Speglad ur games (motor/urval.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import argparse
from collections import defaultdict
import json
from itertools import groupby
import math
import re
from statistics import median
import time
from uuid import uuid4

from .filer import filhash, krav, lokal, objekt, spara, sha
from .kvalitet import tal, personfel, blickfel
from .paket import VINKLAR, PLATSER, MIN_AVSTAND, UNDERLAG, syntetisk_kalla
from .person import HEM, STEG, katalog, kontroll, ny
from .serie import aterlas, aterlas_flera, _png
from . import video
from .studio import bedom

METOD = "portratt-3"


def kvantil(xs, q, reserv):
    xs = sorted(x for x in xs if tal(x))
    return xs[round((len(xs) - 1) * q)] if xs else reserv


def personvila(matt):
    raka = [m for m in matt if abs(m["yaw"]) <= 8 and abs(m["pitch"]) <= 8]
    bas = raka if len(raka) >= 5 else []

    def niv(k, q, reserv):
        return kvantil((m.get(k) for m in bas), q, reserv)

    return dict(
        antal=len(bas),
        lapp=min(0.018, niv("lappglipa", 0.25, 0.01)),
        kak=min(0.10, niv("kak", 0.25, 0.02)),
        le=niv("leende", 0.30, 0),
        blink=niv("blink", 0.25, 0.12),
        pitch=niv("pitch", 0.5, 0),
    )


def avvikelse(m, vila):
    return (
        abs(m["lappglipa"] - vila["lapp"]) / 0.012
        + abs(m.get("kak", 0) - vila["kak"]) / 0.12
        + abs(m.get("leende", 0) - vila["le"]) / 0.16
        + max(0, m["blink"] - vila["blink"]) / 0.14
    )


def grannar(serie, i):
    t = serie[i][0]["tid_s"]
    if not tal(t):
        return []
    return [
        m
        for p, m in serie[max(0, i - 4) : i + 5]
        if tal(p["tid_s"])
        and 0 < abs(p["tid_s"] - t) <= 0.16
        and all(tal(m.get(k)) for k in ("lappglipa", "blink", "yaw", "pitch"))
    ]


def kostnad(m, mitt, vila, nara, skarp):
    ljus = m.get("ljus") or {}
    blick = max((x for x in (m.get("blickmatt") or {}).values() if tal(x)), default=0.25)
    uttryck = avvikelse(m, vila)
    avstand = abs(m["yaw"] - mitt)
    lage = avstand / (6 if mitt else 4) + abs(m["pitch"] - vila["pitch"]) / 8 + abs(m["roll"]) / 7
    stabil = (
        median(
            [
                abs(y["lappglipa"] - m["lappglipa"]) / 0.015
                + abs(y["blink"] - m["blink"]) / 0.24
                + (abs(y["yaw"] - m["yaw"]) + abs(y["pitch"] - m["pitch"])) / 9
                for y in nara
            ]
        )
        if nara
        else 0
    )
    sym = m.get("ogon_skillnad")
    mal = UNDERLAG["malAnsiktshojdPx"]
    hojd = m.get("ansiktshojd_px")
    return dict(
        detalj=round(max(0, 1 - hojd / mal) * 2, 4) if tal(hojd) else 1,
        vila=round(2 * uttryck, 4),
        vinkel=round(lage, 4),
        blick=round((0.65 if mitt else 2) * blick, 4),
        symmetri=round((0.5 if mitt else 1.5) * (sym or 0), 4),
        ljus=round(
            abs(ljus.get("medel", 135) - 135) / 100
            + abs(ljus.get("sidoskillnad", 0)) * (1 if mitt else 4)
            + ljus.get("andel_utfratt", 0) * 10,
            4,
        ),
        stabilitet=round(stabil, 4),
        skarpa=round(max(0, 1 - m["skarpa"] / max(skarp, 1)) * 2, 4),
    )


def referens(m):
    if (m.get("ersatt") or personfel(m) or m.get("ansikten") != 1
            or not all(tal(m.get(k)) for k in ("yaw", "pitch", "roll", "skarpa", "ansiktshojd_px", "blink"))
            or abs(m["yaw"]) > 8 or abs(m["roll"]) > 8 or m["skarpa"] < 12 or m["ansiktshojd_px"] < 200):
        return None
    observerat = m.get("observerat", [])
    if -30 <= m["pitch"] <= -12 and m["blink"] < .45:
        return "huvud_ner"
    if (abs(m["pitch"]) <= 12 and m["blink"] < .45
            and tal(m.get("lappglipa")) and m["lappglipa"] > .14
            and tal(m.get("kak")) and m["kak"] > .4):
        return "mimik_oppen_mun"
    if abs(m["pitch"]) > 8:
        return None
    if "mimik_slutna_ogon" in observerat:
        return "mimik_slutna_ogon"
    if m["blink"] >= .45:
        return None
    if "mimik_oppen_mun" in observerat:
        return "mimik_oppen_mun"
    for uttryck in ("mimik_leende", "mimik_leende_tander"):
        if uttryck in observerat:
            return uttryck
    riktning = blickfel(m)
    if (riktning in ("blick_ner", "blick_upp") and set(observerat) == {riktning}
            and tal(m.get("lappglipa")) and m["lappglipa"] <= .025):
        return riktning
    return None


def rangordna(poster, val=None):
    val = val or {}
    rader, mat, kandidater_ref = [], {}, defaultdict(list)
    for ver, typ, post in poster:
        rad = bedom(post, ver, typ)
        m = post["resultat"]["portratt"]
        rad.update(tid_s=post.get("tid_s"), lapp=m.get("lappglipa"), ansiktshojd_px=m.get("ansiktshojd_px"),
                   pitch=m.get("pitch"), roll=m.get("roll"))
        rader.append(rad)
        mat[rad["id"]] = m
        steg = referens(m)
        if (steg or post.get("referens")) and rad["rang"] and rad["id"] not in val.values():
            rad.update(plats=None, rang=None, status="granska", skal=["Separat referensbild"])
        if steg and not post.get("syntetiskt") and post.get("referens", steg) == steg:
            kandidater_ref[steg].append(rad)
    index = {r["id"]: r for r in rader}
    krav(len(index) == len(rader), "Dubblerad bild")
    krav(all(p in PLATSER and v in index for p, v in val.items()), "Okänt bildval")
    lasta = [index[v] for v in val.values()]
    krav(len({r["sha256"] for r in lasta}) == len(lasta), "Samma bild vald två gånger")
    portratt = [index[v] for p, v in val.items() if p in VINKLAR]
    for p, v in val.items():
        if p in VINKLAR:
            krav(index[v]["plats"] == p and index[v]["rang"], "Fel porträttvy")
    krav(
        all(
            abs(a["yaw"] - b["yaw"]) >= MIN_AVSTAND
            for i, a in enumerate(portratt)
            for b in portratt[i + 1 :]
        ),
        "För litet vinkelavstånd mellan val",
    )
    giltiga = [mat[r["id"]] for r in rader if r["rang"]]
    vila = personvila(giltiga)
    skarp = kvantil((m["skarpa"] for m in giltiga), 0.85, 12)
    for _, grupp in groupby(rader, key=lambda x: x["id"].rsplit("/", 1)[0]):
        serie = [(r, mat[r["id"]]) for r in grupp]
        for i, (r, m) in enumerate(serie):
            if not r["rang"]:
                continue
            nara = grannar(serie, i)
            delar = kostnad(m, VINKLAR[r["plats"]], vila, nara, skarp)
            delar["varningar"] = round(0.6 * len(r["skal"]), 2)
            r.update(delar=delar, grannar=len(nara), ogonpar=m.get("ogon_skillnad") is not None)
    upptagna = {r["sha256"] for r in lasta}
    forslag = {}
    for plats in VINKLAR:
        if plats in val:
            continue
        kandidater = []
        for r in rader:
            if r["plats"] != plats or not r["rang"]:
                continue
            m = mat[r["id"]]
            avvik = []
            for vald in portratt:
                andra = mat[vald["id"]]
                par = VINKLAR[vald["plats"]] == -VINKLAR[plats]
                avvik.append(
                    abs(m["lappglipa"] - andra["lappglipa"]) / 0.02
                    + abs(m["pitch"] - andra["pitch"]) / 12
                    + (abs(m["yaw"] + andra["yaw"]) / 8 if par else 0)
                )
            r["delar"]["samspel"] = round(sum(avvik) / max(len(avvik), 1), 4)
            r["rang"] = [round(sum(r["delar"].values()), 4), *r["rang"][1:]]
            if r["sha256"] not in upptagna and all(
                abs(r["yaw"] - o["yaw"]) >= MIN_AVSTAND for o in portratt
            ):
                kandidater.append(r)
        if kandidater:
            vald = min(kandidater, key=lambda r: (r["rang"], r["id"]))
            forslag[plats] = vald["id"]
            upptagna.add(vald["sha256"])
            portratt.append(vald)
    for r in rader:
        if r["rang"] and r["plats"] in val:
            r["rang"] = [round(sum(r["delar"].values()), 4), *r["rang"][1:]]
    rader.sort(key=lambda r: (r["rang"] or [math.inf], r["id"]))
    reserver = {}
    for plats, bild in {**forslag, **val}.items():
        if plats not in VINKLAR:
            continue
        valda = [index[bild]]
        for r in rader:
            if r["plats"] != plats or not r["rang"] or r["sha256"] in upptagna:
                continue
            if any(abs(r["yaw"] - o["yaw"]) < MIN_AVSTAND for o in portratt if o["plats"] != plats):
                continue
            if any(
                r["sha256"] == o["sha256"]
                or (
                    r["id"].rsplit("/", 1)[0] == o["id"].rsplit("/", 1)[0]
                    and tal(r["tid_s"])
                    and tal(o["tid_s"])
                    and abs(r["tid_s"] - o["tid_s"]) < 0.35
                )
                for o in valda
            ):
                continue
            valda.append(r)
            if len(valda) == 3:
                break
        reserver[plats] = [r["id"] for r in valda[1:]]
    referenser = {}
    front = index.get(val.get("rakt-fram") or forslag.get("rakt-fram"), {})
    for spec in UNDERLAG["referenser"]:
        steg = spec["id"]
        kvar = (r for r in kandidater_ref[steg] if r["sha256"] not in upptagna)
        if steg.startswith("blick_") and tal(front.get("skarpa")):
            kvar = (r for r in kvar if r["id"].rsplit("/", 1)[0] != front["id"].rsplit("/", 1)[0]
                    or r["skarpa"] >= .25 * front["skarpa"])
        bast = min(kvar, key=lambda r: (-r["skarpa"], abs(r["yaw"]), r["id"]), default=None)
        if bast:
            referenser[steg] = bast["id"]
            upptagna.add(bast["sha256"])
    return dict(metod=METOD, vila=vila, rader=rader, val=val, forslag=forslag, reserver=reserver,
                referenser=referenser)


def _provkalla(rot, k):
    if k.get("syntetiskt"):
        return True
    if k["ingang"] != "kamera" or not k.get("manifest_sha256"):
        return False
    raw = lokal(lokal(rot / STEG[0], k["id"]), "manifest.json").read_bytes()
    krav(sha(raw) == k["manifest_sha256"], "Ändrat kameramanifest")
    m = objekt(raw)
    return any(syntetisk_kalla(m, b) for grupp in ("bilder", "filmer")
               for b in m.get(grupp, []) if b.get("fil") == k["fil"])


def las(person, hem=HEM):
    mapp = katalog(person, "kontroll", hem).parent
    poster, val, avtryck = [], {}, {}
    tidigare = lokal(lokal(lokal(hem.parent, "dealers"), person), "urval")
    for d in sorted(mapp.glob("*/person.json")):
        v = d.parent.name
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", v):
            continue
        rot = katalog(person, v, hem)
        fil = lokal(rot, "person.json")
        data = objekt(fil.read_bytes())
        if not data.get("serie") or "fran" in data:
            continue
        krav(data["person"] == person and data["version"] == v, "Fel personkvitto")
        for bas in (tidigare, lokal(mapp, "val")):
            indexfil = lokal(bas, v + ".json")
            if indexfil.exists():
                krav(
                    objekt(indexfil.read_bytes())["person_sha256"] == filhash(fil), "Ändrat personkvitto"
                )
        for k in data["serie"]["kallor"]:
            raw = lokal(lokal(rot, STEG[1]), k["matfil"]).read_bytes()
            krav(sha(raw) == k["matfil_sha256"], "Ändrat mätunderlag")
            prov = _provkalla(rot, k)
            for n, line in enumerate(raw.splitlines(), 1):
                rad = objekt(line)
                krav(rad["kalla"] == k["id"] and rad["ruta"] == n, "Fel bildpost")
                if prov:
                    rad["syntetiskt"] = True
                poster.append((v, k["ingang"], rad))
    for rot in (tidigare, lokal(mapp, "val")):
        for f in sorted(rot.glob("val-*.json")):
            x = objekt(lokal(rot, f.name).read_bytes())
            for rad in x.get("valda", [x]):
                val[rad["plats"]] = rad["bild"]
                avtryck[rad["plats"]] = rad["sha256"]
    data = rangordna(poster, val)
    kontrollbild = {r["id"]: r["sha256"] for r in data["rader"]}
    krav(all(kontrollbild[v] == avtryck[p] for p, v in val.items()), "Ändrat bildval")
    return data
