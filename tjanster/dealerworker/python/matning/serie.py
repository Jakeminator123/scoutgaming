# Mäter varje bild i varje fil, och hämtar tillbaka en vald bild punkt för punkt.
# Speglad ur games (motor/serie.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from collections import Counter
import json
from pathlib import Path
import shutil

import cv2
import numpy as np

from . import kallor, matning, video
from .filer import filhash, krav, lokal, objekt, spara, sha
from .omtag import bildposter
from .paket import manifest, syntetisk_kalla, UNDERLAG
from .person import HEM, STEG, katalog, kontroll, ny


def _kopiera(fil, mal, kvitto=None):
    krav(fil.is_file(), "Källfil saknas")
    digest = filhash(fil)
    if kvitto:
        krav(
            kvitto.get("sha256") == digest
            and kvitto.get("byte", fil.stat().st_size) == fil.stat().st_size,
            "Vridningsfilmen avviker från kamerans kvitto",
        )
    mal.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(fil, mal)
    krav(filhash(mal) == digest == filhash(fil), "Källfilen ändrades vid kopiering")
    return digest


def _vridning(m):
    filmer = m.get("filmer", [])
    for post in filmer:
        krav(
            isinstance(post.get("fil"), str) and type(post.get("ersatt", False)) is bool,
            "Ogiltig filmpost i kamerans manifest",
        )
    aktiva = [b for b in filmer if b.get("steg") == "vridning" and not b.get("ersatt")]
    if not aktiva:
        return None
    steg = [s for s in m.get("steg", []) if s["id"] == "vridning"]
    krav(len(steg) <= 1, "Tvetydigt vridningssteg")
    if steg and "poster" in steg[0]:
        ids = steg[0]["poster"]
        krav(isinstance(ids, list) and all(isinstance(i, str) and i for i in ids), "Ogiltig steglista")
        utpekade = [b for b in filmer if b.get("id") in ids]
        krav(len(utpekade) == 1 and utpekade[0] in aktiva, "Tvetydig eller ersatt vridning")
        id_ = utpekade[0]["id"]
        krav(
            ids.count(id_) == 1 and sum(b.get("id") == id_ for b in filmer + m["bilder"]) == 1,
            "Dubbelt id i skanningen",
        )
        aktiva = utpekade
    krav(len(aktiva) == 1, "Flera vridningsfilmer utan entydigt val")
    b = aktiva[0]
    krav(b.get("ospeglad") is not False, "Spegelvänd vridningsfilm")
    filer = m.get("filer", {})
    krav(isinstance(filer, dict), "Ogiltigt filkvitto")
    kv = filer.get(b.get("fil"), {})
    krav(
        isinstance(kv, dict)
        and all(k not in kv or k not in b or kv[k] == b[k] for k in ("sha256", "byte")),
        "Motstridiga filmkvitton",
    )
    aktiv = {**kv, **b}
    krav(aktiv.get("sha256"), "Vridningsfilm utan kontrollsumma")
    for f in filmer:
        if f.get("ersatt"):
            gammalt = filer.get(f["fil"], {})
            krav(isinstance(gammalt, dict), "Felaktigt kvitto för ersatt film")
            krav(
                f.get("fil") != b.get("fil")
                and aktiv["sha256"] not in (f.get("sha256"), gammalt.get("sha256")),
                "Vridningsfilmen är en ersatt kopia",
            )
    return aktiv


def _session(fil):
    rot = fil if fil.is_dir() else fil.parent
    man = lokal(rot, "manifest.json")
    krav(fil.is_dir() or fil.resolve() == man.resolve(), "Ange kamerans mapp eller manifest.json")
    raw = man.read_bytes()
    m = manifest(raw, tillat_film=True)
    krav(m.get("ingang", "kamera") == "kamera", "Fel typ av session")
    referenser = {r["id"] for r in UNDERLAG["referenser"]}
    for b, fel in bildposter(m):
        if b.get("steg") not in {"rakt_fram", "vridning"} | referenser:
            continue
        if fel:
            yield None, dict(fil=b["fil"], skal=fel)
        else:
            extra = dict(man=raw, syntetiskt=syntetisk_kalla(m, b))
            if b["steg"] in referenser:
                extra["referens"] = b["steg"]
                blick, uttryck = b.get("blick"), b.get("uttryck")
                if ((isinstance(blick, dict) and (blick.get("bekraftad_i_bilden") is False
                                                 or blick.get("huvudet_rakt_i_bilden") is False))
                        or (isinstance(uttryck, dict) and uttryck.get("bekraftat_i_bilden") is False)):
                    yield None, dict(fil=b["fil"], skal="Referensen underkänd i skanningen")
                    continue
            yield lokal(rot, b["fil"]), extra
    if film := _vridning(m):
        for gammal in m.get("filmer", []):
            if gammal.get("ersatt") and not (
                gammal.get("sha256") or m.get("filer", {}).get(gammal["fil"], {}).get("sha256")
            ):
                krav(filhash(lokal(rot, gammal["fil"])) != film["sha256"], "Kopia av ersatt vridning")
        yield lokal(rot, film["fil"]), dict(man=raw, film=film, syntetiskt=syntetisk_kalla(m, film))
    krav(man.read_bytes() == raw, "Kamerans manifest ändrades under läsning")


def _indata(filmer, foton, kamera):
    if kamera:
        for fil, info in _session(Path(kamera)):
            yield "kamera", fil, info
    for fil in filmer:
        yield "film", Path(fil), {}
    for fil in foton:
        yield "foton", Path(fil), {}


def _png(bgr, forvantad):
    krav(sha(bgr.tobytes()) == forvantad, "Bildpunkterna skiljer sig från mätningen")
    ok, png = cv2.imencode(".png", bgr)
    krav(ok, "Kunde inte koda mätbilden")
    nybild = cv2.imdecode(png, cv2.IMREAD_COLOR)
    krav(np.array_equal(nybild, bgr), "PNG-bilden skiljer sig från originalet")
    return png.tobytes()


def _mat_kalla(mapp, nr, typ, fil, extra, mata):
    id_ = f"k{nr:03}"
    mal = lokal(mapp / STEG[0] / id_, fil.name)
    digest = _kopiera(fil, mal, extra.get("film"))
    bas = mapp / STEG[1]
    if "man" in extra:
        krav(mal.name.casefold() != "manifest.json", "Källnamn krockar med manifest")
        (mal.parent / "manifest.json").write_bytes(extra["man"])
    kv = dict(
        id=id_,
        ingang=typ,
        fil=mal.name,
        sha256=digest,
        byte=mal.stat().st_size,
        matfil=id_ + ".jsonl",
        provbilder=[],
    )
    if "man" in extra:
        kv["manifest_sha256"] = sha(extra["man"])
    typer = Counter()

    def rad(i, tid, bgr, n):
        resultat = mata(bgr)
        post = dict(kalla=id_, ruta=i, tid_s=tid, resultat=resultat)
        if "referens" in extra:
            post["referens"] = extra["referens"]
            resultat["beslut"] = dict(status="granska", skal=["Separat referensbild"])
        typer[resultat["beslut"]["status"]] += 1
        fp.write(json.dumps(post, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
        if i in {1, (n + 1) // 2, n}:
            namn = f"{id_}-{i}.png"
            (bas / namn).write_bytes(_png(bgr, resultat["bild"]["bgr_sha256"]))
            kv["provbilder"].append(dict(post, png=namn))

    with (bas / kv["matfil"]).open("x", encoding="utf-8", newline="\n") as fp:
        if typ == "film" or "film" in extra:
            meta, pts = video.undersok(mal)
            kv["avkodning"] = meta
            if "film" in extra:
                kv["ospeglad"] = extra["film"].get("ospeglad")
            with video.avkodare(mal, meta, pts) as strom:
                for i, tid, bgr in strom:
                    rad(i, tid, bgr, len(pts))
        else:
            bild = kallor.las(typ, mal)
            kv.update(bild.kalla)
            rad(1, None, bild.pixlar, 1)
    if extra.get("syntetiskt"):
        kv["syntetiskt"] = True
    krav(filhash(mal) == digest, "Ändrad källa under mätningen")
    return dict(
        kv, antal=sum(typer.values()), beslut=dict(typer), matfil_sha256=filhash(bas / kv["matfil"])
    )


def serie(person, version, *, filmer=(), foton=(), kamera=None, hem=HEM):
    with ny(person, version, hem) as (mapp, data):
        kallor, undantag = [], []
        with matning.motor() as (profil, mata):
            data["profil"] = profil
            spara(mapp / STEG[1] / "profil.json", profil)
            for typ, fil, extra in _indata(filmer, foton, kamera):
                if fil is None:
                    undantag.append(extra)
                    continue
                kv = _mat_kalla(mapp, len(kallor) + 1, typ, fil, extra, mata)
                kallor.append(kv)
        krav(kallor, "Inga aktiva källor att mäta")
        data["serie"] = dict(
            kallor=kallor,
            undantag=undantag,
            antal=sum(x["antal"] for x in kallor),
            profil_sha256=profil["sha256"],
        )
        spara(mapp / STEG[1] / "serie.json", data["serie"])


def aterlas(person, version, id_, nummer, hem=HEM):
    return aterlas_flera(person, version, id_, [nummer], hem)[nummer]


def aterlas_flera(person, version, id_, nummer, hem=HEM):
    mapp = katalog(person, version, hem)
    data = kontroll(mapp)
    bas = mapp / STEG[1]
    kvitto = objekt((bas / "serie.json").read_bytes())
    krav(kvitto == data.get("serie"), "Ändrat seriekvitto")
    k = next((x for x in kvitto["kallor"] if x["id"] == id_), None)
    krav(k and nummer and all(type(n) is int and 1 <= n <= k["antal"] for n in nummer),
         "Källa eller ruta saknas")
    val = set(nummer)
    fil = lokal(lokal(mapp / STEG[0], id_), k["fil"])
    krav(filhash(fil) == k["sha256"], "Ändrad källa")
    spar = lokal(bas, k["matfil"])
    krav(filhash(spar) == k["matfil_sha256"], "Ändrade mätvärden")
    with spar.open("rb") as fp:
        poster = {i: objekt(b) for i, b in enumerate(fp, 1) if i in val}
    krav(poster.keys() == val and all(p["kalla"] == id_ and p["ruta"] == n for n, p in poster.items()),
         "Fel bildpost")

    def png(n, bgr):
        bild = poster[n]["resultat"]["bild"]
        krav(bgr.shape == (bild["hojd"], bild["bredd"], 3), "Ändrad bildstorlek")
        return _png(bgr, bild["bgr_sha256"])

    if "avkodning" not in k:
        krav(val == {1}, "Fel bildnummer för ett foto")
        return {1: png(1, kallor.las(k["ingang"], fil).pixlar)}
    meta, tider = video.undersok(fil)
    krav(meta == k["avkodning"], "Ändrad avkodning eller presentationstid")
    svar = {}
    with video.avkodare(fil, meta, tider, sorted(val)) as strom:
        for n, tid, pixlar in strom:
            krav(n in val and tid == poster[n]["tid_s"], "Ändrad avkodning eller presentationstid")
            svar[n] = png(n, pixlar)
    krav(svar.keys() == val, "Saknad bildruta")
    return svar
