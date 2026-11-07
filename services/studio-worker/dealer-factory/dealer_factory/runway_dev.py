"""Tunn klient mot Runway Dev API (api.dev.runwayml.com, version 2024-11-06).

Endpoints som används:
  POST /v1/uploads           -> {uploadUrl, fields, runwayUri}
  POST /v1/text_to_image     -> {id, estimatedCost}
  POST /v1/video_to_video    -> {id, estimatedCost}
  GET  /v1/tasks/{id}        -> status PENDING|THROTTLED|RUNNING|SUCCEEDED|FAILED|CANCELLED
"""
from __future__ import annotations

import mimetypes
import time
from pathlib import Path
from typing import Any, Callable

import requests

from .config import (
    API_HOST, API_VERSION, HTTP_TIMEOUT, IMAGE_MODEL, IMAGE_QUALITY, IMAGE_RATIO,
    UPLOAD_TIMEOUT, VIDEO_MODEL,
)

# Fel där anslutningen aldrig kom upp – anropet nådde inte Runway och kan skickas igen utan risk.
_NOT_SENT_MARKERS = ("NewConnectionError", "Failed to establish a new connection", "Name or service not known",
                     "getaddrinfo failed", "Temporary failure in name resolution", "nodename nor servname")
MAX_OFFLINE_SECONDS = 1800   # så länge väntan på ett jobb tål att nätet/Runway är borta

TERMINAL_OK = {"SUCCEEDED"}
TERMINAL_FAIL = {"FAILED", "CANCELLED"}
RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_RETRIES = 5


class RunwayError(RuntimeError):
    def __init__(self, message: str, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class RunwayDevClient:
    def __init__(self, api_key: str, timeout: int = HTTP_TIMEOUT):
        if not api_key or not api_key.strip():
            raise RunwayError("API-nyckel saknas.")
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers.update({
            "Authorization": f"Bearer {api_key.strip()}",
            "X-Runway-Version": API_VERSION,
        })

    # ---- grund -------------------------------------------------------------
    def _request(self, method: str, path: str, idempotent: bool = True, **kwargs) -> dict[str, Any]:
        """Anrop med omförsök (exponentiell backoff).

        idempotent=False för anrop som BESTÄLLER (betalda jobb): omförsök bara när Runway bevisligen inte tog emot
        anropet (429, eller anslutningen kom aldrig upp). Vid 5xx/timeout efter skickat anrop görs inget nytt försök –
        annars kan samma jobb beställas och debiteras två gånger (API:t saknar idempotensnyckel)."""
        last_exc: Exception | None = None
        retry_codes = RETRY_STATUS if idempotent else {429}
        for attempt in range(MAX_RETRIES):
            try:
                resp = self.session.request(method, f"{API_HOST}{path}", timeout=self.timeout, **kwargs)
            except (requests.ConnectionError, requests.Timeout) as exc:
                last_exc = exc
                never_sent = isinstance(exc, requests.exceptions.ConnectTimeout) or any(m in str(exc) for m in _NOT_SENT_MARKERS)
                if not idempotent and not never_sent:
                    raise RunwayError(f"Osäkert om {path} nådde Runway ({exc}). Inget automatiskt nytt försök (för att inte beställa "
                                      f"två gånger) – kontrollera jobblistan på dev.runwayml.com och kör sedan igen.") from exc
                time.sleep(2 ** attempt)
                continue
            if resp.status_code in retry_codes and attempt < MAX_RETRIES - 1:
                wait = 2 ** attempt
                retry_after = resp.headers.get("Retry-After")
                if retry_after and retry_after.isdigit():
                    wait = max(wait, int(retry_after))
                time.sleep(wait)
                continue
            if not resp.ok:
                try:
                    payload = resp.json()
                except Exception:
                    payload = resp.text[:600]
                raise RunwayError(f"Runway {resp.status_code} på {path}: {payload}", resp.status_code)
            return resp.json() if resp.content else {}
        raise RunwayError(f"Nätverksfel mot {path} efter {MAX_RETRIES} försök: {last_exc}")

    # ---- uppladdning -------------------------------------------------------
    def upload_file(self, file_path: str | Path) -> str:
        """Laddar upp en lokal fil som ephemeral asset och returnerar runwayUri."""
        path = Path(file_path)
        ticket = self._request("POST", "/v1/uploads", json={"filename": path.name, "type": "ephemeral"})
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        last = ""
        for attempt in range(3):
            with path.open("rb") as fh:
                try:
                    r = requests.post(
                        ticket["uploadUrl"],
                        data=dict(ticket.get("fields") or {}),
                        files={"file": (path.name, fh, mime)},
                        timeout=UPLOAD_TIMEOUT,
                    )
                except (requests.ConnectionError, requests.Timeout) as exc:
                    last = str(exc)
                    time.sleep(2 ** attempt)
                    continue
            if r.ok:
                return ticket["runwayUri"]
            last = f"{r.status_code} {r.text[:300]}"
            if r.status_code < 500:
                break
            time.sleep(2 ** attempt)
        raise RunwayError(f"Uppladdning misslyckades för {path.name}: {last}")

    # ---- bild --------------------------------------------------------------
    def create_character_image(self, prompt: str, pose_image_uri: str, identity_image_uri: str | None = None) -> dict[str, Any]:
        # OBS: gpt_image_2_5_flare tar inget seed-fält (additionalProperties: false).
        refs = [{"uri": pose_image_uri, "tag": "pose"}]
        if identity_image_uri:
            refs.append({"uri": identity_image_uri, "tag": "identity"})
        body: dict[str, Any] = {
            "model": IMAGE_MODEL,
            "promptText": prompt,
            "ratio": IMAGE_RATIO,
            "quality": IMAGE_QUALITY,
            "background": "opaque",
            "outputCount": 1,
            "referenceImages": refs,
        }
        return self._request("POST", "/v1/text_to_image", idempotent=False, json=body)

    # ---- video -------------------------------------------------------------
    def create_video_edit(self, source_video_uri: str, keyframe_image_uri: str, prompt: str, seed: int | None = None,
                          keyframes: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        """keyframes: hela listan [{uri, seconds}] (nyckelbilderna i par, snabblagets nyckelbilder.mjs); annars bara
        referensbilden vid 0 s. Runway tar en tid högst källans längd i hela sekunder nedåt."""
        body: dict[str, Any] = {
            "model": VIDEO_MODEL,
            "videoUri": source_video_uri,
            "promptText": prompt[:1000],
            "keyframes": keyframes or [{"uri": keyframe_image_uri, "seconds": 0}],
            "outputFormat": "mp4",
        }
        if seed is not None:
            body["seed"] = int(seed)
        return self._request("POST", "/v1/video_to_video", idempotent=False, json=body)

    # ---- tasks -------------------------------------------------------------
    def get_task(self, task_id: str) -> dict[str, Any]:
        return self._request("GET", f"/v1/tasks/{task_id}")

    def wait_for_task(self, task_id: str, poll_seconds: int = 8, logger: Callable[[str], None] | None = None, label: str = "",
                      max_offline_seconds: int = MAX_OFFLINE_SECONDS) -> dict[str, Any]:
        """Väntar på ett jobb. Tappat nät eller 5xx avbryter inte väntan (jobbet fortsätter och debiteras hos Runway);
        först efter max_offline_seconds utan kontakt ges det upp. 4xx (t.ex. 404) och FAILED/CANCELLED avbryter direkt."""
        last = None
        offline_since: float | None = None
        while True:
            try:
                task = self.get_task(task_id)
            except RunwayError as exc:
                if exc.status_code is not None and exc.status_code < 500:
                    raise
                now = time.monotonic()
                if offline_since is None:
                    offline_since = now
                    if logger:
                        logger(f"{label or task_id}: ingen kontakt med Runway ({exc.status_code or 'nät'}) – väntar och försöker igen")
                if now - offline_since > max_offline_seconds:
                    raise
                time.sleep(min(60, max(poll_seconds, 5) * 2))
                continue
            if offline_since is not None and logger:
                logger(f"{label or task_id}: kontakten tillbaka")
            offline_since = None
            status = str(task.get("status", "")).upper()
            progress = task.get("progress")
            line = f"{label or task_id}: {status}" + (f" {int(progress * 100)}%" if isinstance(progress, (int, float)) else "")
            if logger and line != last:
                logger(line)
                last = line
            if status in TERMINAL_OK:
                return task
            if status in TERMINAL_FAIL:
                raise RunwayError(f"{label or task_id} {status}: {task.get('failure') or ''} [{task.get('failureCode') or ''}]")
            time.sleep(poll_seconds)

    @staticmethod
    def output_url(task: dict[str, Any]) -> str:
        out = task.get("output")
        if isinstance(out, list) and out:
            first = out[0]
            if isinstance(first, str):
                return first
            if isinstance(first, dict):
                for k in ("url", "uri"):
                    if first.get(k):
                        return first[k]
        raise RunwayError(f"Ingen output-URL i task {task.get('id')}: {str(task)[:300]}")

    @staticmethod
    def cost_credits(task: dict[str, Any]) -> float | None:
        for key in ("cost", "estimatedCost"):
            c = task.get(key)
            if isinstance(c, dict) and isinstance(c.get("credits"), (int, float)):
                return float(c["credits"])
        return None

    def download(self, url: str, destination: str | Path) -> Path:
        destination = Path(destination)
        destination.parent.mkdir(parents=True, exist_ok=True)
        tmp = destination.with_suffix(destination.suffix + ".part")
        last = ""
        for attempt in range(MAX_RETRIES):
            try:
                with requests.get(url, stream=True, timeout=UPLOAD_TIMEOUT) as r:
                    if r.status_code in RETRY_STATUS:
                        last = str(r.status_code)
                        time.sleep(2 ** attempt)
                        continue
                    if not r.ok:
                        raise RunwayError(f"Nedladdning misslyckades: {r.status_code}", r.status_code)
                    with tmp.open("wb") as fh:
                        for chunk in r.iter_content(chunk_size=1024 * 1024):
                            if chunk:
                                fh.write(chunk)
                tmp.replace(destination)
                return destination
            except (requests.ConnectionError, requests.Timeout) as exc:
                last = str(exc)
                time.sleep(2 ** attempt)
        raise RunwayError(f"Nedladdning misslyckades efter {MAX_RETRIES} försök: {last}")
