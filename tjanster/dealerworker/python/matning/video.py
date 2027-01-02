# Läser en films bilder med FFmpeg, i rätt färg, riktning och tid.
# Speglad ur games (motor/video.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from contextlib import contextmanager
import json
from pathlib import Path
import shutil
import subprocess

import numpy as np

from .filer import krav

HLG = (
    "zscale=transfer=linear:npl=100,format=gbrpf32le,zscale=primaries=bt709,"
    "tonemap=tonemap=hable:desat=0:peak=10,zscale=transfer=iec61966-2-1:range=full,"
    "format=gbrp,format=bgr24"
)
FORMAT = {".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"}


def verktyg(namn):
    exe = shutil.which(namn)
    krav(exe, f"{namn} saknas. Kontrollera installationen av FFmpeg.")
    return exe


def tider(poster):
    senast = -1.0
    for p in poster:
        try:
            t = float(p.get("pts_time"))
        except (ValueError, TypeError):
            t = None
        if t is not None and np.isfinite(t) and t >= 0 and t > senast:
            senast = t
            yield t
        else:
            yield None


def profil(s):
    farg = s.get("color_transfer")
    hlg = farg == "arib-std-b67"
    krav(farg != "smpte2084", "PQ kräver separat verifierad färgomvandling.")
    if hlg:
        krav(
            s.get("color_primaries") == "bt2020" and s.get("color_space") == "bt2020nc",
            "HLG saknar fullständig information om BT.2020.",
        )
    v = next((x["rotation"] for x in s.get("side_data_list", []) if "rotation" in x), 0)
    krav(v % 90 == 0, "Rotationsvinkeln måste vara en multipel av 90 grader.")
    w, h = s["width"], s["height"]
    krav(w > 0 and h > 0 and w * h <= 40_000_000, "Ogiltig filmstorlek")
    if v % 180:
        w, h = h, w
    return dict(
        bredd=w,
        hojd=h,
        rotation=v,
        codec=s.get("codec_name"),
        farg="HLG BT.2020 → sRGB, Hable 1000/100" if hlg else "Standardavkodning till BGR8",
        overforing=farg,
        primarer=s.get("color_primaries"),
        fargmatris=s.get("color_space"),
        filter=HLG if hlg else "format=bgr24",
    )


def undersok(fil):
    krav(fil.is_file() and fil.suffix.lower() in FORMAT, "Okänt filmformat")
    cmd = [
        verktyg("ffprobe"),
        "-v",
        "error",
        "-threads",
        "2",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,width,height,color_primaries,color_transfer,color_space:stream_side_data=rotation:frame=pts_time",
        "-of",
        "json",
        str(fil.resolve()),
    ]
    p = subprocess.run(cmd, capture_output=True)
    krav(not p.returncode and not p.stderr.strip(), "Kunde inte läsa filmen med ffprobe.")
    info = json.loads(p.stdout)
    krav(info.get("streams") and info.get("frames"), "Inga läsbara bildrutor")
    s = profil(info["streams"][0])
    s["ffmpeg"] = (
        subprocess.check_output([verktyg("ffmpeg"), "-version"], timeout=15)
        .splitlines()[0]
        .decode("utf-8", "replace")
    )
    pts = list(tider(info["frames"]))
    s.update(antal=len(pts), okanda_tider=pts.count(None))
    return s, pts


def _kommando(fil, filter_, tid=None):
    return [
        verktyg("ffmpeg"),
        "-v",
        "error",
        "-xerror",
        "-nostdin",
        "-threads",
        "2",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
        *(["-ss", f"{max(0, tid-0.00001):.6f}"] if tid is not None else []),
        "-i",
        str(fil.resolve()),
        "-map",
        "0:v:0",
        "-an",
        "-sn",
        "-dn",
        "-filter_threads",
        "2",
        "-vf",
        filter_,
        *(["-frames:v", "1"] if tid is not None else []),
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "bgr24",
        "-threads",
        "1",
        "-f",
        "rawvideo",
        "pipe:1",
    ]


def forhandsruta(fil, meta, tid):
    if not isinstance(tid, (int, float)) or not np.isfinite(tid) or tid < 0:
        return None
    w, h = meta["bredd"], meta["hojd"]
    krav(0 < w * h <= 40_000_000 and meta["filter"] in (HLG, "format=bgr24"), "Fel filmprofil")
    try:
        p = subprocess.run(_kommando(fil, meta["filter"], tid), capture_output=True, timeout=10)
    except subprocess.TimeoutExpired:
        return None
    if p.returncode or p.stderr.strip() or len(p.stdout) != w*h*3:
        return None
    return np.frombuffer(p.stdout, dtype=np.uint8).reshape(h, w, 3)


@contextmanager
def avkodare(fil, meta, pts, nummer=None):
    w, h = meta["bredd"], meta["hojd"]
    urval = range(1, len(pts) + 1)
    val = ""
    if nummer is not None:
        nummer = nummer if isinstance(nummer, list) else [nummer]
        krav(0 < len(nummer) <= 64 and all(type(n) is int and n in urval for n in nummer)
             and nummer == sorted(set(nummer)), "Felaktigt rutnummer")
        urval = nummer
        val = "select='" + "+".join(f"eq(n,{n-1})" for n in urval) + "',"
    cmd = _kommando(fil, val + meta["filter"])

    def las(p):
        for i in urval:
            b = p.stdout.read(w * h * 3)
            krav(len(b) == w * h * 3, "Filmen tog slut före sista förväntade rutan")
            yield i, pts[i - 1], np.frombuffer(b, dtype=np.uint8).reshape(h, w, 3)
        krav(not p.stdout.read(1) and p.wait() == 0, "Avkodningen avviker från filmens metadata")

    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as p:
        try:
            yield las(p)
        finally:
            if p.poll() is None:
                p.terminate()


def en_ruta(fil: Path, nummer):
    meta, pts = undersok(fil)
    with avkodare(fil, meta, pts, nummer) as strom:
        (rad,) = strom
    return meta, rad
