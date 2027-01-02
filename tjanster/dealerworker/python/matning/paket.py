# Vinklarna ur personunderlaget, och läsningen av kamerans lista.
# Speglad ur games (motor/paket.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
from hashlib import sha256
from pathlib import Path

from .filer import kontrollerad, krav, las_bild, lokal, objekt, sha, tal
from .omtag import bildposter

UNDERLAG = objekt((Path(__file__).resolve().parent / "personunderlag.json").read_bytes())
VINKLAR = {p["id"]: p["grader"] for p in UNDERLAG["portratt"]}
MIN_AVSTAND = UNDERLAG["minAvstand"]
STEG = {"rakt-fram": "rakt_fram", "overkropp": "kropp_overkropp",
        "hel-kropp": "kropp_hel_fram", "handryggar": "bada_handryggar", "handflator": "bada_handflator"}
PLATSER = [*VINKLAR, *(p["id"] for p in UNDERLAG["extra"])]
FILER = {p: f"{i:02}-{p}.jpg" for i, p in enumerate(PLATSER, 1)}
INGANGAR = ("kamera", "film", "foton")


def manifest(data, *, tillat_film=False):
    m = objekt(data)
    for k in ("bilder", "steg", "filmer"):
        grupp = m.get(k, [])
        krav(isinstance(grupp, list) and all(isinstance(b, dict) for b in grupp),
             f"Ogiltig lista i manifestet, {k}")
    if tillat_film and m.get("filmer"):
        m.setdefault("bilder", [])
    else:
        krav(m.get("bilder"), "Inga källbilder i manifestet")
    for rad in m["bilder"]:
        krav(isinstance(rad.get("fil"), str) and isinstance(rad.get("steg", ""), str),
             "Ogiltig bildpost")
        krav(type(rad.get("ersatt", False)) is bool, "Ogiltig omtagsuppgift")
        for nyckel in ("sha256", "id", "delsteg"):
            krav(rad.get(nyckel) is None or isinstance(rad[nyckel], str), "Ogiltig bildidentitet")
    for steg in m.get("steg", []):
        krav(isinstance(steg.get("id"), str), "Felaktigt stegnamn")
    return m


def syntetisk_kalla(m, post):
    session = m.get("session") or {}
    filer = m.get("filer") or {}
    fil = filer.get(post.get("fil")) if isinstance(filer, dict) else None
    return bool(m.get("syntetiskt") or post.get("syntetiskt")
                or isinstance(session, dict) and session.get("test")
                or isinstance(fil, dict) and fil.get("syntetiskt"))


def original(rot, m, namn):
    fil = lokal(rot, namn)
    radpar = [(b, fel) for b, fel in bildposter(m) if b["fil"] == namn]
    krav(len(radpar) == 1, "Källposten saknas eller är tvetydig")
    b, fel = radpar[0]
    krav(not fel, f"Ogiltig källpost, {fel}")
    data = fil.read_bytes()
    kontrollerad(data, b)
    for gammal in m["bilder"]:
        if gammal.get("ersatt") and not gammal.get("sha256"):
            krav(sha(lokal(rot, gammal["fil"]).read_bytes()) != b["sha256"],
                 "Kopia av ersatt bild")
    return b, data


def kontrollera_plats(p, rad, k, storlek, tidigare):
    krav(k.get("steg") == STEG.get(p, "vridning"), f"{p} hör till ett annat steg")
    for bild in (rad, k):
        for namn, pixlar in zip(("bredd", "hojd"), storlek):
            if namn in bild:
                krav(type(bild[namn]) is int and bild[namn] == pixlar, f"Fel {namn} i {p}")
    if "skarpa" in k and "skarpa" in rad:
        krav(k["skarpa"] == rad["skarpa"], f"Motsägande skärpa i {p}")
    if p not in VINKLAR:
        return None
    vinkel = k.get("vinkel") or {}
    krav(isinstance(vinkel, dict), "Ogiltig källvinkel")
    yaw = vinkel.get("yaw")
    krav(vinkel.get("uppmatt", True) is True and tal(yaw) and tal(rad.get("yaw"))
         and rad["yaw"] == yaw, f"Fel källvinkel i {p}")
    krav(k.get("ospeglad") is True and rad.get("ospeglad", True) is True,
         f"Okänd eller fel spegling i {p}")
    mal = VINKLAR[p]
    krav(abs(yaw - mal) <= (8 if mal == 0 else 10), f"Fel sida eller vinkel i {p}")
    krav(all(abs(yaw - v) >= MIN_AVSTAND for v in tidigare), f"För nära en annan vy i {p}")
    tidigare.append(yaw)
    return yaw


def las_paket(rot: Path):
    rot = Path(rot).resolve(strict=True)
    underlag = lokal(rot, "underlag.json").read_bytes()
    matfil = lokal(rot, "manifest.json").read_bytes()
    u, m = objekt(underlag), manifest(matfil)
    krav(u.get("typ") == "dockunderlag" and type(u.get("schema")) is int
         and u["schema"] == 1, "Förväntade dockunderlag i schema 1")
    krav(m.get("ingang") in INGANGAR, "Okänd ingång")
    krav(isinstance(m.get("session"), dict) and isinstance(u.get("skanning"), str)
         and u["skanning"] and m["session"].get("id") == u["skanning"], "Fel session")
    krav(isinstance(u.get("bilder"), list), "Bildlistan i kvittot saknas")
    kalla = lokal(rot, "kalla")
    krav(kalla.is_dir(), "Katalogen kalla saknas")
    rader = {}
    for rad in u["bilder"]:
        krav(isinstance(rad, dict), "Ogiltig bildrad")
        p = rad.get("plats")
        krav(isinstance(p, str) and p in FILER and p not in rader, "Okänd eller dubblerad plats")
        krav(rad.get("fil") == FILER[p], f"Fel filnamn i {p}")
        rader[p] = rad
    luckor = [p for p in PLATSER if p not in rader]
    saknas = u.get("saknas")
    krav(isinstance(saknas, list) and all(isinstance(p, str) for p in saknas)
         and sorted(saknas) == sorted(p for p in luckor if p != "hel-kropp"),
         "Luckorna i kvittot stämmer inte")
    krav(u.get("bara_ansiktet") is (not ({"overkropp", "hel-kropp"} & rader.keys())),
         "Uppgift om kropp stämmer inte")
    bilder, poster, vinklar, par = {}, [], [], []
    syntetiskt = bool(m.get("syntetiskt") or u.get("syntetiskt") or m["session"].get("test"))
    for plats in PLATSER:
        if plats not in rader:
            continue
        rad = rader[plats]
        k, data = original(rot, m, rad.get("ur"))
        kontrollerad(data, rad)
        krav(data == lokal(kalla, FILER[plats]).read_bytes(), f"Fel innehåll i {plats}")
        krav(k["sha256"] not in bilder, "Samma bild fyller flera platser")
        bild, _ = las_bild(data, paket=True)
        yaw = kontrollera_plats(plats, rad, k, bild.size, vinklar)
        kvalitet = k.get("kvalitet") or {}
        krav(isinstance(kvalitet, dict), "Ogiltiga mätuppgifter")
        poster.append(dict(plats=plats, fil=FILER[plats], ur=k["fil"], steg=k["steg"],
                           sha256=k["sha256"], byte=len(data), bredd=bild.width, hojd=bild.height,
                           yaw=yaw, skarpa=k.get("skarpa"), kallbesked=kvalitet.get("besked"),
                           status="endast_prov" if syntetiskt else "granska"))
        bilder[k["sha256"]] = data
        par.append((plats, k["sha256"]))
    identitet = sha256(json.dumps(par, separators=(",", ":")).encode()).hexdigest()
    resultat = dict(ingang=m["ingang"], syntetiskt=syntetiskt, underlag_sha256=sha(underlag),
                    manifest_sha256=sha(matfil), urval_sha256=identitet, bilder=poster,
                    luckor=luckor, saknas=saknas, har_front="rakt-fram" in rader)
    return resultat, bilder
