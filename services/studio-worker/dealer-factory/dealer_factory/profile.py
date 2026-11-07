"""Filmad profil med explicit rörelsekälla, filhash och tidslinje per tagning.
v/iv som klipps ur base/i anger sourceTakeKey. Ingen automatisk visuell acceptans.
Kräver scoutgaming capability v35; äldre kopior läses fortfarande av repot.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from .utils import load_json, sha256_file

KEVIN_PROFILE_FILENAME = "reference/paow_filmed_profile_kevin-c7138759.json"
# PAOW-bankens profil-id i repots register (filmed-profiles/registry.mjs, INHERITED_FILM_BANK_ID); värdet är fryst. En bank
# anger sin egen profil i plan.json (referenceProfile, astrid2-v1 2026-11-07); utan fältet är det PAOW:s fil ovan.
STANDARD_BANK_PROFILE_ID = "kevin-paow-c7138759"
GEOMETRY_KEYS = ("version", "game", "plane", "card", "positions", "tracks")
TIMING_FIELDS = ("track", "offsetFrames", "startPose", "endPose", "firstFaceFrame", "contactFrame", "landFrame", "clearFrame")


# vårt klippnamn -> (Kevins tagning vars objekt vi ärver, Kevins tagning vars RUTNUMMER faktiskt gäller, relation i rutor)
# -v/-iv är klippta ur samma -iu-tagning som base/-i: verklig timing = base:s resp. i:s, slutpose VILA.
def _deal(target: str) -> dict[str, tuple[str, str, str]]:
    n = "posdealer" if target == "dealer" else f"pos{target}"
    return {
        n:         (f"{target}:base", f"{target}:base", "equal"),
        f"{n}-i":  (f"{target}:i",    f"{target}:i",    "equal"),
        f"{n}-v":  (f"{target}:v",    f"{target}:base", "longer"),
        f"{n}-iv": (f"{target}:iv",   f"{target}:i",    "longer"),
    }


TAKE_MAP: dict[str, tuple[str, str, str]] = {
    **{k: v for t in ("1", "2", "3", "4", "5", "6", "7", "dealer") for k, v in _deal(t).items()},
    "hole-i": ("hole:i", "hole:i", "equal"),
    "hole": ("hole:base", "hole:base", "equal"),
    "flip": ("flip:base", "flip:base", "equal"),
}


def _placement(target: str) -> dict[str, str]:
    """Samma lucka som repots filmedTakePlacement: vilken eventId/situation klippet ska klassas som i Admin."""
    if target == "flip":
        event = "reveal.dealer"
    elif target in ("dealer", "hole"):
        event = "deal.dealer"
    else:
        box = int(target) - 1
        event = "deal.player.left" if box < 2 else "deal.player.centre" if box < 5 else "deal.player.right"
    situation = "dealer-hole" if target in ("hole", "flip") else "dealer-up" if target == "dealer" else f"box{int(target) - 1}"
    return {"eventId": event, "situation": situation}


def reference_profile_path(bank_root: Path) -> Path:
    """Bankens registrerade profil: plan.json referenceProfile, annars PAOW:s fil (paow-v1 saknar fältet)."""
    plan_path = bank_root / "plan.json"
    name = (load_json(plan_path) if plan_path.is_file() else {}).get("referenceProfile") or KEVIN_PROFILE_FILENAME
    p = Path(name)
    if p.is_absolute() or ".." in p.parts or not name.startswith("reference/"):
        raise ValueError(f"plan.json referenceProfile måste ligga under reference/ i banken: {name}")
    return bank_root / p


def load_kevin_profile(bank_root: Path) -> dict[str, Any] | None:
    p = reference_profile_path(bank_root)
    return load_json(p) if p.is_file() else None


def build_filmed_profile(dealer_name: str, bank_root: Path, assets: dict[str, dict[str, Any]], keyframe_sha: str | None) -> dict[str, Any] | None:
    """Importformen (PUT {expectedRevision, profile}) med fabrikens uppgifter under `factory`."""
    kevin = load_kevin_profile(bank_root)
    if not kevin:
        return None
    ktakes = {t["key"]: t for t in kevin["takes"]}
    paow = kevin.get("id", STANDARD_BANK_PROFILE_ID) == STANDARD_BANK_PROFILE_ID
    footage = "paow" if paow else "bank"
    takes: list[dict[str, Any]] = []
    factory_takes: dict[str, Any] = {}
    warnings: list[str] = []
    for name, (kkey, timing_key, relation) in TAKE_MAP.items():
        a = assets.get(name)
        if not a or not Path(a["file"]).is_file():
            continue
        kt, tt = ktakes.get(kkey), ktakes.get(timing_key)
        if not kt or not tt:
            warnings.append(f"{name}: ingen Kevin-tagning {kkey}/{timing_key}")
            continue
        sha = sha256_file(a["file"])
        frames = int(a["frames"])
        kframes = int(tt["frames"])
        ok = frames == kframes if relation == "equal" else kframes < frames <= 2 * kframes
        if not ok:
            warnings.append(f"{name}: {frames} rutor, Kevin {kkey} har {kframes} (tillåtet {kframes}" + ("" if relation == "equal" else f"–{2 * kframes}") + ")")
            continue
        # Posevariant och rörelsekälla är skilda identiteter. v/iv är här base/i
        # med påhängd återgång, aldrig Kevins separat filmade v/iv-kortbana.
        take = {**tt, "key": kt["key"], "variant": kt["variant"], "endPose": kt["endPose"]}
        if timing_key != kkey:
            take["sourceTakeKey"] = timing_key
        take["sha256"] = sha
        take["repositoryPath"] = f"dealer-factory/{dealer_name}/{Path(a['file']).name}"
        take["frames"] = frames
        takes.append(take)
        actual = {f: tt[f] for f in TIMING_FIELDS}
        actual["endPose"] = kt["endPose"]
        factory_takes[kt["key"]] = {
            "file": Path(a["file"]).name, "sha256": sha, "frames": frames,
            "footage": f"{footage}-iu" if kt["variant"] in ("v", "iv") else f"{footage}-i",
            "kevinTake": kkey, "kevinSha256": kt["sha256"], "kevinFrames": kframes,
            "sourceTakeKey": timing_key, "sourceSha256": tt["sha256"],
            "timingExact": True,  # deklarerad tidslinje; bildmässig kalibrering granskas separat
            "actualTiming": actual,
            "importedTiming": dict(actual),
            "landFrameDelta": 0,
            "slot": _placement(kt["target"]),
        }
    if not takes:
        return None
    takes.sort(key=lambda t: [k["key"] for k in kevin["takes"]].index(t["key"]))
    extras = {}
    for name in ("idle", "vila_till_redo", "redo_till_vila"):
        a = assets.get(name)
        if a and Path(a["file"]).is_file():
            extras[name] = {"file": Path(a["file"]).name, "sha256": sha256_file(a["file"]), "frames": a["frames"], "poses": a.get("poses")}
    expected = [k for k in ktakes]
    missing = [k for k in expected if k not in factory_takes]
    profile: dict[str, Any] = {
        "version": kevin["version"],
        "id": f"factory-{dealer_name}-{(keyframe_sha or '')[:8] or 'nokf'}",
        "game": kevin["game"],
        "derivedFrom": kevin.get("id", STANDARD_BANK_PROFILE_ID),
        "plane": kevin["plane"], "card": kevin["card"], "positions": kevin["positions"], "tracks": kevin["tracks"],
        "takes": takes,
        "timingEvidence": kevin.get("timingEvidence"),
        "factory": {
            "dealer": dealer_name,
            "keyframeSha256": keyframe_sha,
            "sourceProfile": {"id": kevin.get("id"), "commit": (kevin.get("source") or {}).get("commit")},
            "method": ("PAOW-geometri" if paow else f"Bankens geometri ({kevin.get('id')})") + " och explicit källtagning per klipp; v/iv använder base/i:s kortbana och rutnummer. "
                      "Ruteantal bevisar inte bildmässig överensstämmelse. Importera i Admin › Dealers › Landningar.",
            "takes": factory_takes,
            "missingTakes": missing,
            "clips": extras,
            "visuallyVerified": False,
            "warnings": warnings,
            "notes": [
                "base/-i: rutexakt Kevins tagningar (timingExact=true).",
                "-v/-iv har sourceTakeKey som pekar på base/i. Spelmotorn måste stödja filmedTakeSources (capability v35) innan import.",
                "Både inbyggda och separata skoövergångar använder nu den deklarerade rörelsens tidslinje. Granska kortkontakt och skarvar visuellt.",
                "Klippen måste laddas upp oförändrade (samma bytes) till rätt dealer så att Admin ser samma sha256; klassning per fil i factory.takes[].slot.",
            ],
        },
    }
    return profile


def build_measurement(profile: dict[str, Any] | None) -> dict[str, Any] | None:
    """PUT {expectedRevision, measurement}-formen: egen geometri och VERKLIG timing per klipp, utan kortbanor.

    Kräver i Admin att varje klipp är uppladdat med exakt ruteantal (frames) och poser enligt klassningen."""
    if not profile:
        return None
    takes: dict[str, Any] = {}
    for key, ft in profile["factory"]["takes"].items():
        t = ft["actualTiming"]
        takes[key] = {"sha256": ft["sha256"], "frames": ft["frames"], "startPose": t["startPose"], "endPose": t["endPose"],
                      "contactFrame": t["contactFrame"], "landFrame": t["landFrame"], "clearFrame": t["clearFrame"]}
    return {"card": profile["card"], "plane": profile["plane"], "positions": profile["positions"], "takes": takes}


def profile_from_current_files(dealer_dir: Path, name: str) -> dict[str, Any]:
    """Rebuild the export from the current split and measured local bytes, without generation."""
    from .bank import load_bank
    from .config import FINAL_ASSET_ORDER
    from .media import probe

    bank = load_bank(None, verify_sha=False)
    d = Path(dealer_dir)
    state = load_json(d / "state.json") if (d / "state.json").is_file() else {}
    if not state.get("assets"):
        raise ValueError("Profilen saknar split-underlag. Kör Bara split/QA före export.")
    keyframe = d / "generated" / "dealer_keyframe.png"
    if not keyframe.is_file():
        raise ValueError("Referensbilden saknas. Kör Bara split/QA före export.")
    keyframe_sha = sha256_file(keyframe)
    segments = {seg["name"]: seg for block in bank.blocks for seg in block["segments"] if seg.get("write", True)}
    assets = {}
    for asset in FINAL_ASSET_ORDER:
        path = d / "generated" / "assets" / f"{name}_{asset}.mp4"
        recorded = state["assets"].get(asset)
        if not path.is_file() or not recorded:
            raise ValueError(f"{asset}: klippet saknas i aktuell split. Kör Bara split/QA.")
        block = state.get("blocks", {}).get(recorded.get("block"), {})
        if recorded.get("keyframeSha256") != keyframe_sha or not block.get("generatedSha256") or recorded.get("sourceBlockSha256") != block["generatedSha256"]:
            raise ValueError(f"{asset}: klippet hör till en äldre generering. Kör Bara split/QA.")
        info = probe(path)
        seg = segments[asset]
        expected = seg["endFrameExclusive"] - seg["startFrame"]
        if (info.width, info.height, info.fps, info.frames) != (1080, 1920, bank.fps, expected):
            raise ValueError(f"{asset}: filens mått/fps/rutor stämmer inte med splitten. Kör Bara split/QA.")
        assets[asset] = {"file": str(path), "frames": info.frames, "poses": seg.get("poses")}
    profile = build_filmed_profile(name, bank.root, assets, keyframe_sha)
    if not profile or profile["factory"]["missingTakes"] or profile["factory"]["warnings"]:
        raise ValueError("Den filmade profilen är ofullständig. Kör Bara split/QA.")
    return profile
