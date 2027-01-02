# Mäter en persons bilder och film, och väljer den bästa bilden per vinkel och personens egna miner:
#   python -I -B mat_person.py <mapp med filerna> <mapp för svaret>
#
# Metoden ligger i matning/, som är speglad ur games. Här är bara ordningen: en mätning per fil, urvalet över alla, och de
# valda bilderna som egna filer. Svaret är matning.json. matPersonen i kor.ts startar programmet, och läser svaret.
#
# Svaret nämner en fil med det namn som den har i mappen, och inget annat om den. Kopiorna som mätningen gör tas bort.
import json
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from contextlib import nullcontext
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from matning import matning, serie, urval, video
from matning.filer import filhash, krav, spara
from matning.paket import UNDERLAG, VINKLAR

PERSON = "person"


class Matfel(Exception):
    """Mätaren gick sönder. Det är inte filens fel."""


def datorns_fel(fel):
    """En full disk, ett minne som tog slut eller ett program som inte svarar. En trasig bild ger ett OSError utan nummer."""
    return isinstance(fel, (Matfel, MemoryError, subprocess.SubprocessError)) or (isinstance(fel, OSError) and fel.errno is not None)


def mat_filerna(filer, hem):
    """En mätning per fil, så att en fil som inte går att läsa bara fäller sig själv. Modellerna läses en gång."""
    kallor, olasta = {}, []
    with matning.motor() as (profil, mata):
        ansikten = Counter()

        def en_bild(bgr):
            try:
                svar = mata(bgr)
            except Exception as fel:
                raise Matfel("Mätningen av en bild gick sönder.") from fel
            ansikten[min(svar["portratt"]["ansikten"], 2)] += 1
            return svar

        serie.matning.motor = lambda: nullcontext((profil, en_bild))
        for nr, fil in enumerate(filer, 1):
            version = f"f{nr:04}"
            ansikten.clear()
            try:
                slag = next((slag for slag in ("foton", "film") if fil.suffix in UNDERLAG[slag]), None)
                krav(slag, "Filtypen går inte att mäta.")
                serie.serie(PERSON, version, hem=hem, **{"filmer" if slag == "film" else "foton": [fil]})
            except Exception as fel:
                # Ett foto kan vara trasigt på många sätt, så bara datorns fel stannar steget. Då kan jobbet göras om.
                if datorns_fel(fel):
                    raise
                # Bara mätningens egna meningar visas. Ett annat fel kan bära en sökväg.
                olasta.append(dict(fil=fil.name, skal=str(fel) if type(fel) is ValueError else "Filen gick inte att läsa."))
                continue
            kalla, = json.loads((hem / PERSON / version / "person.json").read_bytes())["serie"]["kallor"]
            kallor[version] = dict(fil=fil.name, sha256=kalla["sha256"], bilder=kalla["antal"], medAnsikte=ansikten[1], flerAnsikten=ansikten[2])
    return profil["sha256"], kallor, olasta


def spara_bilderna(valda, rader, kallor, hem, ut):
    """Skriver de valda bilderna, punkt för punkt som de mättes, och ger uppgifterna om var och en."""
    nummer = defaultdict(list)
    for id_ in valda.values():
        version, kalla, nr = id_.split("/")
        nummer[version, kalla].append(int(nr))
    png = {(*plats, nr): data for plats, lista in nummer.items() for nr, data in serie.aterlas_flera(PERSON, *plats, lista, hem).items()}
    svar = {}
    for namn, id_ in valda.items():
        version, kalla, nr = id_.split("/")
        fil, rad = ut / f"{namn}.png", rader[id_]
        fil.write_bytes(png[version, kalla, int(nr)])
        svar[namn] = dict(fil=fil.name, sha256=filhash(fil), kalla=kallor[version]["fil"], bild=int(nr), tid=rad["tid_s"], yaw=rad["yaw"],
                          pitch=rad["pitch"], roll=rad["roll"], ansiktshojd=rad["ansiktshojd_px"], skarpa=rad["skarpa"], anmarkningar=rad["skal"])
    return svar


def main(underlag, ut):
    for program in ("ffmpeg", "ffprobe"):
        video.verktyg(program)
    with tempfile.TemporaryDirectory(prefix="arbete-", dir=ut) as arbete:
        hem = Path(arbete) / "personer"
        profil, kallor, olasta = mat_filerna(sorted(underlag.iterdir()), hem)
        val = urval.las(PERSON, hem)
        valda = {f"{vinkel}-{nr}": id_ for vinkel, bast in val["forslag"].items() for nr, id_ in enumerate([bast, *val["reserver"][vinkel]], 1)}
        # Munnen läser inte ett sänkt huvud. Utan en bild rakt fram finns inget att jämföra en min med.
        miner = {steg.replace("_", "-"): id_ for steg, id_ in val["referenser"].items() if steg != "huvud_ner"} if "rakt-fram-1" in valda else {}
        bilder = spara_bilderna(valda | miner, {rad["id"]: rad for rad in val["rader"]}, kallor, hem, ut)
    spara(ut / "matning.json", dict(
        metod=val["metod"], profil=profil, kallor=list(kallor.values()), olasta=olasta,
        vinklar=[dict(vinkel=vinkel, grader=grader, bilder=[bilder[namn] for namn in valda if namn.rsplit("-", 1)[0] == vinkel]) for vinkel, grader in VINKLAR.items()],
        miner=[dict(min=namn, **bilder[namn]) for namn in miner]))


if __name__ == "__main__":
    main(*(Path(del_).resolve(strict=True) for del_ in sys.argv[1:3]))
