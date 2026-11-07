"""ffmpeg-hjälpare: mätning, ruteexakt klippning, bildrutor och kontaktark.

Använder ffmpeg-binären från imageio-ffmpeg, annars ffmpeg på PATH (ingen ffprobe behövs).
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from dataclasses import dataclass, asdict
from pathlib import Path


def ffmpeg_exe() -> str:
    # imageio-ffmpeg först (workerns image); utan paketet ffmpeg på PATH (stationären saknar paketet).
    try:
        import imageio_ffmpeg
    except ImportError:
        found = shutil.which("ffmpeg")
        if not found:
            raise RuntimeError("Varken imageio-ffmpeg eller ffmpeg på PATH finns.")
        return found
    return imageio_ffmpeg.get_ffmpeg_exe()


def tradar() -> int | None:
    """SNABBLAGE_TRADAR (studio-workerns stegmiljö, kinds/snabblage.mjs threadEnv): containerns kvot i trådar, annars None."""
    t = os.environ.get("SNABBLAGE_TRADAR", "")
    return int(t) if t.isdigit() and 0 < int(t) < 1000 else None


def med_tradar(args: list[str]) -> list[str]:
    """ffmpeg-argument (utan programmet) med trådarna begränsade till tradar(): -threads före varje indata och före utdatat,
    och filtrens trådar (som snabblägets util.mjs ffmpegTradar). Utan gräns, utan indata eller med -threads: oförändrade."""
    n = tradar()
    if not n or "-i" not in args or "-threads" in args:
        return list(args)
    out: list[str] = []
    for i, a in enumerate(args):
        if a == "-i" or (i == len(args) - 1 and args[i - 1] != "-i"):
            out += ["-threads", str(n)]
        out.append(a)
    return ["-filter_threads", str(n), "-filter_complex_threads", str(n), *out]


def _run(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run([ffmpeg_exe(), "-hide_banner", *med_tradar(args)], capture_output=True, text=True, encoding="utf-8", errors="replace")


run_ffmpeg = _run


def resize_image(src: str | Path, dst: str | Path, width: int, height: int) -> Path:
    """Skalar och centrumbeskär en bild till exakt width x height (PNG)."""
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    r = _run(["-y", "-i", str(src), "-vf",
              f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}",
              "-frames:v", "1", str(dst)])
    if r.returncode != 0 or not dst.exists():
        raise RuntimeError(f"Kunde inte skala {src}:\n{r.stderr[-800:]}")
    return dst


@dataclass
class VideoInfo:
    width: int
    height: int
    fps: float
    frames: int
    has_audio: bool
    codec: str

    def to_dict(self) -> dict:
        return asdict(self)


_STREAM_RE = re.compile(r"Stream #\d+:\d+.*?: Video: (\w+).*?,\s*(\d{2,5})x(\d{2,5})")
_FPS_RE = re.compile(r"(\d+(?:\.\d+)?) fps")
_FRAME_RE = re.compile(r"frame=\s*(\d+)")


def probe(path: str | Path) -> VideoInfo:
    """Mäter mått, fps, ruteantal (genom att räkna avkodade paket) och ljudspår."""
    p = str(path)
    # Avkodar hela videoströmmen (ingen -c copy: då skriver nyare ffmpeg inget frame=-tal).
    r = _run(["-i", p, "-map", "0:v:0", "-an", "-f", "null", "-"])
    err = r.stderr
    m = _STREAM_RE.search(err)
    if not m:
        raise RuntimeError(f"Kunde inte läsa videoström i {p}:\n{err[-800:]}")
    codec, w, h = m.group(1), int(m.group(2)), int(m.group(3))
    fm = _FPS_RE.search(err)
    fps = float(fm.group(1)) if fm else 0.0
    frames = [int(x) for x in _FRAME_RE.findall(err)]
    has_audio = ": Audio:" in err
    return VideoInfo(width=w, height=h, fps=fps, frames=frames[-1] if frames else 0, has_audio=has_audio, codec=codec)


def pad_frames(src: str | Path, dst: str | Path, fps: int, extra: int) -> VideoInfo:
    """Förlänger en video med `extra` kopior av sista rutan (stilla i posen), omkodad som cut_frames. Nyckelbilderna i par
    (snabblagets nyckelbilder.mjs): Runway tar en nyckelbild bara inom källans längd i hela sekunder nedåt."""
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    want = probe(src).frames + int(extra)
    r = _run(["-y", "-i", str(src), "-vf", f"tpad=stop_mode=clone:stop={int(extra)},setpts=N/{fps}/TB", "-r", str(fps),
              "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", "-bf", "0", "-movflags", "+faststart", str(dst)])
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg misslyckades för {dst.name}:\n{r.stderr[-1200:]}")
    info = probe(dst)
    if info.frames != want:
        raise RuntimeError(f"{dst.name}: fick {info.frames} rutor, väntade {want}")
    return info


def trim_frames(src: str | Path, dst: str | Path, fps: int, frames: int) -> VideoInfo:
    """De första `frames` rutorna: stream-copy (ingen ny kodning); ger det inte exakt rätt rutantal (B-rutor i
    avkodningsordning) kodas de om som cut_frames."""
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    r = _run(["-y", "-i", str(src), "-map", "0:v:0", "-frames:v", str(int(frames)), "-c", "copy", "-an", "-movflags", "+faststart", str(dst)])
    if r.returncode == 0 and dst.exists() and probe(dst).frames == int(frames):
        return probe(dst)
    return cut_frames(src, dst, fps, 0, int(frames))


def cut_frames(src: str | Path, dst: str | Path, fps: int, start_frame: int, end_frame_exclusive: int) -> VideoInfo:
    """Klipper ut [start_frame, end_frame_exclusive) ruteexakt genom omkodning
    (H.264, yuv420p, tyst, faststart). Verifierar ruteantalet efteråt."""
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    want = end_frame_exclusive - start_frame
    if want <= 0:
        raise ValueError("Tomt segment")
    vf = f"select='between(n\\,{start_frame}\\,{end_frame_exclusive - 1})',setpts=N/{fps}/TB"
    r = _run([
        "-y", "-i", str(src),
        "-vf", vf, "-r", str(fps),
        "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(dst),
    ])
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg misslyckades för {dst.name}:\n{r.stderr[-1200:]}")
    info = probe(dst)
    if info.frames != want:
        raise RuntimeError(f"{dst.name}: fick {info.frames} rutor, väntade {want}")
    return info


def extract_frame(src: str | Path, frame: int, dst: str | Path) -> Path:
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    r = _run(["-y", "-i", str(src), "-vf", f"select='eq(n\\,{frame})'", "-frames:v", "1", str(dst)])
    if r.returncode != 0 or not dst.exists():
        raise RuntimeError(f"Kunde inte ta ut ruta {frame} ur {src}:\n{r.stderr[-800:]}")
    return dst


def contact_sheet(src: str | Path, dst: str | Path, frames: int, columns: int = 5, width: int = 216) -> Path:
    """Kontaktark med jämnt fördelade rutor (första och sista ingår)."""
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    n = max(2, min(columns, frames))
    idx = sorted({round(i * (frames - 1) / (n - 1)) for i in range(n)})
    sel = "+".join(f"eq(n\\,{i})" for i in idx)
    r = _run([
        "-y", "-i", str(src),
        "-vf", f"select='{sel}',scale={width}:-2,tile={len(idx)}x1:padding=4:color=white",
        "-frames:v", "1", "-q:v", "3", str(dst),
    ])
    if r.returncode != 0:
        raise RuntimeError(f"Kontaktark misslyckades för {src}:\n{r.stderr[-800:]}")
    return dst
