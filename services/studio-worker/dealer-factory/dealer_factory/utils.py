from __future__ import annotations

import hashlib
import json
import os
import time
import threading
from pathlib import Path
from typing import Any

from .config import API_KEY_ENV_NAMES

_json_lock = threading.Lock()


def ensure_dir(path: str | Path) -> Path:
    p = Path(path)
    p.mkdir(parents=True, exist_ok=True)
    return p


def save_json(path: str | Path, data: Any) -> None:
    """Atomisk skrivning. På Windows kan os.replace ge PermissionError om någon läser filen just då (t.ex. appens
    statusvisning) – då försöker vi igen en kort stund i stället för att tappa sparningen."""
    with _json_lock:
        tmp = Path(str(path) + ".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        for attempt in range(40):
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if attempt == 39:
                    raise
                time.sleep(0.05)


def load_json(path: str | Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


_sha_cache: dict[str, tuple[float, int, str]] = {}
_sha_lock = threading.Lock()


def sha256_file(path: str | Path) -> str:
    """SHA-256 med cache på (mtime, storlek), så att upprepade statuskontroller är billiga."""
    p = Path(path)
    st = p.stat()
    key = str(p.resolve())
    with _sha_lock:
        hit = _sha_cache.get(key)
        if hit and hit[0] == st.st_mtime and hit[1] == st.st_size:
            return hit[2]
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    digest = h.hexdigest()
    with _sha_lock:
        _sha_cache[key] = (st.st_mtime, st.st_size, digest)
    return digest


_TRANSLIT = str.maketrans({"å": "a", "ä": "a", "ö": "o", "é": "e", "ü": "u", "ø": "o", "æ": "ae", "ß": "ss"})


def sanitize_name(text: str) -> str:
    """ASCII-slug: 'Äldre kvinna 75 år' -> 'aldre-kvinna-75-ar'. Används för mapp- och filnamn."""
    out = []
    for ch in text.lower().strip().translate(_TRANSLIT):
        if ch.isascii() and ch.isalnum():
            out.append(ch)
        elif ch in {" ", "-", "_", "."}:
            out.append("-")
    s = "".join(out)
    while "--" in s:
        s = s.replace("--", "-")
    return s.strip("-") or "dealer"


def project_root() -> Path:
    return Path(__file__).resolve().parent.parent


def load_env_files() -> list[Path]:
    """Läser .env från projektmappen, dess föräldramapp och arbetskatalogen.
    Befintliga miljövariabler skrivs inte över. Returnerar de filer som lästes."""
    from dotenv import load_dotenv

    candidates = [
        project_root() / ".env",
        project_root().parent / ".env",
        Path.cwd() / ".env",
    ]
    loaded: list[Path] = []
    seen: set[Path] = set()
    for c in candidates:
        if c.is_file() and c.resolve() not in seen:
            seen.add(c.resolve())
            load_dotenv(c, override=False)
            loaded.append(c)
    return loaded


def resolve_api_key(explicit: str | None = None) -> tuple[str, str]:
    """Returnerar (nyckel, källa). Tom nyckel om ingen hittas."""
    if explicit and explicit.strip():
        return explicit.strip(), "argument"
    for name in API_KEY_ENV_NAMES:
        val = os.environ.get(name, "").strip()
        if val:
            return val, name
    return "", ""


def mask_key(key: str) -> str:
    if not key:
        return "(saknas)"
    if len(key) <= 10:
        return "*" * len(key)
    return f"{key[:6]}…{key[-4:]}"
