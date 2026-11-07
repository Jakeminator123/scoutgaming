"""Talklipp: dealerns repliker, läppsynkade på dealerns eget viloklipp (1080x1920, VILA in och ut).

Kedja (verifierad skarpt på palma-man 2026-10-29):
  0. En gång per dealer: Runway-avatar av dealerns VILA-bild (POST /v1/avatars, imageProcessing none).
  1. Tal per replik: ElevenLabs (röst-id + ELEVENLABS_API_KEY) eller Runway TTS (eleven_v3, förvald röst).
     Ljudet får 0,25 s tystnad före och 0,4 s efter (minst 3,2 s: Act-Two kräver ≥ 3 s referens).
  2. Talhuvud: Runway avatar_videos (gwm1_avatars) med ljudet -> liggande huvudbild som talar (1088x704).
  3. Act-Two: talhuvudets ansikte läggs på dealerns viloklipp (character = viloklippet i loop,
     bodyControl av) -> 1080x1920, hel kropp vid bordet, munnen synkad.
  4. Efterarbete: exakt 24 fps; längden avrundas uppåt till hela viloklipp så att klippet slutar där
     viloklippet börjar om (sömlös VILA); första 3 och sista 6 rutorna tonas mot viloklippet; originalljudet
     som AAC-spår 2 (video = spår 1).
Utdata: generated/speech/<namn>_<replik>-sv-1.mp4, qa/speech_<replik>.jpg och generated/speech/speech_manifest.json
med en färdig recordedSpeech-deklaration (schemaVersion 2, embedded-mp4-av) per klipp för Admin.
"""
from __future__ import annotations

import copy
import json
import math
import os
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import requests

from .media import contact_sheet, extract_frame, probe, run_ffmpeg
from .runway_dev import RunwayDevClient, RunwayError
from .utils import load_json, save_json, sha256_file

SPEECH_LANGUAGE = "sv"
TAKE_ID = "take-1"   # repots recorded-speech.mjs: takeId måste börja med en bokstav (^[a-z][a-z0-9_-]*$)
FPS = 24
# Repots NATIVE_ROOM_SPEECH_SLOTS (packages/presentation/contracts/native-room-game-budget.mjs): krävs för delat bord.
REQUIRED_SPEECH_LINES = ["blackjack", "dealerblackjack", "dealerbust", "double", "goodluck",
                         "insurance", "lose", "placebets", "push", "win"]
# Ordagrant repots svenska mallar (packages/presentation/contracts/studio-speech.mjs).
SWEDISH_LINES = {
    "greeting": "Välkommen till Privé Blackjack. Slå dig ner, jag är din dealer i kväll.",
    "placebets": "Lägg era insatser, tack.",
    "goodluck": "Insatserna är stängda. Lycka till vid mitt bord!",
    "insurance": "Försäkringen är öppen. Vill du försäkra din hand?",
    "peek": "Låt mig ta en titt på min hand.",
    "blackjack": "Blackjack! Vackert spelat. Grattis!",
    "bust": "Över tjugoett. Tyvärr, den handen är över.",
    "dealerbust": "Dealern är över tjugoett! Grattis, bordet vinner.",
    "win": "Bra spelat! Njut av din vinst.",
    "lose": "Dealern vinner den här gången. Bättre lycka nästa runda.",
    "push": "Det är lika. Din insats betalas tillbaka.",
    "dealerblackjack": "Dealern har blackjack. Den här rundan går till huset.",
    "sidebet": "Ditt sidospel ger vinst! Snyggt gjort.",
    "chatter1": "Korten har varit snälla i kväll.",
    "chatter2": "Ta god tid på dig. Det är ingen brådska vid mitt bord.",
    "farewell": "Tack för att du spelade med mig. Välkommen tillbaka snart.",
    "double": "Du dubblar. Ett kort, nu gör vi det bästa av det.",
}
_DEDICATED = {"goodluck", "insurance", "double"}  # repots speechSlotEventId: övriga ligger under speak.other

LEAD_SECONDS = 0.25
TAIL_SECONDS = 0.40
MIN_REFERENCE_SECONDS = 3.2
FADE_IN_FRAMES = 3
FADE_OUT_FRAMES = 6
AVATAR_MODEL = "gwm1_avatars"
ACT_TWO_RATIO = "720:1280"
ACT_TWO_CREDITS_PER_SECOND = 6      # uppmätt: 20 krediter för 3,2 s
AVATAR_VIDEO_CREDITS = 2            # uppmätt: 2 krediter för 3,2 s
AVATAR_SETUP_CREDITS = 50           # uppmätt: röst + avatar ~50 krediter (engång)
ELEVENLABS_HOST = "https://api.elevenlabs.io"
ELEVENLABS_MODEL = "eleven_multilingual_v2"
# Förval; modell och röstinställningar kan ges utifrån (runpod_bake / cli.py speech-runpod), som i talprovet 6 nov.
ELEVENLABS_VOICE_SETTINGS = {"stability": 0.5, "similarity_boost": 0.85, "style": 0.1, "use_speaker_boost": True}
RUNWAY_TTS_MODEL = "eleven_v3"
RUNWAY_FALLBACK_VOICE = "vincent"   # avatarens röst (live-preset, gemener) – används inte när ljudet skickas in
RUNWAY_TTS_VOICE = "Vincent"        # Runway TTS (eleven_v3) har versala namn i specen
MAX_PARALLEL_LINES = 3


def speech_slot(line_id: str) -> dict[str, str]:
    return {"eventId": f"speak.{line_id}" if line_id in _DEDICATED else "speak.other", "situation": line_id}


def speech_file_name(dealer: str, line_id: str, language: str = SPEECH_LANGUAGE) -> str:
    """Repots namnregel för tal: <replik>[-<språk>][-<tagning>] (clip-naming.mjs), med dealerprefix."""
    return f"{dealer}_{line_id}-{language}-1.mp4"


def estimate_speech_credits(lines: list[str], need_avatar: bool, seconds_per_line: float = 4.0) -> int:
    per = AVATAR_VIDEO_CREDITS + ACT_TWO_CREDITS_PER_SECOND * seconds_per_line
    return int(round(len(lines) * per + (AVATAR_SETUP_CREDITS if need_avatar else 0)))


def recorded_speech_declaration(*, dealer_id: str, line_id: str, exact_text: str, video_sha256: str, frame_count: int,
                                language: str = SPEECH_LANGUAGE, take_id: str = TAKE_ID, fps: int = FPS,
                                video_track_id: int = 1, audio_track_id: int = 2) -> dict[str, Any]:
    """recordedSpeech schemaVersion 2 (embedded-mp4-av) exakt som repots recorded-speech.mjs kräver.

    Källkontroll och granskning är 'pending': Admin sätter källan vid Mät speltid och en människa godkänner."""
    return {
        "schemaVersion": 2, "sourceKind": "embedded-mp4-av", "dealerId": dealer_id, "lineId": line_id, "takeId": take_id,
        "language": language, "exactText": exact_text, "videoSha256": video_sha256, "fps": fps, "frameCount": frame_count,
        "videoTrackId": video_track_id, "audioTrackId": audio_track_id, "entryPose": "VILA", "exitPose": "VILA",
        "source": {"status": "pending"}, "review": {"status": "pending"},
    }


# ---------------------------------------------------------------------------- ljud
def elevenlabs_tts(api_key: str, voice_id: str, text: str, dst: Path, model_id: str = ELEVENLABS_MODEL,
                   voice_settings: dict[str, Any] | None = None) -> Path:
    url = f"{ELEVENLABS_HOST}/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128"
    body = {"text": text, "model_id": model_id, "voice_settings": {**ELEVENLABS_VOICE_SETTINGS, **(voice_settings or {})}}
    last = ""
    for attempt in range(5):
        try:
            r = requests.post(url, json=body, headers={"xi-api-key": api_key, "accept": "audio/mpeg"}, timeout=120)
        except (requests.ConnectionError, requests.Timeout) as exc:
            last = str(exc)
            time.sleep(2 ** attempt)
            continue
        if r.status_code in (429, 500, 502, 503, 504):
            last = f"{r.status_code}"
            time.sleep(2 ** attempt)
            continue
        if not r.ok:
            raise RuntimeError(f"ElevenLabs {r.status_code}: {r.text[:300]}")
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(r.content)
        return dst
    raise RuntimeError(f"ElevenLabs svarar inte: {last}")


def transcribe_openai(api_key: str, audio: Path, language: str = SPEECH_LANGUAGE) -> str:
    """Avlyssning (OpenAI gpt-4o-transcribe) – används för att kontrollera att talet är exakt texten."""
    mime = "audio/mpeg" if audio.suffix == ".mp3" else "audio/wav" if audio.suffix == ".wav" else "audio/mp4"
    last = ""
    for attempt in range(4):
        try:
            with audio.open("rb") as fh:
                r = requests.post("https://api.openai.com/v1/audio/transcriptions", headers={"Authorization": f"Bearer {api_key}"},
                                  data={"model": "gpt-4o-transcribe", "language": language},
                                  files={"file": (audio.name, fh, mime)}, timeout=120)
        except (requests.ConnectionError, requests.Timeout) as exc:
            last = str(exc)
            time.sleep(2 ** attempt)
            continue
        if r.status_code in (429, 500, 502, 503, 504):
            last = str(r.status_code)
            time.sleep(2 ** attempt)
            continue
        r.raise_for_status()
        return str(r.json().get("text", "")).strip()
    raise RuntimeError(f"Avlyssningen svarar inte: {last}")


def spoken_words(text: str) -> list[str]:
    """Jämförbara ord: gemener, utan skiljetecken; '21'/'tjugo ett' = 'tjugoett'."""
    import re
    import unicodedata
    t = unicodedata.normalize("NFC", text.lower())
    t = t.replace("21", "tjugoett").replace("tjugo ett", "tjugoett").replace("tjugoen", "tjugoett")
    return re.sub(r"[^a-zåäöéü ]+", " ", t).split()


def speech_matches(heard: str, text: str) -> bool:
    """Samma antal ord (±1) och ≥ 85 % likhet: fångar tappade meningar, tål ett felhört lånord ('Dealern' → 'Dilen')."""
    import difflib
    a, b = spoken_words(heard), spoken_words(text)
    return abs(len(a) - len(b)) <= 1 and difflib.SequenceMatcher(None, " ".join(a), " ".join(b)).ratio() >= 0.85


def prepare_audio(src: Path, dst: Path) -> float:
    """Tystnad före/efter, minst MIN_REFERENCE_SECONDS, WAV 48 kHz mono. Returnerar längden i sekunder."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    af = (f"adelay={int(LEAD_SECONDS * 1000)}:all=1,apad=pad_dur={TAIL_SECONDS},"
          f"apad=whole_dur={MIN_REFERENCE_SECONDS}")
    r = run_ffmpeg(["-y", "-i", str(src), "-af", af, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(dst)])
    if r.returncode != 0 or not dst.exists():
        raise RuntimeError(f"Kunde inte förbereda ljudet:\n{r.stderr[-600:]}")
    return wav_seconds(dst)


def wav_seconds(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())


# ---------------------------------------------------------------------------- video
def make_idle_loop(idle: Path, dst: Path, loops: int) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    lst = dst.with_suffix(".txt")
    quoted = idle.resolve().as_posix().replace("'", "'\\''")       # concat-syntax: ' skrivs '\''
    lst.write_text("".join(f"file '{quoted}'\n" for _ in range(loops)), encoding="utf-8")
    r = run_ffmpeg(["-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-an", "-c:v", "libx264", "-crf", "16",
                    "-pix_fmt", "yuv420p", "-r", str(FPS), str(dst)])
    lst.unlink(missing_ok=True)
    if r.returncode != 0 or not dst.exists():
        raise RuntimeError(f"Kunde inte loopa viloklippet:\n{r.stderr[-600:]}")
    return dst


def track_ids(path: Path) -> dict[str, int]:
    """Spår-ID per typ ur ffmpeg:s strömrad (t.ex. 'Stream #0:1[0x2](und): Audio')."""
    import re
    r = run_ffmpeg(["-i", str(path)])
    ids: dict[str, int] = {}
    for m in re.finditer(r"Stream #0:\d+\[0x([0-9a-fA-F]+)\][^:]*: (Video|Audio)", r.stderr):
        ids.setdefault(m.group(2).lower(), int(m.group(1), 16))
    return ids


def finish_speech_clip(act_two: Path, idle_loop: Path, audio_wav: Path, idle_frames: int, dst: Path) -> dict[str, Any]:
    """Act-Two-resultat + viloloop + originalljud -> färdigt talklipp (24 fps, VILA in/ut, video spår 1, ljud spår 2)."""
    a2 = probe(act_two)
    audio_s = wav_seconds(audio_wav)
    need = max(math.ceil(audio_s * FPS), a2.frames)
    total = math.ceil(need / idle_frames) * idle_frames
    loop = probe(idle_loop)
    if loop.frames < total:
        raise RuntimeError(f"Viloloopen har {loop.frames} rutor, behöver {total}")
    usable = min(a2.frames, total)
    # Vikt mot viloklippet: 1 → 0 på de första rutorna, 0 → 1 på de sista Act-Two-rutorna, 1 efter Act-Two.
    # Ruta n = round(T*24): blend-filtrets N börjar på 1 och skulle ge en ruta för sen tonande (uppmätt).
    n = f"round(T*{FPS})"
    k = f"max(clip(1-{n}/{FADE_IN_FRAMES}\\,0\\,1)\\,clip(({n}-({usable}-{FADE_OUT_FRAMES + 1}))/{FADE_OUT_FRAMES}\\,0\\,1))"
    graph = (
        f"[0:v]fps={FPS},scale=1080:1920:flags=lanczos,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop={total},"
        f"trim=end_frame={total},setpts=PTS-STARTPTS[a];"
        f"[1:v]fps={FPS},scale=1080:1920,setsar=1,format=yuv420p,trim=end_frame={total},setpts=PTS-STARTPTS[b];"
        f"[a][b]blend=all_expr='A*(1-{k})+B*{k}'[v]"
    )
    audio_end = total / FPS - 0.04
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.stem + ".tmp.mp4")      # kontrolleras först, ersätter sedan ett ev. tidigare godkänt klipp
    r = run_ffmpeg(["-y", "-i", str(act_two), "-i", str(idle_loop), "-i", str(audio_wav),
                    "-filter_complex", graph, "-map", "[v]", "-map", "2:a:0",
                    "-af", f"apad=whole_dur={audio_end:.3f},atrim=end={audio_end:.3f}",
                    "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-r", str(FPS),
                    "-frames:v", str(total), "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "1",
                    "-movflags", "+faststart", str(tmp)])
    try:
        if r.returncode != 0 or not tmp.exists():
            raise RuntimeError(f"Kunde inte färdigställa talklippet:\n{r.stderr[-900:]}")
        info = probe(tmp)
        ids = track_ids(tmp)
        if info.frames != total or not info.has_audio or abs(info.fps - FPS) > 1e-6 or (info.width, info.height) != (1080, 1920):
            raise RuntimeError(f"Talklippet blev fel: {info} (väntat {total} rutor, ljud, 24 fps, 1080x1920)")
        if ids.get("video") != 1 or ids.get("audio") != 2:
            raise RuntimeError(f"Oväntade spår-ID {ids} (väntat video 1, ljud 2)")
        _replace(tmp, dst)
    finally:
        tmp.unlink(missing_ok=True)
    return {"frames": total, "seconds": round(total / FPS, 4), "speechSeconds": round(audio_s, 3), "actTwoFrames": a2.frames,
            "videoTrackId": ids["video"], "audioTrackId": ids["audio"]}


def _replace(src: Path, dst: Path) -> None:
    """os.replace med omförsök (Windows: målet kan vara öppet en kort stund, t.ex. i spelpanelen)."""
    for attempt in range(40):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if attempt == 39:
                raise RuntimeError(f"{dst.name} är låst av ett annat program – stäng det och kör igen.")
            time.sleep(0.25)


# ---------------------------------------------------------------------------- jobb
class SpeechJob:
    """Talklipp för en dealer som redan är splittad (viloklipp + VILA-bild finns). Återupptagbar via speech_state.json."""

    def __init__(self, dealer_dir: Path, name: str, client: RunwayDevClient | None, *, elevenlabs_key: str = "",
                 voice_id: str = "", runway_voice: str = RUNWAY_TTS_VOICE, language: str = SPEECH_LANGUAGE,
                 openai_key: str = "", logger: Callable[[str], None] = print):
        self.dir = Path(dealer_dir)
        self.name = name
        self.client = client
        self.elevenlabs_key = elevenlabs_key.strip()
        self.voice_id = voice_id.strip()
        self.runway_voice = (runway_voice or RUNWAY_TTS_VOICE).strip().capitalize()   # TTS-specens namn: 'Vincent'
        self.openai_key = openai_key.strip()   # valfri: avlyssning av varje tal mot exakt text
        self.language = language
        self.log = logger
        self.speech_dir = self.dir / "generated" / "speech"
        self.work = self.speech_dir / "_work"
        self.qa_dir = self.dir / "qa"
        self.idle = self.dir / "generated" / "assets" / f"{name}_idle.mp4"
        self.vila = self.dir / "generated" / "pose" / f"{name}_vila.png"
        self.state_path = self.speech_dir / "speech_state.json"
        self._lock = threading.Lock()
        self._loop_lock = threading.Lock()
        self._loop: tuple[Path, int, str] | None = None
        self.state: dict[str, Any] = load_json(self.state_path) if self.state_path.is_file() else {"version": 1, "lines": {}}

    # ---- hjälp
    @property
    def voice(self) -> dict[str, str]:
        if self.elevenlabs_key and self.voice_id:
            return {"provider": "elevenlabs", "voiceId": self.voice_id, "modelId": ELEVENLABS_MODEL}
        return {"provider": "runway", "voiceId": self.runway_voice, "modelId": RUNWAY_TTS_MODEL}

    def _save(self) -> None:
        with self._lock:
            snapshot = copy.deepcopy(self.state)
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            save_json(self.state_path, snapshot)
        except OSError as exc:      # får aldrig stoppa pågående (betalda) repliker
            self.log(f"(kunde inte spara {self.state_path.name}: {exc})")

    def check_inputs(self) -> None:
        for p, what in ((self.idle, "viloklippet"), (self.vila, "VILA-bilden")):
            if not p.is_file():
                raise FileNotFoundError(f"Saknar {what}: {p} – kör split/QA först.")
        if self.voice_id and not self.elevenlabs_key:
            raise RuntimeError("Röst-id angivet men ELEVENLABS_API_KEY saknas i .env.")

    def lines_todo(self, lines: list[str], regenerate: bool = False) -> list[str]:
        out = []
        voice_key = json.dumps(self.voice, sort_keys=True)
        for line in lines:
            st = self.state["lines"].get(line, {})
            f = self.speech_dir / speech_file_name(self.name, line, self.language)
            done = st.get("status") == "done" and f.is_file() and st.get("voiceKey") == voice_key and st.get("text") == SWEDISH_LINES[line]
            if regenerate or not done:
                out.append(line)
        return out

    # ---- engång
    def ensure_avatar(self) -> str:
        vila_sha = sha256_file(self.vila)
        av = self.state.get("avatar") or {}
        if av.get("id") and av.get("vilaSha256") == vila_sha:
            return av["id"]
        avatar_name = f"{self.name[:40]}-{vila_sha[:8]}"
        existing = self._find_avatar(avatar_name)
        if existing:
            self.log(f"Återanvänder Runway-avatar {avatar_name}.")
            self.state["avatar"] = {"id": existing, "vilaSha256": vila_sha, "name": avatar_name, "createdAt": _now()}
            self._save()
            return existing
        self.log("Skapar Runway-avatar av VILA-bilden (engång)…")
        uri = self.client.upload_file(self.vila)
        created = self.client._request("POST", "/v1/avatars", idempotent=False, json={
            "name": avatar_name, "referenceImage": uri, "imageProcessing": "none",
            "personality": f"You are {self.name}, a friendly blackjack dealer.",
            "voice": {"type": "runway-live-preset", "presetId": RUNWAY_FALLBACK_VOICE},
        })
        aid = created["id"]
        for _ in range(225):
            a = self.client._request("GET", f"/v1/avatars/{aid}")
            if a.get("status") != "PROCESSING":
                break
            time.sleep(4)
        if a.get("status") != "READY":
            raise RunwayError(f"Avataren blev inte klar: {a.get('status')} {a.get('failureReason', '')}")
        self.state["avatar"] = {"id": aid, "vilaSha256": vila_sha, "name": avatar_name, "createdAt": _now()}
        self._save()
        return aid

    def _find_avatar(self, avatar_name: str) -> str | None:
        """En redan skapad, färdig avatar med samma namn (namnet bär VILA-bildens SHA) – sparar engångskostnaden."""
        cursor = None
        for _ in range(20):
            try:
                listing = self.client._request("GET", "/v1/avatars", params={"limit": 100, **({"cursor": cursor} if cursor else {})})
            except RunwayError as exc:
                self.log(f"(kunde inte lista avatarer: {exc})")
                return None
            rows = listing.get("data", []) if isinstance(listing, dict) else listing
            for row in rows or []:
                if isinstance(row, dict) and row.get("name") == avatar_name and row.get("status") == "READY":
                    return row.get("id")
            cursor = listing.get("nextCursor") if isinstance(listing, dict) and listing.get("hasMore") else None
            if not cursor:
                return None
        return None

    def ensure_idle_loop(self, frames_needed: int) -> tuple[Path, int]:
        """En gemensam viloloop (trådsäker): återanvänds om den räcker, annars byggs en längre."""
        with self._loop_lock:
            idle_frames = probe(self.idle).frames
            idle_sha = sha256_file(self.idle)
            loops = max(2, math.ceil(frames_needed / idle_frames) + 1)
            cur = self._loop
            if cur and cur[1] >= loops * idle_frames and cur[2] == idle_sha and cur[0].is_file():
                return cur[0], idle_frames
            loops = max(loops, 8)
            dst = self.work / f"idle_loop_{idle_sha[:8]}_{loops}.mp4"
            if not dst.is_file() or probe(dst).frames < loops * idle_frames:
                make_idle_loop(self.idle, dst, loops)
            self._loop = (dst, probe(dst).frames, idle_sha)
            return dst, idle_frames

    # ---- per replik
    def _tts(self, line: str, dst: Path) -> Path:
        text = SWEDISH_LINES[line]
        if self.voice["provider"] == "elevenlabs":
            return elevenlabs_tts(self.elevenlabs_key, self.voice_id, text, dst)
        task = self.client._request("POST", "/v1/text_to_speech", idempotent=False, json={
            "model": RUNWAY_TTS_MODEL, "promptText": text, "languageCode": self.language,
            "voice": {"type": "runway-preset", "presetId": self.runway_voice}})
        t = self.client.wait_for_task(task["id"], poll_seconds=4, label=f"{line} tal")
        return self.client.download(self.client.output_url(t), dst)

    # ---- återupptagning: varje betald beställning sparas direkt (task-id) så att ett avbrott aldrig beställer om
    def _pending(self, line: str) -> dict[str, Any]:
        with self._lock:
            return dict((self.state["lines"].get(line) or {}).get("pending") or {})

    def _set_pending(self, line: str, reset: bool = False, **values: Any) -> None:
        with self._lock:
            row = self.state["lines"].setdefault(line, {})
            if reset:
                row["pending"] = {}
            row.setdefault("pending", {}).update(values)
        self._save()

    def _wait(self, line: str, task_id: str, label: str, keys: tuple[str, ...]) -> dict[str, Any]:
        try:
            return self.client.wait_for_task(task_id, poll_seconds=5, logger=self.log, label=f"{line} {label}")
        except RunwayError as exc:
            if " FAILED" in str(exc) or " CANCELLED" in str(exc):   # jobbet är dött hos Runway: nästa körning beställer nytt
                with self._lock:
                    pend = (self.state["lines"].get(line) or {}).get("pending") or {}
                    for k in keys:
                        pend.pop(k, None)
                self._save()
            raise

    def make_line(self, line: str, avatar_id: str) -> dict[str, Any]:
        w = self.work / line
        w.mkdir(parents=True, exist_ok=True)
        text = SWEDISH_LINES[line]
        voice_key = json.dumps(self.voice, sort_keys=True)
        wav = w / "speech.wav"
        pend = self._pending(line)
        if wav.is_file() and pend.get("wavSha256") == sha256_file(wav) and pend.get("text") == text and pend.get("voiceKey") == voice_key:
            heard = pend.get("heard")
            self.log(f"{line}: återanvänder talet från förra försöket")
        else:
            heard = None
            for attempt in range(1, 4):
                raw = self._tts(line, w / "tts.mp3")
                if not self.openai_key:
                    break
                heard = transcribe_openai(self.openai_key, raw, self.language)
                if speech_matches(heard, text):
                    break
                self.log(f"{line}: talet blev \"{heard}\" – gör om ({attempt}/3)")
            else:
                raise RuntimeError(f"Talet stämmer inte med texten efter 3 försök (senast: \"{heard}\")")
            prepare_audio(raw, wav)
            self._set_pending(line, reset=True, wavSha256=sha256_file(wav), text=text, voiceKey=voice_key, heard=heard)
        seconds = wav_seconds(wav)
        wav_sha = sha256_file(wav)
        self.log(f"{line}: tal {seconds:.2f} s")

        head = w / "head.mp4"
        pend = self._pending(line)
        if not (head.is_file() and pend.get("headFor") == wav_sha and pend.get("headSha256") == sha256_file(head)):
            task_id = pend.get("avatarVideoTask") if pend.get("avatarVideoFor") == wav_sha else None
            if task_id:
                self.log(f"{line}: återupptar talhuvud {task_id} (ingen ny beställning)")
            else:
                audio_uri = self.client.upload_file(wav)
                task = self.client._request("POST", "/v1/avatar_videos", idempotent=False, json={
                    "model": AVATAR_MODEL, "avatar": {"type": "custom", "avatarId": avatar_id}, "speech": {"type": "audio", "audio": audio_uri}})
                task_id = task["id"]
                self._set_pending(line, avatarVideoTask=task_id, avatarVideoFor=wav_sha)
            t1 = self._wait(line, task_id, "talhuvud", ("avatarVideoTask", "avatarVideoFor"))
            self.client.download(self.client.output_url(t1), head)
            self._set_pending(line, headFor=wav_sha, headSha256=sha256_file(head), avatarVideoCredits=self.client.cost_credits(t1))
        head_sha = sha256_file(head)

        loop, idle_frames = self.ensure_idle_loop(math.ceil(max(seconds, probe(head).frames / FPS) * FPS) + idle_frames_pad())
        a2 = w / "act_two.mp4"
        pend = self._pending(line)
        if not (a2.is_file() and pend.get("actTwoFor") == head_sha and pend.get("actTwoSha256") == sha256_file(a2)):
            task_id = pend.get("actTwoTask") if pend.get("actTwoTaskFor") == head_sha else None
            if task_id:
                self.log(f"{line}: återupptar Act-Two {task_id} (ingen ny beställning)")
            else:
                char_uri = self.client.upload_file(loop)
                head_uri = self.client.upload_file(head)
                task = self.client._request("POST", "/v1/character_performance", idempotent=False, json={
                    "model": "act_two", "character": {"type": "video", "uri": char_uri}, "reference": {"type": "video", "uri": head_uri},
                    "bodyControl": False, "expressionIntensity": 3, "ratio": ACT_TWO_RATIO})
                task_id = task["id"]
                self._set_pending(line, actTwoTask=task_id, actTwoTaskFor=head_sha)
            t2 = self._wait(line, task_id, "Act-Two", ("actTwoTask", "actTwoTaskFor"))
            self.client.download(self.client.output_url(t2), a2)
            self._set_pending(line, actTwoFor=head_sha, actTwoSha256=sha256_file(a2), actTwoCredits=self.client.cost_credits(t2))

        dst = self.speech_dir / speech_file_name(self.name, line, self.language)
        info = finish_speech_clip(a2, loop, wav, idle_frames, dst)
        contact_sheet(dst, self.qa_dir / f"speech_{line}.jpg", info["frames"])
        pend = self._pending(line)
        credits = sum(c for c in (pend.get("avatarVideoCredits"), pend.get("actTwoCredits")) if c)
        return {"status": "done", "file": dst.name, "sha256": sha256_file(dst), "text": text, "heard": heard,
                "voiceKey": voice_key, "credits": credits,
                "taskIds": {"avatarVideo": pend.get("avatarVideoTask"), "actTwo": pend.get("actTwoTask")}, "at": _now(), **info}

    def run(self, lines: list[str], regenerate: bool = False, parallel: int = MAX_PARALLEL_LINES,
            admin_dealer_id: str | None = None) -> dict[str, Any]:
        self.check_inputs()
        lines = list(dict.fromkeys(lines))          # samma replik två gånger = två betalda jobb i samma arbetsmapp
        todo = self.lines_todo(lines, regenerate)
        if not todo:
            self.log("Alla valda repliker är redan klara.")
        else:
            avatar_id = self.ensure_avatar()
            self.ensure_idle_loop(int(MIN_REFERENCE_SECONDS * FPS) * 3)
            with ThreadPoolExecutor(max_workers=max(1, min(parallel, len(todo)))) as pool:
                futures = {pool.submit(self.make_line, line, avatar_id): line for line in todo}
                for fut in as_completed(futures):
                    line = futures[fut]
                    try:
                        result = fut.result()
                        with self._lock:
                            self.state["lines"][line] = result
                        self.log(f"{line}: klart, {result['frames']} rutor ({result['seconds']} s), {result['credits']} krediter")
                    except Exception as exc:  # noqa: BLE001 – en replik får inte stoppa de andra
                        with self._lock:
                            prev = self.state["lines"].get(line) or {}
                            good = self.speech_dir / speech_file_name(self.name, line, self.language)
                            if prev.get("status") == "done" and good.is_file():
                                prev.update(lastError=str(exc)[:500], lastErrorAt=_now())      # behåll det godkända klippet
                            else:
                                self.state["lines"][line] = {**prev, "status": "failed", "error": str(exc)[:500], "at": _now()}
                        self.log(f"{line}: MISSLYCKADES – {exc}" + ("  (körs vidare där den slutade nästa gång)" if self._pending(line) else ""))
                    self._save()
        return self.write_manifest(admin_dealer_id)

    def write_manifest(self, admin_dealer_id: str | None = None) -> dict[str, Any]:
        """Manifest + speech_texts.json + speech_declarations.json. Alla tal läses ur de färdiga filerna (sha256, rutor, spår)."""
        if admin_dealer_id:
            self.state["adminDealerId"] = admin_dealer_id.strip()
            self._save()
        admin_id = self.state.get("adminDealerId") or "<ADMIN-DEALER-ID>"
        clips = []
        for line, st in sorted(self.state["lines"].items()):
            f = self.speech_dir / str(st.get("file", ""))
            if st.get("status") != "done" or not f.is_file():
                continue
            sha = sha256_file(f)
            info = probe(f)
            ids = track_ids(f)
            clips.append({
                "lineId": line, "file": f.name, "exactText": st["text"], "language": self.language, "takeId": TAKE_ID,
                "sha256": sha, "fps": FPS, "frameCount": info.frames, "seconds": round(info.frames / FPS, 4),
                "videoTrackId": ids.get("video"), "audioTrackId": ids.get("audio"), "slot": speech_slot(line),
                "required": line in REQUIRED_SPEECH_LINES,
                "recordedSpeech": recorded_speech_declaration(dealer_id=admin_id, line_id=line, exact_text=st["text"],
                                                              video_sha256=sha, frame_count=info.frames, language=self.language,
                                                              video_track_id=ids.get("video", 1), audio_track_id=ids.get("audio", 2)),
            })
        missing = [line for line in REQUIRED_SPEECH_LINES if line not in {c["lineId"] for c in clips}]
        voice = self.voice
        for st in self.state["lines"].values():           # rösten som klippen faktiskt gjordes med
            if st.get("status") == "done" and st.get("voiceKey"):
                try:
                    voice = json.loads(st["voiceKey"])
                except ValueError:
                    pass
                break
        manifest = {"version": 1, "dealer": self.name, "adminDealerId": admin_id, "language": self.language, "voice": voice,
                    "avatarId": (self.state.get("avatar") or {}).get("id"), "generatedAt": _now(),
                    "requiredLines": REQUIRED_SPEECH_LINES, "missingRequired": missing, "clips": clips,
                    "admin": "Ladda upp klippen till dealern, deklarera tal (recordedSpeech, dealerId ifylld), Mät omätta klipp, "
                             "välj standard per replik (Admin godkänner bakade tagningar vid Mät speltid). Se docs/TALKLIPP.md."}
        self.speech_dir.mkdir(parents=True, exist_ok=True)
        save_json(self.speech_dir / "speech_manifest.json", manifest)
        save_json(self.speech_dir / "speech_texts.json", {c["lineId"]: c["exactText"] for c in clips})
        save_json(self.speech_dir / "speech_declarations.json", {c["file"]: c["recordedSpeech"] for c in clips})
        self.log(f"Talklipp: {len(clips)} klara" + (f"; saknas för delat bord: {', '.join(missing)}" if missing else "; alla 10 som krävs finns."))
        return manifest


def peek_speech(dealer_dir: Path, name: str, language: str = SPEECH_LANGUAGE) -> dict[str, Any]:
    """Läser talstatus utan att skriva något (för appens statusvisning)."""
    d = Path(dealer_dir)
    sp = d / "generated" / "speech"
    st: dict[str, Any] = {}
    try:
        if (sp / "speech_state.json").is_file():
            st = load_json(sp / "speech_state.json")
    except Exception:  # noqa: BLE001
        st = {}
    lines = {}
    for line in SWEDISH_LINES:
        row = (st.get("lines") or {}).get(line) or {}
        f = sp / speech_file_name(name, line, language)
        lines[line] = "done" if row.get("status") == "done" and f.is_file() else ("failed" if row.get("status") == "failed" else "todo")
    voice = {}
    try:
        voice = json.loads(next((r.get("voiceKey") for r in (st.get("lines") or {}).values() if r.get("voiceKey")), "{}"))
    except Exception:  # noqa: BLE001
        voice = {}
    return {"lines": lines, "required": {line: lines[line] for line in REQUIRED_SPEECH_LINES},
            "adminDealerId": st.get("adminDealerId"), "voiceId": voice.get("voiceId") if voice.get("provider") == "elevenlabs" else None,
            "ready": d.joinpath("generated", "assets", f"{name}_idle.mp4").is_file() and d.joinpath("generated", "pose", f"{name}_vila.png").is_file(),
            "files": {n: (sp / n).is_file() for n in ("speech_manifest.json", "speech_texts.json", "speech_declarations.json")}}


def idle_frames_pad() -> int:
    return FPS  # en sekund marginal i loopen


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def elevenlabs_settings_from_env() -> tuple[str, str]:
    return os.environ.get("ELEVENLABS_API_KEY", "").strip(), os.environ.get("ELEVENLABS_VOICE_ID", "").strip()


__all__ = ["SpeechJob", "peek_speech", "REQUIRED_SPEECH_LINES", "SWEDISH_LINES", "estimate_speech_credits", "finish_speech_clip",
           "recorded_speech_declaration", "speech_file_name", "speech_slot", "elevenlabs_settings_from_env", "extract_frame"]
