"""Talserien: alla repliker i talfacken för en dealer och ett språk i ett svep (kommandot `cli.py speech-series`).

Per replik: text ur repots register → ElevenLabs-ljud (en gång) → talbas ur dealerns bank → bakning i
`services/moving-gpu-worker` (MuseTalk, fil-op "bake") → MP4 + recordedSpeech-deklaration (runpod_bake.write_take).

Bakningen går lokalt i Docker med GPU (som 6 nov: worker-imagen, banken som filer, inget nät i containern) eller,
när `--endpoint` är angiven, mot en RunPod Serverless-endpoint med samma image och bankerna på dess volym. Utan GPU
och utan endpoint säger kommandot det och stannar innan något betalt görs.

Betalda steg kräver var sin flagga (`--pay-elevenlabs`, `--pay-runpod`). Varje betalt anrop journalförs i
generated/speech-runpod/series_journal.jsonl FÖRE det skickas och när svaret kommit. Ett anrop vars utfall är okänt
(tidsgräns, avbruten anslutning, 5xx) skickas aldrig om automatiskt: repliken står som osäker tills någon har
kontrollerat leverantörens historik och kört med `--clear-uncertain <replik>`. Ett RunPod-jobb vars id är känt
läses av (gratis) i stället för att skickas igen. Färdigt ljud och färdiga klipp återanvänds; en ny körning betalar
bara för det som saknas.

Banken (GPU-förberedd, `bank-receipt.json` med status prepared + `<avatar>.tar`) görs en gång per dealer med
`cli.py speech-bank` och återanvänds av alla repliker och språk.
"""
from __future__ import annotations

import hashlib
import json
import platform
import re
import secrets
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from . import runpod_bake as rb
from .utils import load_json, save_json, sha256_file

JOURNAL_NAME = "series_journal.jsonl"
PREP_STEP = "runpod-prep"
BANK_DIR = Path("generated") / "speech-bank"
# Worker-imagen i produktionen (release ff4c8151…, publicerad 9 nov; docs/NEXT-AGENT.md). Jobben binds till repots
# release (services/moving-gpu-worker/release.json) och bake.py nekar en annan (release_mismatch), så LocalDocker.check
# läser imagens release före första betalda anropet. Prep-imagen förberedde Veras bank 6 nov.
DEFAULT_WORKER_IMAGE = ("ghcr.io/jakeminator123/moving-gpu-worker@sha256:"
                        "268daf1aa037917e26298a6e0900e2c821a0dcd9a105bed2845ee357ed435dd5")
DEFAULT_PREP_IMAGE = ("ghcr.io/jakeminator123/moving-gpu-worker@sha256:"
                      "da4b1dde2e336ecb2a8b1260ce7ae0612c63ed07decd0fbafa1ba67c70ef7ccc")
DEFAULT_WSL_DISTRO = "Ubuntu"
SPEECH_LINES_MJS = Path("packages") / "presentation" / "contracts" / "speech-lines.mjs"

# Skalskriptet som kör Docker. Körs som fil (wsl -d <distro> -- bash <fil> …), aldrig som bash -c med variabler.
DOCKER_SCRIPT = r"""#!/usr/bin/env bash
# Dealer Factory: lokal GPU i Docker. Läge: check | release <image> | bake <image> <tar> <receipt> <job> <result>
# | prep <image> <pool> <sha> <out>
set -uo pipefail
mode="$1"; shift
command -v docker >/dev/null 2>&1 || { echo "NO_DOCKER"; exit 21; }
docker info >/dev/null 2>&1 || { echo "DOCKER_NOT_RUNNING"; exit 22; }
{ command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; } || { echo "NO_GPU"; exit 23; }
if [ "$mode" = check ]; then
  docker image inspect "$1" >/dev/null 2>&1 || { echo "NO_IMAGE"; exit 24; }
  nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | head -n 1
  exit 0
fi
img="$1"; docker image inspect "$img" >/dev/null 2>&1 || { echo "NO_IMAGE"; exit 24; }
if [ "$mode" = release ]; then
  # Samma läsning som bake.py gör (contracts.verify_release), utan GPU och utan nät.
  docker run --rm --network none -w /opt/moving-worker --entrypoint /workspace/mt-venv/bin/python "$img" \
    -c 'from contracts import verify_release; print("RELEASE", verify_release("."))' || { echo "RELEASE_UNREADABLE"; exit 26; }
  exit 0
fi
if [ "$mode" = bake ]; then
  tar="$2"; receipt="$3"; job="$4"; result="$5"
  store="$HOME/.cache/dealer-factory/banks"; mkdir -p "$store"
  a=$(sha256sum "$tar" | cut -c1-64); r=$(sha256sum "$receipt" | cut -c1-64)
  [ -f "$store/$a.tar" ] || cp "$tar" "$store/$a.tar"
  [ -f "$store/$r.json" ] || cp "$receipt" "$store/$r.json"
  docker run --rm -i --gpus all --network none -e MOVING_BANK_STORE=/banks -v "$store:/banks:ro" \
    --entrypoint /workspace/mt-venv/bin/python "$img" /opt/moving-worker/bake.py < "$job" > "$result.part"
  code=$?
  mv "$result.part" "$result"
  echo "BAKE_EXIT $code"
  exit 0
fi
if [ "$mode" = prep ]; then
  pool="$2"; sha="$3"; out="$4"
  stage="$HOME/.cache/dealer-factory/prep-$$"; rm -rf "$stage"; mkdir -p "$stage/out"; chmod 777 "$stage/out"
  cp -r "$pool" "$stage/pool"
  docker run --rm --gpus all --network none -v "$stage/pool:/in/pool:ro" -v "$stage/out:/out" "$img" \
    --pool /in/pool --expected-receipt-sha256 "$sha" --prepare-with /opt/moving-worker/vendor --output /out/bank || { echo "PREP_FAILED"; exit 25; }
  rm -rf "$out"; mkdir -p "$(dirname "$out")"; cp -r "$stage/out/bank" "$out"; rm -rf "$stage"
  echo "PREP_DONE"; exit 0
fi
echo "BAD_MODE"; exit 2
"""
DOCKER_CODES = {
    21: "Docker finns inte (i WSL eller på den här maskinen).",
    22: "Docker är installerat men startar inte (docker info misslyckas).",
    23: "Ingen NVIDIA-GPU syns (nvidia-smi saknas eller svarar inte).",
    24: "Imagen finns inte lokalt; hämta den först med docker pull (kräver inloggning mot ghcr.io).",
}


class NoGpu(RuntimeError):
    """Ingen GPU att baka på: inget betalt steg får göras."""


class WorkerImageError(RuntimeError):
    """Worker-imagen saknas lokalt eller har en annan release än jobben binds till: inget betalt steg får göras."""


# ---------------------------------------------------------------------------- texter
def line_texts(language: str, repo: Path | None = None) -> dict[str, str]:
    """Replikernas text ur produktens register: svenska ur speech.py:s mallar, engelska ur speech-lines.mjs."""
    from .speech import SWEDISH_LINES
    if language == "sv":
        return dict(SWEDISH_LINES)
    if language == "en":
        repo = repo or Path(__file__).resolve().parents[4]
        source = (repo / SPEECH_LINES_MJS).read_text(encoding="utf-8")
        found: dict[str, str] = {}
        for key, quote, body in re.findall(r"^\s*([a-z0-9]+):\s*(['\"])((?:\\.|(?!\2).)*)\2,\s*$", source, re.M):
            if quote == "'":
                body = body.replace("\\'", "'").replace('"', '\\"')
            found[key] = json.loads(f'"{body}"')
        if not found:
            raise ValueError("speech_lines_unreadable")
        return found
    raise ValueError(f"Inga repliktexter för språket {language} (finns: sv, en).")


# ---------------------------------------------------------------------------- journal
class Journal:
    """Rad-för-rad-journal över betalda steg (JSONL). Läses för att aldrig skicka om ett osäkert anrop."""

    def __init__(self, path: Path):
        self.path = path

    def write(self, **row: Any) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps({"at": _now(), **row}, ensure_ascii=False) + "\n")

    def rows(self) -> list[dict[str, Any]]:
        if not self.path.is_file():
            return []
        return [json.loads(line) for line in self.path.read_text(encoding="utf-8").splitlines() if line.strip()]

    def last(self, step: str, line: str, language: str) -> dict[str, Any] | None:
        hits = [r for r in self.rows() if r.get("step") == step and r.get("line") == line and r.get("language") == language]
        return hits[-1] if hits else None


def unresolved(row: dict[str, Any] | None) -> bool:
    """Senaste händelsen lämnar ett möjligen debiterat anrop utan känt utfall."""
    return bool(row) and row.get("status") in ("sending", "uncertain", "submitting")


# ---------------------------------------------------------------------------- ElevenLabs, ett försök
def tts_once(api_key: str, voice: dict[str, Any], text: str, dst: Path, *, post: Callable[..., Any] | None = None) -> str:
    """Ett anrop, inga omförsök. Returnerar 'ok'. Kastar UncertainCall när utfallet är okänt, RuntimeError när
    ElevenLabs uttryckligen nekade (4xx: inget ljud levererat)."""
    import requests
    post = post or requests.post
    from .speech import ELEVENLABS_HOST
    url = f"{ELEVENLABS_HOST}/v1/text-to-speech/{voice['voiceId']}?output_format=mp3_44100_128"
    body = {"text": text, "model_id": voice["modelId"], "voice_settings": voice["settings"]}
    try:
        r = post(url, json=body, headers={"xi-api-key": api_key, "accept": "audio/mpeg"}, timeout=120)
    except Exception as exc:  # anslutning bruten eller tidsgräns: kan ha debiterats
        raise UncertainCall(f"ElevenLabs svarade inte ({type(exc).__name__})") from exc
    if r.status_code >= 500 or r.status_code == 408:
        raise UncertainCall(f"ElevenLabs {r.status_code}")
    if not r.ok:
        raise RuntimeError(f"ElevenLabs nekade ({r.status_code}): {r.text[:200]}")
    if not r.content:
        raise UncertainCall("ElevenLabs gav tomt svar")
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(r.content)
    return "ok"


class UncertainCall(RuntimeError):
    """Ett betalt anrop vars utfall är okänt; får inte skickas om automatiskt."""


# ---------------------------------------------------------------------------- bakare
def to_wsl(path: Path) -> str:
    p = str(Path(path).resolve())
    m = re.match(r"^([A-Za-z]):[\\/](.*)$", p)
    return f"/mnt/{m.group(1).lower()}/{m.group(2).replace(chr(92), '/')}" if m else p.replace("\\", "/")


class LocalDocker:
    """Worker-imagen i Docker på den här maskinen (Windows: i WSL). Gratis; kräver NVIDIA-GPU."""

    kind = "local-docker"

    def __init__(self, work: Path, image: str = DEFAULT_WORKER_IMAGE, distro: str = DEFAULT_WSL_DISTRO,
                 run: Callable[..., subprocess.CompletedProcess] = subprocess.run):
        self.work, self.image, self.distro, self.run = Path(work), image, distro, run
        self.windows = platform.system() == "Windows"

    def _script(self) -> Path:
        path = self.work / "dealer-factory-docker.sh"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(DOCKER_SCRIPT.encode("utf-8"))  # LF, även på Windows
        return path

    def _call(self, *args: str, timeout: int) -> subprocess.CompletedProcess:
        script = self._script()
        if self.windows:
            if not shutil.which("wsl"):
                raise NoGpu("Ingen WSL på den här Windows-maskinen, alltså ingen lokal Docker-GPU.")
            cmd = ["wsl", "-d", self.distro, "--", "bash", to_wsl(script), *args]
        else:
            if not shutil.which("bash"):
                raise NoGpu("bash saknas, alltså ingen lokal Docker-GPU.")
            cmd = ["bash", str(script), *args]
        return self.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)

    def path(self, p: Path) -> str:
        return to_wsl(p) if self.windows else str(Path(p).resolve())

    def check(self, image: str | None = None, release_sha256: str | None = None) -> str:
        """Docker, NVIDIA-GPU och imagen lokalt. Med release_sha256 läses också imagens release (contracts.verify_release
        i imagen, som bake.py gör) och jämförs med den som jobben binds till: annars skulle bakningen neka varje jobb
        (release_mismatch) först efter att ElevenLabs fått betalt för repliken."""
        image = image or self.image
        r = self._docker("check", image, timeout=120)
        gpu = r.stdout.strip().splitlines()[-1] if r.stdout.strip() else "GPU"
        if release_sha256 is None:
            return gpu
        r = self._docker("release", image, timeout=600)
        found = re.findall(r"^RELEASE ([0-9a-f]{64})$", r.stdout, re.M)
        if not found:
            raise WorkerImageError(f"Worker-imagens release gick inte att läsa ({image}): {r.stdout.strip()[-200:]}")
        if found[-1] != release_sha256:
            raise WorkerImageError(f"Worker-imagen {image} har release {found[-1][:12]}…, men jobben binds till {release_sha256[:12]}… "
                                   "(services/moving-gpu-worker/release.json) och bakningen skulle neka dem (release_mismatch). "
                                   "Ange --worker-image med en image som har den releasen (produktionens står i DEFAULT_WORKER_IMAGE, "
                                   "dealer_factory/speech_series.py) eller --release-sha256. Inget betalt anrop är gjort.")
        return f"{gpu} · release {release_sha256[:12]}… stämmer"

    def _docker(self, mode: str, image: str, *, timeout: int) -> subprocess.CompletedProcess:
        try:
            r = self._call(mode, image, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise NoGpu(f"Docker/WSL kunde inte startas: {exc}") from exc
        if r.returncode == 24:
            raise WorkerImageError(f"Imagen {image} finns inte lokalt: hämta imagen med docker pull {image} först "
                                   "(kräver inloggning mot ghcr.io). Inget betalt anrop är gjort.")
        if r.returncode != 0:
            raise NoGpu(DOCKER_CODES.get(r.returncode, f"Docker-kontrollen misslyckades ({r.returncode}): {r.stdout[-200:]}"))
        return r

    def bake(self, job: dict[str, Any], bank_dir: Path, bank: dict[str, Any], line_work: Path) -> tuple[str, Any, dict]:
        job_id = f"local-{secrets.token_hex(8)}"
        job_file, result_file = line_work / "local-job.json", line_work / "local-result.json"
        save_json(job_file, {"id": job_id, "input": job})
        result_file.unlink(missing_ok=True)
        started = time.monotonic()
        r = self._call("bake", self.image, self.path(bank_dir / bank["files"]["archive"]),
                       self.path(bank_dir / bank["files"]["receipt"]), self.path(job_file), self.path(result_file),
                       timeout=job["ttlSeconds"] + 300)
        if r.returncode != 0 or not result_file.is_file():
            raise RuntimeError(DOCKER_CODES.get(r.returncode, f"Den lokala bakningen gick inte att starta ({r.returncode}): {r.stdout[-300:]}"))
        output = load_json(result_file)
        return job_id, output, {"wallSeconds": round(time.monotonic() - started, 1), "image": self.image}

    def prep(self, pool_dir: Path, receipt_sha256: str, out_dir: Path, image: str = DEFAULT_PREP_IMAGE) -> None:
        r = self._call("prep", image, self.path(pool_dir), receipt_sha256, self.path(out_dir), timeout=3600)
        if r.returncode != 0:
            raise RuntimeError(DOCKER_CODES.get(r.returncode, f"Bankförberedelsen misslyckades ({r.returncode}): {r.stdout[-300:]}"))


class RunPodEndpoint:
    """RunPod Serverless med worker-imagen; banken ligger på endpointens volym (MOVING_BANK_STORE). Betalt."""

    kind = "runpod"

    def __init__(self, endpoint_id: str, api_key: str, journal: Journal, *, http: Any = None,
                 poll_seconds: float = 5.0, timeout_seconds: int = rb.DEFAULT_TTL_SECONDS + 300):
        import requests
        self.endpoint, self.key, self.journal = endpoint_id, api_key, journal
        self.http, self.poll, self.timeout = http or requests, poll_seconds, timeout_seconds
        self.base = f"{rb.RUNPOD_API}/{endpoint_id}"
        self.headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    def check(self, release_sha256: str | None = None) -> str:
        """Endpointens image läses inte härifrån; dess worker nekar själv en annan release (release_mismatch)."""
        if not self.key:
            raise NoGpu("RUNPOD_API_KEY saknas i .env, så endpointen kan inte användas.")
        return f"RunPod-endpoint {self.endpoint}"

    def bake(self, job: dict[str, Any], line: str, language: str, known_job_id: str | None = None) -> tuple[str, Any, dict]:
        job_id = known_job_id or self._submit({"input": job}, step="runpod", line=line, language=language,
                                              requestId=job["binding"]["requestId"])
        return self._wait(job_id, step="runpod", line=line, language=language, timeout=self.timeout)

    def prep(self, job: dict[str, Any], key: str, known_job_id: str | None = None) -> tuple[str, Any, dict]:
        """Bankförberedelsen (op "prep") för en dealer. RunPods jobbpolicy ger jobbet dess egen körtid; endpointens
        förval (180 s för det rörliga talet) räcker inte för en bank. Journalrad: step runpod-prep, line = dealer-id."""
        ttl = job["ttlSeconds"]
        body = {"input": job, "policy": {"executionTimeout": (ttl + 120) * 1000, "ttl": (ttl + 3600) * 1000}}
        job_id = known_job_id or self._submit(body, step=PREP_STEP, line=key, language="-",
                                              requestId=job["binding"]["requestId"])
        return self._wait(job_id, step=PREP_STEP, line=key, language="-", timeout=ttl + 3600)

    def _submit(self, body: dict[str, Any], *, step: str, line: str, language: str, **row: Any) -> str:
        self.journal.write(step=step, line=line, language=language, status="submitting", endpoint=self.endpoint, **row)
        try:
            r = self.http.post(f"{self.base}/run", json=body, headers=self.headers, timeout=60)
        except Exception as exc:
            self.journal.write(step=step, line=line, language=language, status="uncertain", reason=type(exc).__name__)
            raise UncertainCall(f"RunPod svarade inte på /run ({type(exc).__name__})") from exc
        if r.status_code >= 500 or r.status_code == 408:
            self.journal.write(step=step, line=line, language=language, status="uncertain", reason=f"HTTP {r.status_code}")
            raise UncertainCall(f"RunPod /run gav HTTP {r.status_code}")
        if not r.ok:
            self.journal.write(step=step, line=line, language=language, status="refused", reason=f"HTTP {r.status_code}")
            raise RuntimeError(f"RunPod tog inte emot jobbet: HTTP {r.status_code}")
        job_id = r.json()["id"]
        self.journal.write(step=step, line=line, language=language, status="submitted", jobId=job_id,
                           endpoint=self.endpoint)
        return job_id

    def _wait(self, job_id: str, *, step: str, line: str, language: str, timeout: float) -> tuple[str, Any, dict]:
        deadline = time.monotonic() + timeout
        while True:
            try:
                s = self.http.get(f"{self.base}/status/{job_id}", headers=self.headers, timeout=60)
                body = s.json() if s.ok else {}
            except Exception:
                body = {}
            status = body.get("status")
            if status == "COMPLETED":
                return job_id, body.get("output"), {key: body.get(key) for key in ("delayTime", "executionTime", "workerId")}
            if status in ("FAILED", "CANCELLED", "TIMED_OUT"):
                self.journal.write(step=step, line=line, language=language, status="failed", jobId=job_id, runpod=status)
                output = body.get("output")
                code = output.get("code") if isinstance(output, dict) else None
                raise RuntimeError(f"RunPod-jobbet {job_id} slutade med {status}: {code or 'ingen kod'}")
            if time.monotonic() > deadline:
                # Avbryts inte och skickas inte om: nästa körning läser samma jobb-id.
                raise UncertainCall(f"RunPod-jobbet {job_id} blev inte klart i tid; nästa körning läser av samma jobb")
            time.sleep(self.poll)


# ---------------------------------------------------------------------------- plan
def take_voice(out: Path, file_name: str, sha256: str) -> dict[str, Any] | None:
    """Rösten som gjorde tagningen: bakjournalens senaste rad för exakt de här bytesen (write_take skriver den)."""
    path = out / "bake_journal.json"
    entries = load_json(path) if path.is_file() else []
    row = next((e for e in reversed(entries) if e.get("file") == file_name and e.get("sha256") == sha256), None)
    return row.get("voice") if row else None


def take_done(out: Path, file_name: str, text: str, admin_id: str, language: str,
              voice: dict[str, Any] | None = None) -> bool:
    """Tagningen finns med exakt text, dealer och språk och, när voice anges, med samma röst (same_sound): en tagning
    med en annan röst, eller vars röst inte står i bakjournalen, görs om (Mauds repliker 7 nov hade en annan röst)."""
    from .voice import same_sound
    decl_path, mp4 = out / "speech_declarations.json", out / file_name
    if not decl_path.is_file() or not mp4.is_file():
        return False
    decl = load_json(decl_path).get(file_name)
    sha = sha256_file(mp4)
    if not (bool(decl) and decl.get("exactText") == text and decl.get("dealerId") == admin_id
            and decl.get("language") == language and decl.get("videoSha256") == sha):
        return False
    return voice is None or same_sound(take_voice(out, file_name, sha), voice)


def audio_ready(journal: Journal, line: str, language: str, voice: dict[str, Any], text: str, mp3: Path) -> bool:
    row = journal.last("tts", line, language)
    return bool(row) and row.get("status") == "ok" and row.get("text") == text and row.get("voice") == voice \
        and mp3.is_file() and row.get("sha256") == sha256_file(mp3)


def plan_series(*, dealer_dir: Path, name: str, admin_id: str, language: str, lines: list[str], texts: dict[str, str],
                voice: dict[str, Any]) -> list[dict[str, Any]]:
    from .speech import speech_file_name
    out = Path(dealer_dir) / rb.OUTPUT_DIR
    journal = Journal(out / JOURNAL_NAME)
    rows = []
    for line in lines:
        text = texts[line]
        mp3 = out / "_work" / line / f"tts-{language}.mp3"
        if take_done(out, speech_file_name(name, line, language), text, admin_id, language, voice):
            state = "klar"
        elif unresolved(journal.last("tts", line, language)):
            state = "osäkert ljudanrop"
        elif audio_ready(journal, line, language, voice, text, mp3):
            runpod = journal.last("runpod", line, language)
            state = "osäkert RunPod-jobb" if unresolved(runpod) else "väntar på RunPod-jobb" \
                if runpod and runpod.get("status") == "submitted" else "ljud klart"
        else:
            state = "behöver ljud"
        rows.append({"line": line, "text": text, "characters": len(text), "state": state, "mp3": mp3})
    return rows


# ---------------------------------------------------------------------------- serien
def run_series(*, dealer_dir: Path, name: str, admin_id: str, language: str, lines: list[str], bank_dir: Path,
               release_sha256: str, voice: dict[str, Any], elevenlabs_key: str, baker: Any,
               pay_elevenlabs: bool, pay_runpod: bool, talbas: str = "pingpong", clear_uncertain: list[str] = (),
               texts: dict[str, str] | None = None, tts: Callable[..., str] = tts_once,
               log: Callable[[str], None] = print) -> dict[str, Any]:
    texts = texts or line_texts(language)
    unknown = [line for line in lines if line not in texts]
    if unknown:
        raise ValueError(f"Okända repliker för {language}: {', '.join(unknown)}")
    out = Path(dealer_dir) / rb.OUTPUT_DIR
    journal = Journal(out / JOURNAL_NAME)
    for line in clear_uncertain:
        for step in ("tts", "runpod"):
            if unresolved(journal.last(step, line, language)):
                journal.write(step=step, line=line, language=language, status="cleared",
                              note="kontrollerat för hand; ett nytt anrop får skickas")
    plan = plan_series(dealer_dir=dealer_dir, name=name, admin_id=admin_id, language=language, lines=lines, texts=texts,
                       voice=voice)
    for row in plan:
        log(f"  {row['line']:<16} {row['characters']:>3} tecken  {row['state']:<22} \"{row['text']}\"")
    todo = [r for r in plan if r["state"] != "klar"]
    blocked = [r for r in todo if r["state"].startswith("osäkert")]
    need_audio = [r for r in todo if r["state"] == "behöver ljud"]
    chars = sum(r["characters"] for r in need_audio)
    summary = {"lines": len(plan), "done": len(plan) - len(todo), "blocked": [r["line"] for r in blocked],
               "elevenlabsCharacters": chars, "bakes": len(todo) - len(blocked), "baker": baker.kind}
    log(f"Kvar: {len(todo)} av {len(plan)}; ElevenLabs {chars} tecken för {len(need_audio)} repliker; "
        f"bakning {summary['bakes']} jobb via {baker.kind}"
        + (f"; osäkra (skickas inte om): {', '.join(summary['blocked'])}" if blocked else ""))
    if not todo or len(blocked) == len(todo):
        return {**summary, "status": "klar" if not todo else "blockerad"}
    # Ingen GPU, ingen image eller en image med en annan release: stanna innan något betalt görs.
    log(f"Bakning: {baker.check(release_sha256=release_sha256)}")
    if need_audio and not pay_elevenlabs:
        return {**summary, "status": "plan", "reason": f"--pay-elevenlabs krävs för {chars} ElevenLabs-tecken"}
    if baker.kind == "runpod" and not pay_runpod:
        return {**summary, "status": "plan", "reason": f"--pay-runpod krävs för {summary['bakes']} RunPod-jobb"}
    if need_audio and not elevenlabs_key:
        raise RuntimeError("ELEVENLABS_API_KEY saknas i dealer-factorys .env")
    bank = rb.read_bank(bank_dir)
    if bank["receipt"]["dealerId"] != admin_id:
        raise ValueError(f"Banken gäller {bank['receipt']['dealerId']}, inte {admin_id}")
    if talbas == "talkropp":
        rb.talkropp_clip(bank["sources"])  # före första betalda anropet: banken ska ha tal-kroppen
    copy = backup_before_voice_change(out, journal, name, language, [r for r in todo if r not in blocked], voice, log)
    results: dict[str, Any] = {}
    for row in todo:
        line, text = row["line"], row["text"]
        if row["state"].startswith("osäkert"):
            results[line] = row["state"]
            continue
        work = out / "_work" / line
        work.mkdir(parents=True, exist_ok=True)
        try:
            if row["state"] == "behöver ljud":
                journal.write(step="tts", line=line, language=language, status="sending", text=text, voice=voice,
                              characters=len(text))
                try:
                    tts(elevenlabs_key, voice, text, row["mp3"])
                except UncertainCall as exc:
                    journal.write(step="tts", line=line, language=language, status="uncertain", reason=str(exc))
                    results[line] = f"osäkert ljudanrop: {exc}"
                    log(f"{line}: {exc} – skickas inte om; kontrollera ElevenLabs historik, sedan --clear-uncertain {line}")
                    continue
                except Exception as exc:
                    journal.write(step="tts", line=line, language=language, status="refused", reason=str(exc)[:200])
                    raise
                journal.write(step="tts", line=line, language=language, status="ok", text=text, voice=voice,
                              characters=len(text), sha256=sha256_file(row["mp3"]))
            pcm = rb.trim_and_convert(row["mp3"], work / "speech.pcm")
            total = rb.pcm_frames(len(pcm))
            rows = rb.talbas_rows(bank["sources"], total, talbas)
            saved = work / f"series-job-{language}.json"
            runpod_row = journal.last("runpod", line, language)
            known = runpod_row.get("jobId") if baker.kind == "runpod" and runpod_row and runpod_row.get("status") == "submitted" else None
            if known:
                if not saved.is_file():
                    raise UncertainCall(f"RunPod-jobbet {known} är skickat men jobbfilen saknas; skickas inte om")
                job_input = load_json(saved)["input"]
            else:
                job_input = rb.build_job(bank, release_sha256, rows, pcm,
                                         request_id=f"{admin_id[:30]}-{line}-{language}-{secrets.token_hex(4)}")
                save_json(saved, {"input": job_input})
            log(f"{line}: tal {len(pcm) / 2 / rb.PCM_RATE:.2f} s → {total} rutor ({total / rb.FPS:.2f} s), talbas {talbas}")
            if baker.kind == "runpod":
                job_id, output, meta = baker.bake(job_input, line, language, known)
            else:
                job_id, output, meta = baker.bake(job_input, bank_dir, bank, work)
            data, video = rb.verify_result(output, job_input, job_id)
            if baker.kind == "runpod":
                journal.write(step="runpod", line=line, language=language, status="complete", jobId=job_id, **meta)
            binding = job_input["binding"]
            tts_row = journal.last("tts", line, language) or {}
            written = rb.write_take(Path(dealer_dir), name, line, language, data, video, admin_id=admin_id, text=text,
                                    journal={"line": line, "language": language, "text": text, "voice": voice,
                                             "talbas": talbas, "baker": baker.kind, "job": {"id": job_id, **meta},
                                             "requestId": binding["requestId"], "releaseSha256": binding["releaseSha256"],
                                             "bank": {k: binding[k] for k in ("dealerId", "workerAvatar", "sourceSetSha256",
                                                                               "avatarSha256", "bankReceiptSha256")},
                                             "pcmSha256": output["attestation"]["pcmSha256"],
                                             "planSha256": output["attestation"]["planSha256"],
                                             "ttsSha256": tts_row.get("sha256")})
            rb.check_local(Path(written["file"]), video["frameCount"])
            results[line] = Path(written["file"]).name
            log(f"{line}: klart → {Path(written['file']).name} ({video['frameCount']} rutor)")
        except UncertainCall as exc:
            results[line] = f"osäkert: {exc}"
            log(f"{line}: {exc}")
        except Exception as exc:
            results[line] = f"fel: {exc}"
            log(f"{line}: FEL {exc}")
    failed = [k for k, v in results.items() if not str(v).endswith(".mp4")]
    return {**summary, "status": "klar" if not failed else "delvis", "results": results,
            **({"copy": str(copy)} if copy else {})}


# Mellanfiler som görs om ur ljudet och banken; de följer inte med i kopian före ett röstbyte.
COPY_SKIPS = ("*.pcm", "worker-take.mp4", "take-normalized.mp4", "local-job.json", "local-result.json", "*.part",
              "*.tmp.mp4", "dealer-factory-docker.sh")


def backup_before_voice_change(out: Path, journal: Journal, name: str, language: str, rows: list[dict[str, Any]],
                               voice: dict[str, Any], log: Callable[[str], None] = print) -> Path | None:
    """En daterad kopia av speech-runpod (speech-runpod-kopia-<tid>) före en körning som skriver över en tagning
    (MP4) eller ett ljud (tts-<språk>.mp3) som gjordes med en annan eller okänd röst: tagningarna har samma filnamn per
    replik och språk, så den gamla rösten finns annars bara kvar i Admin. Svarar kopians mapp, annars None."""
    from .speech import speech_file_name
    from .voice import same_sound
    changed = []
    for row in rows:
        mp4 = out / speech_file_name(name, row["line"], language)
        made = [take_voice(out, mp4.name, sha256_file(mp4))] if mp4.is_file() else []
        if row["state"] == "behöver ljud" and row["mp3"].is_file():  # ljudet görs om och skrivs över
            made.append((journal.last("tts", row["line"], language) or {}).get("voice"))
        other = [v for v in made if not same_sound(v, voice)]
        if other:
            changed.append(f"{row['line']} ({(other[0] or {}).get('voiceId') or 'okänd röst'})")
    if not changed:
        return None
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target, n = out.with_name(f"{out.name}-kopia-{stamp}"), 2
    while target.exists():
        target, n = out.with_name(f"{out.name}-kopia-{stamp}-{n}"), n + 1
    shutil.copytree(out, target, ignore=shutil.ignore_patterns(*COPY_SKIPS))
    log(f"Rösten byts till {voice['voiceId']} för {', '.join(changed)}: kopia av {out.name} i {target} "
        "innan tagningarna och ljuden skrivs över.")
    return target


# ---------------------------------------------------------------------------- bank (en gång per dealer)
TALKROPP_SUFFIX = "-talkropp"


def bank_dir_for(dealer_dir: Path, admin_id: str, talkropp: bool = False) -> Path:
    """Bankens mapp. En bank med tal-kropp (vila + tal-kropp) har en egen mapp, så att en äldre bank ur bara
    viloklippet (talbas pingpong) ligger kvar orörd och aldrig återanvänds för talbas talkropp."""
    return Path(dealer_dir) / BANK_DIR / (admin_id + (TALKROPP_SUFFIX if talkropp else ""))


UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


def _source_clip(mp4: Path, video_id: str, what: str, flag: str, probe: Callable[[Path], Any]) -> dict[str, Any]:
    if not UUID.fullmatch(video_id or ""):
        raise ValueError(f"{flag} ska vara klippets UUID i Admin")
    info = probe(mp4)
    if (info.width, info.height) != (1080, 1920) or abs(info.fps - 24) > 1e-6 or not 1 <= info.frames <= 600:
        raise ValueError(f"{what} ska vara 1080x1920, 24 fps, högst 600 rutor (är {info})")
    return {"videoId": video_id, "take": f"clip-{video_id}", "sha256": sha256_file(mp4),
            "bytes": Path(mp4).stat().st_size, "fps": 24, "frameCount": info.frames, "width": 1080, "height": 1920}


def make_sources(idle_mp4: Path, video_id: str, admin_id: str, rest_frame: int, out_dir: Path,
                 talkropp_mp4: Path | None = None, talkropp_video_id: str | None = None,
                 probe: Callable[[Path], Any] | None = None) -> Path:
    """Källset för banken ur dealerns viloklipp och, valfritt, tal-kroppen (samma klipp som i Admin, med Admins
    video-id). VILA-rutan ligger alltid i viloklippet; tal-kroppen är bankens andra klipp (talbas talkropp)."""
    if probe is None:
        from .media import probe
    rest_clip = _source_clip(idle_mp4, video_id, "Viloklippet", "--idle-video-id", probe)
    if not 0 <= rest_frame < rest_clip["frameCount"]:
        raise ValueError("VILA-rutan ligger utanför klippet")
    files = [(idle_mp4, rest_clip)]
    if (talkropp_mp4 is None) != (talkropp_video_id is None):
        raise ValueError("--talkropp kräver --talkropp-video-id (och tvärtom)")
    if talkropp_mp4 is not None:
        body = _source_clip(talkropp_mp4, talkropp_video_id, "Tal-kroppen", "--talkropp-video-id", probe)
        if body["videoId"] == video_id or body["sha256"] == rest_clip["sha256"]:
            raise ValueError("Tal-kroppen ska vara ett eget klipp med eget video-id")
        files.append((talkropp_mp4, body))
    (out_dir / "sources").mkdir(parents=True, exist_ok=True)
    for mp4, clip in files:
        shutil.copyfile(mp4, out_dir / "sources" / f"{clip['videoId']}.mp4")
    # Bankbyggaren (tools/build-moving-speech-bank.py) kräver klippen sorterade på video-id.
    clips = sorted((clip for _, clip in files), key=lambda c: c["videoId"])
    payload = {"schemaVersion": 1, "dealerId": admin_id, "workerAvatar": admin_id, "clips": clips,
               "rest": {"videoId": video_id, "frame": rest_frame}}
    payload["sourceSetSha256"] = hashlib.sha256(rb.canonical(payload).encode()).hexdigest()
    save_json(out_dir / "sources.json", payload)
    return out_dir


def prepare_bank(*, dealer_dir: Path, admin_id: str, docker: LocalDocker, pool_dir: Path | None = None,
                 sources_dir: Path | None = None, repo: Path | None = None, prep_image: str = DEFAULT_PREP_IMAGE,
                 talkropp: bool = False, log: Callable[[str], None] = print) -> Path:
    """Källset → CPU-pool (tools/build-moving-speech-bank.py) → GPU-förberedd bank (prep-imagen). Återanvänds
    bara när den är gjord av exakt samma källset; en bank ur andra klipp skrivs aldrig över."""
    target = bank_dir_for(dealer_dir, admin_id, talkropp)
    if (target / "bank-receipt.json").is_file():
        bank = rb.read_bank(target)
        wanted = load_json(Path(sources_dir) / "sources.json")["sourceSetSha256"] if sources_dir else None
        if wanted and bank["receipt"]["sourceSetSha256"] != wanted:
            raise ValueError(f"Banken i {target} är gjord av andra klipp; flytta den åt sidan innan en ny görs")
        if talkropp:
            rb.talkropp_clip(bank["sources"])
        log(f"Banken finns redan och återanvänds: {target}")
        return target
    log(f"GPU: {docker.check(prep_image)}")
    if pool_dir is None:
        if sources_dir is None:
            raise ValueError("Ange --pool-dir, --sources-dir eller --idle med --idle-video-id")
        repo = repo or Path(__file__).resolve().parents[4]
        builder = repo / "tools" / "build-moving-speech-bank.py"
        if not builder.is_file():
            raise RuntimeError(f"{builder} saknas: CPU-poolen byggs med repots verktyg")
        from .media import ffmpeg_exe
        pool_dir = Path(dealer_dir) / BANK_DIR / f"{target.name}-pool"
        if not (pool_dir / "bank-receipt.json").is_file():
            r = subprocess.run([sys.executable, str(builder), "--sources", str(sources_dir),
                                "--output", str(pool_dir), "--ffmpeg", ffmpeg_exe()], capture_output=True, text=True)
            if r.returncode != 0:
                raise RuntimeError(f"CPU-poolen kunde inte byggas: {r.stderr[-600:]}")
    receipt = load_json(pool_dir / "bank-receipt.json")
    if receipt.get("status") != "pool-only" or receipt.get("dealerId") != admin_id:
        raise ValueError("Poolen ska ha status pool-only och gälla samma dealer")
    if sources_dir and receipt.get("sourceSetSha256") != load_json(Path(sources_dir) / "sources.json")["sourceSetSha256"]:
        raise ValueError(f"Poolen i {pool_dir} är gjord av andra klipp; flytta den åt sidan innan en ny görs")
    log(f"Förbereder banken på GPU:n ({receipt.get('poolFrames')} rutor)…")
    docker.prep(pool_dir, sha256_file(pool_dir / "bank-receipt.json"), target, prep_image)
    rb.read_bank(target)
    log(f"Banken klar: {target}")
    return target


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


__all__ = ["Journal", "LocalDocker", "NoGpu", "RunPodEndpoint", "UncertainCall", "WorkerImageError", "line_texts",
           "make_sources", "plan_series", "prepare_bank", "run_series", "tts_once", "bank_dir_for",
           "backup_before_voice_change", "DEFAULT_WORKER_IMAGE", "DEFAULT_PREP_IMAGE", "TALKROPP_SUFFIX"]
