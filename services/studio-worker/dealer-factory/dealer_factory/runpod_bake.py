"""Bakat talklipp via RunPod: ElevenLabs-ljud → talbas ur viloklippet → workerns fil-op "bake" → MP4 + recordedSpeech.

En replik för en dealer per körning (kommandot `cli.py speech-runpod`). Läppsynken görs av
`services/moving-gpu-worker` (MuseTalk, samma renderare som det strömmade talet) och ändrar bara munområdet;
resten av varje ruta är dealerns egen bankruta. Kedjan:

  1. Ljud: ElevenLabs med röst, modell och röstinställningar utifrån (speech.py:s ljudsteg och, med
     OPENAI_API_KEY, avlyssning mot exakt text). Tystnad i början och slutet tas bort; workern lägger själv
     till 0,22 s före och 0,53 s efter (ramkontraktet), så klippet blir talets längd + 0,75 s.
  2. Talbas: en ruteplan över dealerns bank som börjar och slutar på VILA-rutan. Förval `pingpong`: från
     VILA-rutan framåt i viloklippet och samma väg tillbaka (eller bakåt och fram om VILA ligger sent i klippet).
     `vila`: VILA-rutan stilla hela klippet. Ingen ny video behövs; rutorna finns redan i banken.
     `talkropp`: VILA-rutan, fram och tillbaka över dealerns tal-kropp (ett eget klipp i banken: lugn dealer,
     läpparna stängda, små huvud- och axelrörelser, VILA först och sist), VILA-rutan igen.
  3. Fil-op: jobbet går till en RunPod Serverless-endpoint med workerns image och dealerns förberedda bank på
     endpointens volym (MOVING_BANK_STORE). Svaret bär MP4:an (base64) och en attestering av exakt bank, ljud,
     plan och release; allt kontrolleras här innan något skrivs.
  4. Utdata: generated/speech-runpod/<namn>_<replik>-<språk>-1.mp4, speech_declarations.json
     (recordedSpeech schemaVersion 2, embedded-mp4-av, källa och granskning pending) och bake_journal.json.

Inga nycklar skrivs någonstans. Ingenting laddas upp till Admin; det görs som för Act-Two-klippen.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import tarfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .utils import load_json, save_json, sha256_file

# Workerns ramkontrakt (services/moving-gpu-worker/frame_contract.py och contracts.py), speglat; proven jämför dem.
PCM_RATE = 24000
FPS = 24
LEAD_SAMPLES = 5280
TRAIL_SAMPLES = 12720
SAMPLES_PER_FRAME = PCM_RATE // FPS
MAX_FRAMES = 600
MAX_PCM_BYTES = PCM_RATE * 2 * 25
WIDTH, HEIGHT = 1080, 1920
VIDEO_TRACK_ID, AUDIO_TRACK_ID = 1, 2
AUDIO_RATE = 48000
DEFAULT_TTL_SECONDS = 600
RUNPOD_API = "https://api.runpod.ai/v2"
OUTPUT_DIR = Path("generated") / "speech-runpod"
TALBAS_MODES = ("pingpong", "vila", "talkropp")
# ElevenLabs-inställningarna från dagens prov (tal-prov/JOURNAL.md); speech.py:s förval är 0.5/0.85/0.1.
PROVEN_VOICE_SETTINGS = {"stability": 0.6, "similarity_boost": 0.8, "style": 0.0, "use_speaker_boost": True}


def canonical(value: Any) -> str:
    """Samma serialisering som workerns contracts.canonical (planens hash)."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def pcm_frames(byte_count: int) -> int:
    if type(byte_count) is not int or byte_count <= 0 or byte_count % 2:
        raise ValueError("invalid_pcm")
    return (byte_count // 2 + LEAD_SAMPLES + TRAIL_SAMPLES) // SAMPLES_PER_FRAME


# ---------------------------------------------------------------------------- talbas
def talbas_rows(sources: dict[str, Any], total: int, mode: str = "pingpong") -> list[list[Any]]:
    """Ruteplan över bankens tagningar: exakt `total` rutor, första och sista är VILA-rutan."""
    if mode not in TALBAS_MODES:
        raise ValueError("invalid_talbas_mode")
    if not 1 <= total <= MAX_FRAMES:
        raise ValueError("talbas_too_long")
    if mode == "vila":
        return [["vila", 0, total]]
    if mode == "talkropp":
        return talkropp_rows(sources, total)
    rest = sources["rest"]
    clip = next((c for c in sources["clips"] if c["videoId"] == rest["videoId"]), None)
    if clip is None:
        raise ValueError("talbas_rest_clip_missing")
    start, count = rest["frame"], clip["frameCount"]
    reach = (total - 1) // 2
    if start + reach < count:
        direction = 1
    elif start - reach >= 0:
        direction = -1
    else:
        # Viloklippet räcker inte för en så lång replik åt något håll: ingen loop eller fryst ruta i stället.
        raise ValueError("talbas_too_short")
    frames = [start + direction * min(k, total - 1 - k) for k in range(total)]
    return compress_rows("clip-" + rest["videoId"], frames)


def talkropp_clip(sources: dict[str, Any]) -> dict[str, Any]:
    """Bankens tal-kropp: det enda klippet som inte är VILA-rutans viloklipp (make_sources med --talkropp)."""
    others = [c for c in sources["clips"] if c["videoId"] != sources["rest"]["videoId"]]
    if len(others) != 1:
        raise ValueError("talbas_talkropp_missing")
    return others[0]


def talkropp_rows(sources: dict[str, Any], total: int) -> list[list[Any]]:
    """VILA-rutan, sedan fram och tillbaka över tal-kroppen från dess ruta 1, sedan VILA-rutan igen.

    Tal-kroppen är genererad med VILA som första och sista ruta (dealer.mjs, dealer-talkropp-*), så dess ruta 0 är
    VILA-bilden i en annan kodning; planen tar därför viloklippets exakta VILA-ruta i båda ändar (workern kräver
    exakt den rutan, bake_edges_not_rest) och tal-kroppens rutor 1… däremellan. Ingen loop: en replik som är längre
    än tal-kroppen fram och tillbaka nekas (talbas_too_short)."""
    body = talkropp_clip(sources)
    take, count = "clip-" + body["videoId"], body["frameCount"]
    if total <= 2:
        return [["vila", 0, total]]
    middle = total - 2
    if 1 + (middle - 1) // 2 >= count:
        raise ValueError("talbas_too_short")
    frames = [1 + min(k, middle - 1 - k) for k in range(middle)]
    return [["vila", 0, 1], *compress_rows(take, frames), ["vila", 0, 1]]


def compress_rows(take: str, frames: list[int]) -> list[list[Any]]:
    """Stigande följder blir en rad [tagning, första, antal]; allt annat en rad per ruta."""
    rows: list[list[Any]] = []
    for frame in frames:
        if rows and rows[-1][1] + rows[-1][2] == frame:
            rows[-1][2] += 1
        else:
            rows.append([take, frame, 1])
    return rows


def expand_rows(sources: dict[str, Any], rows: list[list[Any]]) -> list[tuple[str, int]]:
    """Planen som (tagning, ruta) per bildruta; 'vila' blir VILA-rutans tagning och ruta."""
    rest_take = "clip-" + sources["rest"]["videoId"]
    out: list[tuple[str, int]] = []
    for take, first, count in rows:
        if take == "vila":
            out.extend([(rest_take, sources["rest"]["frame"])] * count)
        else:
            out.extend((take, frame) for frame in range(first, first + count))
    return out


# ---------------------------------------------------------------------------- bank och jobb
def read_bank(bank_dir: str | Path) -> dict[str, Any]:
    """GPU-förberedelsens utmapp: bank-receipt.json (status prepared) och <workerAvatar>.tar."""
    bank_dir = Path(bank_dir)
    receipt_path = bank_dir / "bank-receipt.json"
    receipt = load_json(receipt_path)
    if receipt.get("status") != "prepared":
        raise ValueError("bank_not_prepared")
    archive = bank_dir / f"{receipt['workerAvatar']}.tar"
    if sha256_file(archive) != receipt.get("avatarSha256"):
        raise ValueError("bank_bytes_changed")
    with tarfile.open(archive, "r:") as tar:
        member = tar.extractfile(f"{receipt['workerAvatar']}/sources.json")
        if member is None:
            raise ValueError("bank_sources_missing")
        sources = json.loads(member.read().decode("utf-8"))
    if (sources.get("sourceSetSha256") != receipt.get("sourceSetSha256") or sources.get("dealerId") != receipt.get("dealerId")
            or sources.get("workerAvatar") != receipt.get("workerAvatar")):
        raise ValueError("bank_sources_changed")
    return {"receipt": receipt, "receiptSha256": sha256_file(receipt_path), "sources": sources,
            "files": {"archive": archive.name, "receipt": receipt_path.name}}


def build_job(bank: dict[str, Any], release_sha256: str, rows: list[list[Any]], pcm: bytes, *,
              request_id: str, ttl_seconds: int = DEFAULT_TTL_SECONDS) -> dict[str, Any]:
    receipt = bank["receipt"]
    if pcm_frames(len(pcm)) != sum(row[2] for row in rows):
        raise ValueError("frame_plan_length_mismatch")
    if len(pcm) > MAX_PCM_BYTES:
        raise ValueError("talbas_too_long")
    return {
        "schemaVersion": 1, "op": "bake", "ttlSeconds": ttl_seconds,
        "binding": {"schemaVersion": 1, "releaseSha256": release_sha256, "dealerId": receipt["dealerId"],
                    "workerAvatar": receipt["workerAvatar"], "sourceSetSha256": receipt["sourceSetSha256"],
                    "avatarSha256": receipt["avatarSha256"], "bankReceiptSha256": bank["receiptSha256"],
                    "requestId": request_id},
        "karta": rows,
        "audio": {"encoding": "s16le", "rate": PCM_RATE, "channels": 1, "sha256": hashlib.sha256(pcm).hexdigest(),
                  "base64": base64.b64encode(pcm).decode("ascii")},
    }


def expected_attestation(job_input: dict[str, Any], job_id: str) -> dict[str, Any]:
    pcm = base64.b64decode(job_input["audio"]["base64"])
    return {**job_input["binding"], "jobId": job_id, "pcmSha256": hashlib.sha256(pcm).hexdigest(),
            "planSha256": hashlib.sha256(canonical(job_input["karta"]).encode()).hexdigest(),
            "frameCount": sum(row[2] for row in job_input["karta"])}


def verify_result(output: Any, job_input: dict[str, Any], job_id: str) -> tuple[bytes, dict[str, Any]]:
    """Workerns svar mot exakt det som skickades. Returnerar (mp4-bytes, videofält utan base64)."""
    if not isinstance(output, dict) or output.get("status") != "complete":
        code = output.get("code") if isinstance(output, dict) else None
        raise RuntimeError(f"Bakningen misslyckades i workern: {code or 'okänt fel'}")
    if output.get("attestation") != expected_attestation(job_input, job_id):
        raise RuntimeError("Workerns attestering stämmer inte med jobbet (bank, ljud, plan, release eller jobb-id).")
    video = dict(output.get("video") or {})
    encoded = video.pop("base64", None)
    try:
        data = base64.b64decode(str(encoded).encode("ascii"), validate=True)
    except (ValueError, UnicodeError) as exc:
        raise RuntimeError("Klippet i svaret är inte giltig base64.") from exc
    total = sum(row[2] for row in job_input["karta"])
    expected = {"schemaVersion": 1, "frameCount": total, "fps": FPS, "width": WIDTH, "height": HEIGHT,
                "videoTrackId": VIDEO_TRACK_ID, "audioTrackId": AUDIO_TRACK_ID, "audioSampleRate": AUDIO_RATE,
                "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}
    if video != expected:
        raise RuntimeError(f"Klippet i svaret stämmer inte med kontraktet: {sorted(k for k in expected if video.get(k) != expected[k])}")
    return data, video


# ---------------------------------------------------------------------------- ljud
def trim_and_convert(src: Path, dst: Path) -> bytes:
    """TTS-ljud → PCM 24 kHz mono s16le utan inledande/avslutande tystnad (under −60 dB)."""
    from .media import run_ffmpeg
    edge = "silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.02"
    r = run_ffmpeg(["-y", "-i", str(src), "-af", f"{edge},areverse,{edge},areverse", "-ac", "1", "-ar", str(PCM_RATE),
                    "-f", "s16le", "-c:a", "pcm_s16le", str(dst)])
    if r.returncode != 0 or not dst.is_file():
        raise RuntimeError(f"Kunde inte göra om ljudet till PCM:\n{r.stderr[-600:]}")
    pcm = dst.read_bytes()
    if not pcm or len(pcm) % 2:
        raise RuntimeError("Ljudet blev tomt efter omvandlingen.")
    return pcm


# ---------------------------------------------------------------------------- RunPod
def runpod_submit(endpoint_id: str, api_key: str, *, timeout_seconds: int = DEFAULT_TTL_SECONDS + 300,
                  poll_seconds: float = 5.0, log: Callable[[str], None] = print) -> Callable[[dict[str, Any]], tuple[str, Any, dict[str, Any]]]:
    """Asynkront jobb (/run) och statusläsning; avbryter jobbet hos RunPod vid tidsgräns."""
    import requests

    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    base = f"{RUNPOD_API}/{endpoint_id}"

    def submit(job_input: dict[str, Any]) -> tuple[str, Any, dict[str, Any]]:
        r = requests.post(f"{base}/run", json={"input": job_input}, headers=headers, timeout=60)
        if not r.ok:
            raise RuntimeError(f"RunPod tog inte emot jobbet: HTTP {r.status_code}")
        job_id = r.json()["id"]
        log(f"RunPod-jobb {job_id} köat")
        deadline = time.monotonic() + timeout_seconds
        while True:
            s = requests.get(f"{base}/status/{job_id}", headers=headers, timeout=60)
            body = s.json() if s.ok else {}
            status = body.get("status")
            if status == "COMPLETED":
                meta = {key: body.get(key) for key in ("delayTime", "executionTime", "workerId")}
                return job_id, body.get("output"), meta
            if status in ("FAILED", "CANCELLED", "TIMED_OUT"):
                output = body.get("output")
                code = output.get("code") if isinstance(output, dict) else None
                raise RuntimeError(f"RunPod-jobbet slutade med {status}: {code or 'ingen kod'}")
            if time.monotonic() > deadline:
                requests.post(f"{base}/cancel/{job_id}", headers=headers, timeout=60)
                raise TimeoutError(f"RunPod-jobbet {job_id} blev inte klart; avbrutet.")
            time.sleep(poll_seconds)

    return submit


# ---------------------------------------------------------------------------- deklaration och utdata
def declaration(*, admin_id: str, line: str, text: str, video_sha256: str, frame_count: int, language: str) -> dict[str, Any]:
    from .speech import recorded_speech_declaration
    return recorded_speech_declaration(dealer_id=admin_id, line_id=line, exact_text=text, video_sha256=video_sha256,
                                       frame_count=frame_count, language=language,
                                       video_track_id=VIDEO_TRACK_ID, audio_track_id=AUDIO_TRACK_ID)


def normalize_container(data: bytes, work: Path) -> bytes:
    """Workerns MP4 med samma spår (stream copy, inget omkodas) men en filmklocka som Admins speltidsmätning godtar.

    Workerimagens ffmpeg skriver ljudspårets edit-lista avrundad i filmklockan 1000: tkhd blir en tick längre än
    edit-listan, och Admins Mät speltid (apps/studio/lib/mp4-media-timing.mjs) nekar klippet med
    studio_media_timing_unsupported (Veras placebets 6 nov: tkhd 2042 mot edit 2041). Med filmklockan 48 000
    (ljudets egen takt, och 1/24 s = 2 000 tick) blir båda spårens längder exakta. Rutor, ljudsampel, spår-ID
    och tidsstämplar är oförändrade; bara behållarens rubriker skrivs om, så SHA-256 ändras och deklarationen
    binds till den nya filen."""
    from .media import run_ffmpeg
    work.mkdir(parents=True, exist_ok=True)
    src, dst = work / "worker-take.mp4", work / "take-normalized.mp4"
    src.write_bytes(data)
    dst.unlink(missing_ok=True)
    r = run_ffmpeg(["-y", "-v", "error", "-nostdin", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0", "-c", "copy",
                    "-movie_timescale", str(AUDIO_RATE), "-movflags", "+faststart", str(dst)])
    if r.returncode != 0 or not dst.is_file():
        raise RuntimeError(f"Kunde inte skriva om klippets behållare:\n{r.stderr[-600:]}")
    return dst.read_bytes()


def write_take(dealer_dir: Path, name: str, line: str, language: str, data: bytes, video: dict[str, Any], *,
               admin_id: str, text: str, journal: dict[str, Any]) -> dict[str, Any]:
    from .speech import speech_file_name
    out = Path(dealer_dir) / OUTPUT_DIR
    out.mkdir(parents=True, exist_ok=True)
    dst = out / speech_file_name(name, line, language)
    normalized = normalize_container(data, out / "_work" / line)
    file_sha256 = hashlib.sha256(normalized).hexdigest()
    tmp = dst.with_name(dst.stem + ".tmp.mp4")
    tmp.write_bytes(normalized)
    if sha256_file(tmp) != file_sha256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("Klippet ändrades när det skrevs till disk.")
    os.replace(tmp, dst)
    journal = {**journal, "workerSha256": video["sha256"], "workerBytes": video["bytes"]}
    video = {**video, "sha256": file_sha256, "bytes": len(normalized)}
    decl = declaration(admin_id=admin_id, line=line, text=text, video_sha256=video["sha256"],
                       frame_count=video["frameCount"], language=language)
    declarations_path = out / "speech_declarations.json"
    declarations = load_json(declarations_path) if declarations_path.is_file() else {}
    declarations[dst.name] = decl
    save_json(declarations_path, declarations)
    journal_path = out / "bake_journal.json"
    entries = load_json(journal_path) if journal_path.is_file() else []
    entries.append({**journal, "file": dst.name, "sha256": video["sha256"], "frameCount": video["frameCount"],
                    "seconds": round(video["frameCount"] / FPS, 4), "at": _now()})
    save_json(journal_path, entries)
    return {"file": str(dst), "declaration": decl, "sha256": video["sha256"], "bytes": video["bytes"]}


def check_local(path: Path, total: int) -> None:
    """Oberoende mätning av det skrivna klippet med dealer-factorys ffmpeg (rutor, mått, ljud, spår-ID)."""
    from .media import probe
    from .speech import track_ids
    info = probe(path)
    ids = track_ids(path)
    if info.frames != total or (info.width, info.height) != (WIDTH, HEIGHT) or abs(info.fps - FPS) > 1e-6 or not info.has_audio:
        raise RuntimeError(f"Klippet mäter fel lokalt: {info} (väntat {total} rutor, 1080x1920, 24 fps, ljud)")
    if ids.get("video") != VIDEO_TRACK_ID or ids.get("audio") != AUDIO_TRACK_ID:
        raise RuntimeError(f"Oväntade spår-ID {ids} (väntat video 1, ljud 2)")


# ---------------------------------------------------------------------------- en replik
def bake_line(*, dealer_dir: Path, name: str, line: str, bank_dir: Path, release_sha256: str, admin_id: str,
              elevenlabs_key: str, voice_id: str, model_id: str, voice_settings: dict[str, Any], openai_key: str = "",
              language: str = "sv", talbas: str = "pingpong",
              submit: Callable[[dict[str, Any]], tuple[str, Any, dict[str, Any]]] | None = None,
              job_out: Path | None = None, result_in: Path | None = None,
              log: Callable[[str], None] = print) -> dict[str, Any]:
    from .speech import SWEDISH_LINES, elevenlabs_tts, speech_matches, transcribe_openai
    if language != "sv":
        raise ValueError("Bara svenska repliker finns i Dealer Factory (SWEDISH_LINES).")
    text = SWEDISH_LINES[line]
    work = Path(dealer_dir) / OUTPUT_DIR / "_work" / line
    work.mkdir(parents=True, exist_ok=True)
    saved_job = work / "job.json"
    voice = {"provider": "elevenlabs", "voiceId": voice_id, "modelId": model_id, "settings": voice_settings}
    if result_in:
        envelope = load_json(saved_job)
        job_id, job_input = envelope["id"], envelope["input"]
        output, meta = load_json(result_in), {}
        heard = envelope.get("heard")
    else:
        bank = read_bank(bank_dir)
        heard = None
        for attempt in range(1, 4):
            mp3 = elevenlabs_tts(elevenlabs_key, voice_id, text, work / "tts.mp3", model_id=model_id,
                                 voice_settings=voice_settings)
            if not openai_key:
                break
            heard = transcribe_openai(openai_key, mp3, language)
            if speech_matches(heard, text):
                break
            log(f"{line}: talet blev \"{heard}\" – gör om ({attempt}/3)")
        else:
            raise RuntimeError(f"Talet stämmer inte med texten efter 3 försök (senast: \"{heard}\")")
        pcm = trim_and_convert(mp3, work / "speech.pcm")
        total = pcm_frames(len(pcm))
        rows = talbas_rows(bank["sources"], total, talbas)
        request_id = f"{name[:40]}-{line}-{secrets.token_hex(4)}"
        job_input = build_job(bank, release_sha256, rows, pcm, request_id=request_id)
        log(f"{line}: tal {len(pcm) / 2 / PCM_RATE:.2f} s → klipp {total} rutor ({total / FPS:.2f} s), talbas {talbas}")
        if job_out or submit is None:
            job_id = f"local-{secrets.token_hex(8)}"
            save_json(saved_job, {"id": job_id, "input": job_input, "heard": heard, "voice": voice})
            if job_out:
                save_json(job_out, {"id": job_id, "input": job_input})
            log(f"Jobbet sparat ({saved_job}). Kör det i workerns image och ge svaret med --result-in.")
            return {"status": "job-written", "job": str(job_out or saved_job)}
        save_json(saved_job, {"id": "pending", "input": job_input, "heard": heard, "voice": voice})
        job_id, output, meta = submit(job_input)
        save_json(saved_job, {"id": job_id, "input": job_input, "heard": heard, "voice": voice})
    data, video = verify_result(output, job_input, job_id)
    binding = job_input["binding"]
    journal = {"line": line, "language": language, "text": text, "heard": heard, "voice": voice, "talbas": talbas,
               "runpod": {"jobId": job_id, **meta}, "requestId": binding["requestId"],
               "releaseSha256": binding["releaseSha256"], "bank": {key: binding[key] for key in
                   ("dealerId", "workerAvatar", "sourceSetSha256", "avatarSha256", "bankReceiptSha256")},
               "pcmSha256": output["attestation"]["pcmSha256"], "planSha256": output["attestation"]["planSha256"],
               "ttsCharacters": len(text)}
    written = write_take(Path(dealer_dir), name, line, language, data, video, admin_id=admin_id, text=text, journal=journal)
    check_local(Path(written["file"]), video["frameCount"])
    log(f"{line}: klart → {written['file']} ({video['frameCount']} rutor, {video['bytes']} B)")
    return {"status": "done", **written}


def default_release_sha256() -> str | None:
    """Workerns releaseidentitet ur repot (services/moving-gpu-worker/release.json), om den finns bredvid."""
    path = Path(__file__).resolve().parents[3] / "moving-gpu-worker" / "release.json"
    if not path.is_file():
        return None
    return load_json(path).get("releaseSha256")


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


__all__ = ["bake_line", "build_job", "compress_rows", "default_release_sha256", "expand_rows", "pcm_frames", "read_bank",
           "runpod_submit", "talbas_rows", "talkropp_clip", "talkropp_rows", "verify_result", "PROVEN_VOICE_SETTINGS",
           "TALBAS_MODES"]
