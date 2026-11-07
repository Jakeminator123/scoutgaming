"""Export för Admin: allt en dealer behöver i scoutgaming Admin, samlat i dealer_outputs/<namn>/admin_export/.

  klipp/   de 38 giv-, vilo- och övergångsklippen (oförändrade bytes ⇒ samma sha256 som i profilen)
  tal/     talklippen (<namn>_<replik>-sv-1.mp4)
  filmed_profile.json / filmed_measurement.json      landningarna (PUT {profile} / {measurement})
  speech_declarations.json / speech_texts.json / speech_manifest.json   talets deklarationer (dealerId = Admin-id)
  LÄS-MIG.txt   ordningen i Admin + färdiga konsolsnuttar med Admin-id ifyllt
Inget skickas till Admin härifrån; exporten är filer att ladda upp.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any, Callable

from .config import FINAL_ASSET_ORDER
from .speech import REQUIRED_SPEECH_LINES, SWEDISH_LINES, SpeechJob, speech_file_name
from .utils import load_json, sha256_file, save_json
from .profile import profile_from_current_files, build_measurement

EXPORT_DIRNAME = "admin_export"


def asset_file(dealer_dir: Path, name: str, asset: str) -> Path:
    return Path(dealer_dir) / "generated" / "assets" / f"{name}_{asset}.mp4"


def peek_files(dealer_dir: Path, name: str) -> dict[str, Any]:
    """Vilka filer som finns (läser bara)."""
    d = Path(dealer_dir)
    g = d / "generated"
    clips = sum(asset_file(d, name, a).is_file() for a in FINAL_ASSET_ORDER)
    speech = sum((g / "speech" / speech_file_name(name, line)).is_file() for line in REQUIRED_SPEECH_LINES)
    admin_id = None
    fresh = True
    try:
        if (g / "speech" / "speech_declarations.json").is_file():
            decl = load_json(g / "speech" / "speech_declarations.json")
            admin_id = next(iter(decl.values()), {}).get("dealerId")
            # Varje deklarerad sha256 måste vara filens NUVARANDE sha256 (filer som kopierats/synkats kan ha ändrats,
            # t.ex. fått ett metadata-block). Annars: exportera igen – exporten räknar om från filerna.
            for file, rec in decl.items():
                f = g / "speech" / file
                if not f.is_file() or sha256_file(f) != rec.get("videoSha256"):
                    fresh = False
                    break
    except Exception:  # noqa: BLE001
        admin_id, fresh = None, False
    return {"clips": clips, "clipsTotal": len(FINAL_ASSET_ORDER),
            "profile": (g / "filmed_profile.json").is_file(), "measurement": (g / "filmed_measurement.json").is_file(),
            "speech": speech, "speechTotal": len(REQUIRED_SPEECH_LINES),
            "declarations": (g / "speech" / "speech_declarations.json").is_file(), "declarationsAdminId": admin_id,
            "declarationsFresh": fresh,
            "texts": (g / "speech" / "speech_texts.json").is_file(), "export": (d / EXPORT_DIRNAME / "LÄS-MIG.txt").is_file()}


SPEECH_SNIPPET = """(async () => {{
  const declarations = {declarations};
  const registry = await (await fetch('/admin-app/api/videos', {{cache: 'no-store'}})).json();
  for (const [file, recordedSpeech] of Object.entries(declarations)) {{
    const video = registry.videos.find(v => v.sha256 === recordedSpeech.videoSha256 && v.classification?.dealerId === recordedSpeech.dealerId);
    if (!video) {{
      const named = registry.videos.find(v => v.classification?.dealerId === recordedSpeech.dealerId && (v.classification?.label === file || v.label === file));
      console.log(named ? `HASH SKILJER: ${{file}} finns i Admin med en annan sha256 – filen har ändrats efter exporten. Exportera igen i appen (steg 5) på datorn där filerna ligger och kör snutten på nytt.`
                        : `FINNS INTE i Admin: ${{file}} – ladda upp den först.`);
      continue;
    }}
    if (video.classification.recordedSpeech) {{ console.log('redan deklarerad:', file); continue; }}
    const res = await fetch('/admin-app/api/videos/classify', {{method: 'POST', headers: {{'Content-Type': 'application/json'}},
      body: JSON.stringify({{id: video.id, sha256: video.sha256, previous: video.classification, metadata: {{...video.classification, recordedSpeech}}}})}});
    console.log(res.ok ? 'OK ' : 'FEL', file, res.ok ? '' : await res.text());
  }}
}})();"""


def readme_text(name: str, admin_id: str, clips: int, speech: list[str], has_profile: bool, declarations: dict[str, Any] | None) -> str:
    missing = [line for line in REQUIRED_SPEECH_LINES if line not in speech]
    parts = [
        f"Dealer {name} → Admin-dealer {admin_id}",
        "=" * 60,
        f"klipp/  {clips} klipp (giv, hål, vänd, vila, skoövergångar)",
        f"tal/    {len(speech)} talklipp" + (f"  – SAKNAS för delat bord: {', '.join(missing)}" if missing else "  – alla 10 som krävs"),
        "",
        "Ordning i Admin (Admin › Dealers › <dealer>):",
        "  1. Ladda upp de filer i klipp/ och tal/ som saknas hos dealern (Lägg till klipp). Återanvänd befintliga filer med samma SHA.",
        "     Filnamnen föreslår fack, poser och språk. Ändrade bytes är en ny filversion och behöver ny mätning/granskning.",
        "     Klicka den föreslagna poskedjan på posN/posdealer/hole/flip.",
        "  2. Skoövergångar som standard: *_vila_till_redo i 'Till skon', *_redo_till_vila i 'Från skon'.",
        "  3. Kontrollera rätt version av varje tagning. Äldre filer kan finnas kvar utan att vara kopplade till givbanken.",
        ("  4. Deklarera talet: kör TAL-snutten nedan i webbläsarens konsol (F12 → Console) på en Admin-sida." if declarations else
         "  4. Talklipp saknas ännu: appens steg '4. Skapa talklipp' (delat bord kräver 10), exportera sedan igen."),
        "  5. Mät omätta klipp (dealerns klipp-flik)." + (" Görs EFTER steg 4 (deklarationen tar bort en tidigare mätning)." if declarations else ""),
        ("  6. Landningar: välj filmed_profile.json och klicka Importera profil (kräver spelmotor med capability v35)." if has_profile else
         "  6. Filmad profil saknas: kör Bara split/QA och exportera om före import av landningar."),
        "     Koppla för delat bord på Klippkarta och spara. Importen ger inget visuellt godkännande.",
        ("  7. Talen godkänns automatiskt vid Mät speltid; välj standard per replik i talfacken." if declarations else "  7. (Tal: efter talklippen.)"),
        "  8. Kontrollera spelbordets dealer och utseende, granska uppspelningen och publicera spelbordet i Admin.",
        "",
        "Kontroll före Admin (valfri, kräver node + scoutgaming-repot): appens knapp 'Kontrollera mot repot'.",
        "",
    ]
    if declarations:
        parts += ["---- TAL-snutten (deklarationerna är inbakade, dealerId = %s) ----" % admin_id,
                  SPEECH_SNIPPET.format(declarations=json.dumps(declarations, ensure_ascii=False)), ""]
    parts += ["Texterna i talklippen:"] + [f"  {speech_file_name(name, line)}  \"{SWEDISH_LINES[line]}\"" for line in speech]
    return "\n".join(parts) + "\n"


def export_for_admin(dealer_dir: Path, name: str, admin_id: str, logger: Callable[[str], None] = print) -> Path:
    d = Path(dealer_dir)
    admin_id = (admin_id or "").strip()
    if not admin_id:
        raise ValueError("Fyll i dealerns id i Admin (t.ex. jakob-2).")
    # Validate before touching an existing export. All hashes and frame counts
    # come from the current local files, never cached cloud declarations.
    g = d / "generated"
    profile = profile_from_current_files(d, name) if (g / "filmed_profile.json").is_file() else None
    final = d / EXPORT_DIRNAME
    out = d / (EXPORT_DIRNAME + ".tmp")     # byggs vid sidan av och byts in sist: en låst fil förstör aldrig en hel export
    if out.exists():
        _rmtree(out)
    (out / "klipp").mkdir(parents=True)
    copied = 0
    for asset in FINAL_ASSET_ORDER:
        f = asset_file(d, name, asset)
        if f.is_file():
            shutil.copy2(f, out / "klipp" / f.name)
            copied += 1
    if copied < len(FINAL_ASSET_ORDER):
        logger(f"OBS: {len(FINAL_ASSET_ORDER) - copied} av {len(FINAL_ASSET_ORDER)} klipp saknas – kör Bara split/QA.")
    if profile:
        for clip in [*profile["factory"]["takes"].values(), *profile["factory"]["clips"].values()]:
            if sha256_file(out / "klipp" / clip["file"]) != clip["sha256"]:
                raise ValueError(f"{clip['file']}: filen ändrades under exporten. Exportera igen.")
    has_profile = profile is not None
    if profile:
        save_json(out / "filmed_profile.json", profile)
        save_json(out / "filmed_measurement.json", build_measurement(profile))
    speech_lines: list[str] = []
    declarations = None
    if (g / "speech" / "speech_state.json").is_file():
        manifest = SpeechJob(d, name, None, logger=logger).write_manifest(admin_id)   # deklarationer med rätt Admin-id
        if manifest["clips"]:
            (out / "tal").mkdir()
            for c in manifest["clips"]:
                shutil.copy2(g / "speech" / c["file"], out / "tal" / c["file"])
                if sha256_file(out / "tal" / c["file"]) != c["sha256"]:
                    raise ValueError(f"{c['file']}: talfilen ändrades under exporten. Exportera igen.")
                speech_lines.append(c["lineId"])
            for fn in ("speech_declarations.json", "speech_texts.json", "speech_manifest.json"):
                shutil.copy2(g / "speech" / fn, out / fn)
            declarations = load_json(g / "speech" / "speech_declarations.json")
    (out / "LÄS-MIG.txt").write_text(readme_text(name, admin_id, copied, speech_lines, has_profile, declarations), encoding="utf-8")
    if final.exists():
        try:
            _rmtree(final)
        except OSError as exc:
            raise RuntimeError(f"Den gamla exporten är låst ({exc}). Stäng Utforskaren/spelaren i {final} och exportera igen – "
                               f"den nya ligger klar i {out}.") from exc
    _rename(out, final)
    if profile:
        save_json(g / "filmed_profile.json", profile)
        save_json(g / "filmed_measurement.json", build_measurement(profile))
    logger(f"Export klar: {final}  ({copied} klipp, {len(speech_lines)} talklipp, profil: {'ja' if has_profile else 'nej'})")
    return final


def _rmtree(path: Path) -> None:
    """rmtree som tål Windows-lås en kort stund (Utforskaren, miniatyrer, OneDrive) och skrivskyddade filer."""
    import os
    import stat
    import time

    def onerror(func, p, _exc):
        try:
            os.chmod(p, stat.S_IWRITE)
        except OSError:
            pass
        func(p)
    import sys
    for attempt in range(10):
        try:
            if sys.version_info >= (3, 12):
                shutil.rmtree(path, onexc=onerror)
            else:
                shutil.rmtree(path, onerror=onerror)
            return
        except OSError:
            if attempt == 9:
                raise
            time.sleep(0.3)


def _rename(src: Path, dst: Path) -> None:
    import time
    for attempt in range(20):
        try:
            src.rename(dst)
            return
        except PermissionError:
            if attempt == 19:
                raise
            time.sleep(0.25)
