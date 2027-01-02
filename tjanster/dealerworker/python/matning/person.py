# En mapp per mätning. Den syns först när allt i den är klart.
# Speglad ur games (motor/person.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from contextlib import contextmanager
import os
from pathlib import Path
import re
import shutil
import tempfile

from .filer import byt_namn, filhash, krav, lokal, objekt, spara

STEG = (
    "01-kallor",
    "02-matning",
    "03-urval",
    "04-forlagor",
    "05-form",
    "06-rigg",
    "07-roller",
    "08-export",
)
TITLAR = ("Original", "Mätning", "Bildval", "Förlagor", "3D-form", "Rigg", "Roller", "Export")
HEM = Path(__file__).resolve().parents[1] / "material" / "personer"


def katalog(person, version, rot=HEM):
    for text in (person, version):
        krav(
            isinstance(text, str) and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", text),
            "Välj ett kort id med a–z, 0–9, bindestreck eller understreck",
        )
    rot = Path(rot)
    krav(not rot.is_symlink() and not rot.is_junction(), "Personmappen får inte vara en länk")
    return lokal(lokal(rot, person), version)


def inventera(mapp):
    poster = {}
    for p in sorted(mapp.rglob("*")):
        krav(not p.is_symlink() and not p.is_junction(), "Otillåten länk i personmappen")
        if p.is_file():
            poster[p.relative_to(mapp).as_posix()] = filhash(p)
    return poster


def kontroll(mapp):
    kvitto = objekt(lokal(mapp, "person.json").read_bytes())
    krav(
        kvitto.get("person") == mapp.parent.name and kvitto.get("version") == mapp.name,
        "Person eller version stämmer inte med mappen",
    )
    krav(len(kvitto.get("steg", [])) == len(STEG), "Ofullständig steglista")
    if "fran" in kvitto:
        tidigare = katalog(kvitto["person"], kvitto["fran"]["version"], mapp.parent.parent)
        krav(
            filhash(lokal(tidigare, "person.json")) == kvitto["fran"]["person_sha256"],
            "Föregående kvitto har ändrats",
        )
    for nr, steg in enumerate(STEG):
        rot = lokal(mapp, steg)
        krav(kvitto["steg"][nr]["mapp"] == steg, "Fel stegordning")
        krav(rot.is_dir(), f"Saknar {steg}")
        krav(
            kvitto["steg"][nr]["filer"] == inventera(rot),
            f"Avvikelse i {steg}. Låt versionen vara orörd och skapa en ny.",
        )
    return kvitto


@contextmanager
def ny(person, version, rot=HEM, fran=None):
    mal = katalog(person, version, rot)
    krav(not mal.exists(), "Versionen finns redan. Välj ett nytt versions-id.")
    mal.parent.mkdir(parents=True, exist_ok=True)
    med = Path(tempfile.mkdtemp(prefix=".arbete-", dir=mal.parent))
    try:
        if fran:
            fore = katalog(person, fran, rot)
            data = kontroll(fore)
            gammal = filhash(fore / "person.json")
            for n in STEG:
                shutil.copytree(fore / n, med / n)
            krav(
                all(r["filer"] == inventera(med / n) for n, r in zip(STEG, data["steg"], strict=True)),
                "Källversionen ändrades vid kopiering",
            )
            data.update(fran=dict(version=fran, person_sha256=gammal), version=version)
        else:
            for n in STEG:
                (med / n).mkdir()
            data = dict(schema=1, person=person, version=version, steg=[], paket=[], matningar=[])
        yield med, data
        data["steg"] = [
            dict(mapp=n, namn=namn, filer=inventera(med / n))
            for n, namn in zip(STEG, TITLAR, strict=True)
        ]
        spara(med / "person.json", data)
        krav(not mal.exists(), "Versionen skapades av en annan körning")
        byt_namn(med, mal)
    finally:
        if med.exists():
            shutil.rmtree(med)
