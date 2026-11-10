"""Rösten för dealerns repliker (cli.py speech, speech-runpod och speech-series).

Ordningen (Jakob 2026-11-10: Mauds repliker gjordes med en annan röst än den hon har i Admin):
  1. en uttrycklig --voice-id, som förut;
  2. dealerns sparade talprofil (Admin, dealers[].speechProfile.voice i projektdokumentet: röst, modell, språk och
     inställningar), som tal-jobbet läser ur Admin och ger med --voice-profile;
  3. fabrikens förval ELEVENLABS_VOICE_ID, bara när dealern saknar sparad röst.
En talprofil hos en annan leverantör än ElevenLabs stoppas: talserien gör bara ElevenLabs-ljud, och förvalet vore en
annan röst än dealerns rörliga tal. Ett röst-id är en offentlig identitet hos leverantören, ingen nyckel.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .runpod_bake import PROVEN_VOICE_SETTINGS

DEFAULT_MODEL = "eleven_multilingual_v2"
SOURCES = {"flag": "uttrycklig --voice-id", "profile": "dealerns talprofil", "default": "fabrikens förval ELEVENLABS_VOICE_ID"}
_ID = re.compile(r"^[A-Za-z0-9]{8,64}$")
_MODEL = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
# Det som avgör ljudet. Språket är profilens avsikt (ElevenLabs multilingual_v2 tar ingen språkkod) och räknas inte.
SOUND_KEYS = ("provider", "voiceId", "modelId", "settings")


class VoiceError(ValueError):
    """Rösten går inte att avgöra: ingen eller en ogiltig röst."""


def read_profile(value: str | None) -> dict[str, Any] | None:
    """--voice-profile: talprofilens röst (dealers[].speechProfile.voice) eller hela speechProfile, som JSON eller som
    sökväg till en JSON-fil. En profil utan röst (voice null) är ingen sparad röst."""
    if not value or not value.strip():
        return None
    text = value.strip()
    try:
        data = json.loads(text if text.startswith("{") else Path(text).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise VoiceError(f"--voice-profile går inte att läsa: {exc}") from exc
    if isinstance(data, dict) and "voice" in data and "provider" not in data:
        data = data["voice"]
    if data is None:
        return None
    if not isinstance(data, dict):
        raise VoiceError("--voice-profile ska vara talprofilens röst {provider, voiceId, modelId, …}.")
    return data


def _voice(voice_id: str, model_id: str, settings: dict[str, Any] | None) -> dict[str, Any]:
    if not _ID.fullmatch(voice_id or ""):
        raise VoiceError(f"Ogiltigt ElevenLabs röst-id: {voice_id!r}")
    if not _MODEL.fullmatch(model_id or ""):
        raise VoiceError(f"Ogiltig ElevenLabs-modell: {model_id!r}")
    return {"provider": "elevenlabs", "voiceId": voice_id, "modelId": model_id,
            "settings": dict(settings) if settings else dict(PROVEN_VOICE_SETTINGS)}


def resolve_voice(*, voice_id: str | None = None, model_id: str | None = None, settings: dict[str, Any] | None = None,
                  profile: dict[str, Any] | None = None, default_voice_id: str | None = None) -> tuple[dict[str, Any] | None, str | None]:
    """(röst, källa) där källan är flag, profile eller default; (None, None) när ingen röst finns. En uttrycklig
    modell eller uttryckliga inställningar vinner också över profilens."""
    if voice_id and voice_id.strip():
        return _voice(voice_id.strip(), model_id or DEFAULT_MODEL, settings), "flag"
    if profile:
        provider = profile.get("provider")
        if provider != "elevenlabs":
            raise VoiceError(f"Dealerns talprofil har rösten hos {provider or 'okänd leverantör'}; talserien gör bara "
                             "ElevenLabs-ljud. Spara en ElevenLabs-röst för dealern i Admin eller ange --voice-id.")
        voice = _voice(str(profile.get("voiceId") or ""), model_id or profile.get("modelId") or DEFAULT_MODEL,
                       settings or profile.get("settings"))
        if isinstance(profile.get("language"), str) and profile["language"]:
            voice["language"] = profile["language"]
        return voice, "profile"
    if default_voice_id and default_voice_id.strip():
        return _voice(default_voice_id.strip(), model_id or DEFAULT_MODEL, settings), "default"
    return None, None


def describe(voice: dict[str, Any], source: str) -> str:
    """Raden i loggen: vilken röst och varifrån."""
    s = voice.get("settings") or {}
    tuning = "/".join(str(s.get(key, "–")) for key in ("stability", "similarity_boost", "style"))
    return (f"Röst: {voice['provider']} {voice['voiceId']} · {voice['modelId']} · språk {voice.get('language', '–')} · "
            f"inställningar {tuning}{' boost' if s.get('use_speaker_boost') else ''} · ur {SOURCES.get(source, source)}")


def same_sound(a: Any, b: Any) -> bool:
    """Samma röst, modell och inställningar (det som avgör ljudet i en tagning)."""
    return isinstance(a, dict) and isinstance(b, dict) and all(a.get(key) == b.get(key) for key in SOUND_KEYS)


__all__ = ["DEFAULT_MODEL", "SOURCES", "VoiceError", "describe", "read_profile", "resolve_voice", "same_sound"]
