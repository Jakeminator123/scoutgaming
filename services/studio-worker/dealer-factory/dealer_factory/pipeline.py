"""Huvudflödet: beskrivning -> referensbild -> 5 block via aleph2 -> ruteexakt split -> QA.

Allt läge sparas i <output>/<dealer>/state.json så att en avbruten körning kan
återupptas utan att betala om färdiga jobb. Steg:

  1. keyframe   : skapar dealerbilden (billig, godkänn innan steg 2)
  2. blocks     : kör video_to_video (aleph2) på valda block, parallellt
  3. split      : klipper blocken till slutklipp, mäter och gör kontaktark
"""
from __future__ import annotations

import copy
import datetime as dt
import math
import shutil
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Callable

from . import __version__
from .bank import BankInfo
from .config import FINAL_ASSET_ORDER, IMAGE_CREDITS_ESTIMATE, MAX_PARALLEL_BLOCKS, OPTIONAL_ASSET_ORDER, POLL_SECONDS, VIDEO_CREDITS_PER_SECOND
from .media import contact_sheet, cut_frames, extract_frame, pad_frames, probe, resize_image, run_ffmpeg, trim_frames
from .profile import build_filmed_profile, build_measurement
from .runway_dev import RunwayDevClient, RunwayError, TERMINAL_FAIL, TERMINAL_OK
from .utils import ensure_dir, load_json, sanitize_name, save_json, sha256_file

LogFn = Callable[[str], None]

IMAGE_PROMPT_TEMPLATE = (
    "Use @pose only for composition. Replace the person with a wholly fictional adult blackjack dealer matching "
    "this description: {description}. Keep the exact same camera angle, portrait framing, body scale, head "
    "position, shoulders, elbow and wrist positions, resting hand pose on the table edge, the plain bright green "
    "chroma-key background, the green table and the card shoe at the same positions. Photorealistic, even studio "
    "lighting, sharp focus. Natural hands with five fingers each. No name badge, no tattoos, no jewelry, no cards in "
    "hand, no chips, no text, no logos, no watermark. One single full-frame image."
)

IMAGE_PROMPT_IDENTITY_TEMPLATE = (
    "Use @pose only for composition. Replace the person with the person shown in @identity: keep that person's face, "
    "facial features, hair, skin tone and build exactly recognizable. {description} Keep the exact same camera angle, "
    "portrait framing, body scale, head position, shoulders, elbow and wrist positions, resting hand pose on the table "
    "edge, the plain bright green chroma-key background, the green table and the card shoe at the same positions as in "
    "@pose. Photorealistic, even studio lighting, sharp focus. Natural hands with five fingers each. No name badge, no "
    "cards in hand, no chips, no text, no logos, no watermark. One single full-frame image."
)
IDENTITY_DEFAULT_DESCRIPTION = "Dress the person as a calm professional blackjack dealer in a dark fitted blazer and white shirt."

VIDEO_PROMPT_TEMPLATE = (
    "Replace only the dealer with the exact fictional dealer shown in the keyframe image, and keep that identity, "
    "face, hair, clothing and accessories identical in every frame. Preserve the original two-handed card dealing "
    "motion, card positions, hand contact timing, pauses, table, card shoe, bright green chroma-key background, fixed "
    "camera and portrait framing exactly. Do not add speech, gestures, extra cards, chips, text or logos."
)


def validate_block_names(bank: BankInfo, blocks: list[str] | None) -> list[str] | None:
    if not blocks:
        return None
    known = [b["block"] for b in bank.blocks]
    bad = [b for b in blocks if b not in known]
    if bad:
        raise ValueError(f"Okända block: {', '.join(bad)}. Giltiga: {', '.join(known)}")
    return blocks


def estimate_credits(bank: BankInfo, blocks: list[str] | None = None, include_image: bool = True) -> dict[str, Any]:
    validate_block_names(bank, blocks)
    per_block = {}
    for b in bank.blocks:
        if blocks and b["block"] not in blocks:
            continue
        seconds = b["frames"] / bank.fps
        per_block[b["block"]] = {"seconds": round(seconds, 3), "credits": math.ceil(seconds * VIDEO_CREDITS_PER_SECOND)}
    video = sum(v["credits"] for v in per_block.values())
    image = IMAGE_CREDITS_ESTIMATE if include_image else 0
    return {"blocks": per_block, "videoCredits": video, "imageCreditsEstimate": image,
            "totalCredits": video + image, "usd": round((video + image) / 100, 2),
            "note": f"{VIDEO_CREDITS_PER_SECOND} krediter/sekund för aleph2; bilden är en uppskattning. Runway avrundar per jobb."}


def block_status_of(st: dict[str, Any], block_file: Path, keyframe_sha: str | None) -> str:
    """todo | running | downloaded | done | stale | failed – ren funktion, skriver inget."""
    status = st.get("status")
    if status in TERMINAL_FAIL:
        return "failed"
    if st.get("taskId") and (status not in TERMINAL_OK or not block_file.is_file()):
        return "running"          # även SUCCEEDED utan fil: ladda bara ned igen, beställ inte nytt
    if block_file.is_file():
        if st.get("keyframeSha256") and keyframe_sha and st["keyframeSha256"] != keyframe_sha:
            return "stale"
        return "done" if st.get("qa", {}).get("framesOk") and st.get("generatedSha256") == sha256_file(block_file) else "downloaded"
    return "todo"


def dealer_dir_name(description: str = "", dealer_name: str | None = None) -> str:
    """Samma namnregel som DealerJob använder för mappen."""
    return sanitize_name(dealer_name or (description or "")[:40])


def peek_dealer(output_root: str | Path, name: str, blocks: list[str]) -> dict[str, Any] | None:
    """Läser en dealers läge från disk utan att skapa mappar eller skriva något.
    Returnerar None om dealern inte finns."""
    d = Path(output_root) / name
    state_path = d / "state.json"
    if not state_path.is_file():
        return None
    try:
        state = load_json(state_path)
    except Exception:
        return None
    kf = d / "generated" / "dealer_keyframe.png"
    ks = sha256_file(kf) if kf.is_file() else None
    statuses = {b: block_status_of((state.get("blocks") or {}).get(b) or {}, d / "generated" / "blocks" / f"{b}.mp4", ks) for b in blocks}
    return {"dir": d, "keyframe": kf if kf.is_file() else None, "description": state.get("description", ""),
            "statuses": statuses, "toRun": [b for b, st in statuses.items() if st != "done"]}


class DealerJob:
    def __init__(self, bank: BankInfo, output_root: str | Path, description: str = "", dealer_name: str | None = None,
                 api_key: str = "", logger: LogFn | None = None, poll_seconds: int = POLL_SECONDS,
                 parallel: int = MAX_PARALLEL_BLOCKS):
        self.bank = bank
        self.log = logger or (lambda m: print(m, flush=True))
        self.poll_seconds = poll_seconds
        self.parallel = max(1, min(parallel, MAX_PARALLEL_BLOCKS))
        self._client: RunwayDevClient | None = None
        self._api_key = api_key
        self._lock = threading.RLock()
        self.keyframe_plan: dict[str, Any] | None = None

        description = (description or "").strip()
        self.name = dealer_dir_name(description, dealer_name)
        self.out_dir = ensure_dir(Path(output_root) / self.name)
        self.blocks_dir = ensure_dir(self.out_dir / "generated" / "blocks")
        self.assets_dir = ensure_dir(self.out_dir / "generated" / "assets")
        self.pose_dir = ensure_dir(self.out_dir / "generated" / "pose")
        self.qa_dir = ensure_dir(self.out_dir / "qa")
        self.state_path = self.out_dir / "state.json"
        self.keyframe_path = self.out_dir / "generated" / "dealer_keyframe.png"
        self.keyframe_raw_path = self.out_dir / "generated" / "dealer_keyframe_raw.png"
        self.state: dict[str, Any] = load_json(self.state_path) if self.state_path.is_file() else {}
        self.state.setdefault("schemaVersion", 2)
        self.state.setdefault("tool", f"dealer-factory {__version__}")
        self.state.setdefault("dealerName", self.name)
        self.state.setdefault("bankId", bank.plan.get("bankId"))
        self.state.setdefault("createdAt", _now())
        self.state.setdefault("keyframe", {})
        self.state.setdefault("blocks", {})
        self.state.setdefault("assets", {})
        # Beskrivningen i state är den som referensbilden gjordes av. Den byts bara i step_keyframe.
        saved = self.state.get("description", "")
        if not saved:
            self.state["description"] = description
        elif description and description != saved:
            self.log("OBS: dealern har redan en sparad beskrivning (den som bilden gjordes av). "
                     "Din nya text används bara om du skapar en ny referensbild.")
        self.description = description or saved
        self._save()

    # ------------------------------------------------------------------ hjälp
    @property
    def client(self) -> RunwayDevClient:
        if self._client is None:
            self._client = RunwayDevClient(self._api_key)
        return self._client

    def _save(self) -> None:
        with self._lock:
            self.state["updatedAt"] = _now()
            snapshot = copy.deepcopy(self.state)
        save_json(self.state_path, snapshot)

    def _set(self, st: dict[str, Any], **values: Any) -> None:
        with self._lock:
            st.update(values)
        self._save()

    def _upload(self, path: Path, label: str) -> str:
        self.log(f"Laddar upp {label} ({path.name}, {path.stat().st_size // 1024} kB)…")
        return self.client.upload_file(path)

    def keyframe_sha(self) -> str | None:
        return sha256_file(self.keyframe_path) if self.keyframe_path.is_file() else None

    # ------------------------------------------------------------- steg 1: bild
    def has_keyframe(self) -> bool:
        return self.keyframe_path.is_file()

    def _install_keyframe(self, raw: Path, meta: dict[str, Any]) -> None:
        """Lägger bilden som dealer_keyframe.png i exakt bankens mått (1080x1920)."""
        if raw.resolve() != self.keyframe_raw_path.resolve():
            shutil.copyfile(raw, self.keyframe_raw_path)
        resize_image(self.keyframe_raw_path, self.keyframe_path, self.bank.plan.get("width", 1080), self.bank.plan.get("height", 1920))
        meta.update({"file": str(self.keyframe_path), "rawFile": str(self.keyframe_raw_path),
                     "sha256": sha256_file(self.keyframe_path), "at": _now()})
        with self._lock:
            self.state["keyframe"] = meta
        self._save()

    def use_keyframe(self, image: str | Path) -> Path:
        """Använd en redan godkänd bild (hoppar över bildgenereringen)."""
        src = Path(image)
        if not src.is_file():
            raise FileNotFoundError(src)
        self._install_keyframe(src, {"source": "provided", "providedFrom": str(src)})
        self.log(f"Referensbild inläst: {self.keyframe_path}")
        self._warn_stale_blocks()
        return self.keyframe_path

    def step_keyframe(self, description: str | None = None, identity_image: str | Path | None = None) -> Path:
        """Beställer alltid en ny bild. Anroparen frågar om krediter innan.

        identity_image: valfri bild på personen (foto/porträtt). Då används den som @identity och
        beskrivningen får beskriva kläder/uttryck; utan beskrivning används en standardklädsel."""
        if description and description.strip():
            self.description = description.strip()
        identity_uri = None
        identity_meta: dict[str, Any] = {}
        if identity_image:
            src = Path(identity_image)
            if not src.is_file():
                raise FileNotFoundError(src)
            keep = self.out_dir / "generated" / f"identity_ref{src.suffix.lower() or '.png'}"
            keep.parent.mkdir(parents=True, exist_ok=True)
            if src.resolve() != keep.resolve():
                shutil.copyfile(src, keep)
            identity_meta = {"identityFile": str(keep), "identitySha256": sha256_file(keep), "identityFrom": str(src)}
            if not self.description:
                self.description = IDENTITY_DEFAULT_DESCRIPTION
            identity_uri = self._upload(keep, "identitetsbild")
        if not self.description:
            raise RuntimeError("Ingen beskrivning (och ingen identitetsbild).")
        with self._lock:
            self.state["description"] = self.description
        pose_uri = self._upload(self.bank.pose_frame, "posebild")
        prompt = (IMAGE_PROMPT_IDENTITY_TEMPLATE if identity_uri else IMAGE_PROMPT_TEMPLATE).format(description=self.description)
        self.log("Beställer dealerbild (text_to_image" + (", med identitetsbild" if identity_uri else "") + ")…")
        created = self.client.create_character_image(prompt, pose_uri, identity_uri)
        task_id = created["id"]
        meta = {"source": "generated-from-identity" if identity_uri else "generated", "taskId": task_id, "prompt": prompt,
                "description": self.description, **identity_meta,
                "estimatedCredits": (created.get("estimatedCost") or {}).get("credits"), "submittedAt": _now()}
        with self._lock:
            self.state["keyframe"] = meta
        self._save()
        done = self.client.wait_for_task(task_id, self.poll_seconds, self.log, label="bild")
        self.client.download(self.client.output_url(done), self.keyframe_raw_path)
        meta["credits"] = self.client.cost_credits(done)
        self._install_keyframe(self.keyframe_raw_path, meta)
        self.log(f"Referensbild klar: {self.keyframe_path} ({meta['credits']} krediter)")
        self.log("Granska bilden innan du genererar klipp (kläder, ansikte, händer, bakgrund).")
        self._warn_stale_blocks()
        return self.keyframe_path

    def _warn_stale_blocks(self) -> None:
        stale = [b for b in self.state["blocks"] if self.block_status(b) == "stale"]
        if stale:
            self.log(f"OBS: block gjorda med en tidigare referensbild blir inaktuella och körs om: {', '.join(stale)}")

    # ------------------------------------------------------------ steg 2: block
    def block_file(self, block: str) -> Path:
        return self.blocks_dir / f"{block}.mp4"

    def block_status(self, block: str) -> str:
        """todo | running | downloaded | done | stale | failed"""
        return block_status_of(self.state["blocks"].get(block) or {}, self.block_file(block), self.keyframe_sha())

    def _reset_block(self, block: str, reason: str) -> None:
        with self._lock:
            st = self.state["blocks"].get(block) or {}
            if st:
                prev = {k: v for k, v in st.items() if k != "previous"}
                prev["replacedBecause"] = reason
                st.setdefault("previous", []).append(prev)
                for k in ("taskId", "status", "file", "qa", "credits", "sourceUri", "generatedSha256", "keyframeSha256", "failure", "submittedAt", "estimatedCredits", "padFrames", "keyframes"):
                    st.pop(k, None)
        f = self.block_file(block)
        if f.exists():
            old_dir = ensure_dir(self.blocks_dir / "_old")
            f.replace(old_dir / f"{block}_{_stamp()}.mp4")
        self._retire_assets_of(block, reason)
        self._save()

    def _retire_assets_of(self, block: str, reason: str) -> None:
        spec = self.bank.block(block)
        stale_dir = ensure_dir(self.assets_dir / "_old")
        with self._lock:
            for seg in spec["segments"]:
                a = self.state["assets"].pop(seg["name"], None)
                if a and Path(a["file"]).exists():
                    Path(a["file"]).replace(stale_dir / f"{Path(a['file']).stem}_{_stamp()}.mp4")
        self.log(f"{block}: tidigare klipp flyttade till assets/_old ({reason}).")

    def blocks_to_run(self, blocks: list[str] | None = None, regenerate: bool = False) -> list[str]:
        """Vilka block som faktiskt kommer att beställas eller återupptas."""
        validate_block_names(self.bank, blocks)
        out = []
        for b in self.bank.blocks:
            name = b["block"]
            if blocks and name not in blocks:
                continue
            status = self.block_status(name)
            if regenerate or status in ("todo", "running", "stale", "failed"):
                out.append(name)
        return out

    def step_blocks(self, blocks: list[str] | None = None, regenerate: bool = False, seed: int | None = None) -> dict[str, Any]:
        if not self.has_keyframe():
            raise RuntimeError("Ingen referensbild. Kör steget 'keyframe' först (eller välj en egen bild).")
        validate_block_names(self.bank, blocks)
        selected = [b["block"] for b in self.bank.blocks if not blocks or b["block"] in blocks]
        todo: list[str] = []
        for b in selected:
            status = self.block_status(b)
            if status == "running":
                status = self._refresh_running(b)
            if regenerate and status != "running":
                self._reset_block(b, "omkörning begärd")
                status = "todo"
            elif status in ("stale", "failed"):
                self._reset_block(b, "ny referensbild" if status == "stale" else "tidigare jobb misslyckades")
                status = "todo"
            if status == "done":
                self.log(f"{b}: redan klart, hoppar över.")
            else:
                todo.append(b)
        if not todo:
            return self.state["blocks"]
        keyframe_uri = self._upload(self.keyframe_path, "referensbild")
        ks = self.keyframe_sha()
        # Nyckelbilderna i par (use_keyframe_plan): varje poses bild laddas upp en gång; VILA är referensbilden.
        pose_uris: dict[str, str] = {}
        for pose, image in ((self.keyframe_plan or {}).get("bilder") or {}).items():
            if image == "referensbild":
                pose_uris[pose] = keyframe_uri
            elif image:
                pose_uris[pose] = self._upload(Path(image), f"posebild {pose}")
        self.log(f"Kör {len(todo)} block, {min(self.parallel, len(todo))} i taget: {', '.join(todo)}")
        errors: dict[str, str] = {}
        with ThreadPoolExecutor(max_workers=self.parallel) as pool:
            futures = {pool.submit(self._run_block, b, keyframe_uri, ks, seed, pose_uris): b for b in todo}
            for fut in as_completed(futures):
                b = futures[fut]
                try:
                    fut.result()
                except Exception as exc:  # noqa: BLE001
                    errors[b] = str(exc)
                    self.log(f"{b}: FEL {exc}")
        if errors:
            raise RuntimeError("Block misslyckades: " + "; ".join(f"{k}: {v}" for k, v in errors.items()))
        return self.state["blocks"]

    def _refresh_running(self, block: str) -> str:
        """Frågar Runway om ett sparat jobb. Uppdaterar state och returnerar ny status."""
        st = self.state["blocks"][block]
        try:
            task = self.client.get_task(st["taskId"])
        except RunwayError as exc:
            if exc.status_code == 404:
                self.log(f"{block}: jobbet {st['taskId']} finns inte längre hos Runway, beställs på nytt.")
                self._reset_block(block, "jobb saknas hos Runway (404)")
                return "todo"
            raise
        status = str(task.get("status", "")).upper()
        self._set(st, status=status, failure=task.get("failure"), failureCode=task.get("failureCode"))
        if status in TERMINAL_FAIL:
            return "failed"
        return "running"

    def use_keyframe_plan(self, path: str | Path) -> None:
        """Nyckelbilderna i par per block (snabblagets nyckelbilder.mjs, skriven av workern): {"bilder": {pose: "referensbild"
        | sökväg}, "block": {block: {"padRutor": n, "keyframes": [{"pose", "sekunder"}]}}}. Utan plan: referensbilden vid 0 s."""
        self.keyframe_plan = load_json(Path(path))
        if not isinstance(self.keyframe_plan, dict) or not isinstance(self.keyframe_plan.get("block"), dict):
            raise ValueError(f"{path}: ingen nyckelbildsplan (block saknas)")

    def _run_block(self, block: str, keyframe_uri: str, keyframe_sha: str | None, seed: int | None,
                   pose_uris: dict[str, str] | None = None) -> None:
        spec = self.bank.block(block)
        src = self.bank.root / spec["sourcePath"]
        with self._lock:
            st = self.state["blocks"].setdefault(block, {})
        self._set(st, source=str(src), sourceSha256=spec.get("sourceSha256") or sha256_file(src))
        status = self.block_status(block)
        plan = ((getattr(self, "keyframe_plan", None) or {}).get("block") or {}).get(block)
        try:
            if status == "running":
                self.log(f"{block}: återupptar jobb {st['taskId']}")
            elif status == "todo":
                # Nyckelbilderna i par: källan förlängs med sin sista ruta till hela sekunder när den sista nyckelbilden
                # annars ligger bortom Runways gräns, och svaret skärs tillbaka efter nedladdningen (padFrames).
                pad = int((plan or {}).get("padRutor") or 0)
                upload = src
                if pad > 0:
                    upload = self.blocks_dir / "_kalla" / f"{block}-forlangd.mp4"
                    pad_frames(src, upload, self.bank.fps, pad)
                sent = [k for k in (plan or {}).get("keyframes") or [] if k.get("pose") in (pose_uris or {})]
                keyframes = [{"uri": pose_uris[k["pose"]], "seconds": k["sekunder"]} for k in sent] or None
                source_uri = self._upload(upload, block)
                created = self.client.create_video_edit(source_uri, keyframe_uri, VIDEO_PROMPT_TEMPLATE, seed=seed, keyframes=keyframes)
                logged = [{"pose": k["pose"], "seconds": k["sekunder"]} for k in sent] if keyframes else [{"pose": "referensbild", "seconds": 0}]
                self._set(st, taskId=created["id"], status="PENDING", sourceUri=source_uri,
                          estimatedCredits=(created.get("estimatedCost") or {}).get("credits"), submittedAt=_now(),
                          seed=seed, model="aleph2", prompt=VIDEO_PROMPT_TEMPLATE, keyframeSha256=keyframe_sha, padFrames=pad,
                          keyframes=logged)
                text = ", ".join(f"{k['pose']} {k['seconds']} s" for k in logged)
                self.log(f"{block}: jobb {created['id']} beställt (uppskattat {st['estimatedCredits']} krediter; nyckelbilder {text}"
                         + (f"; källan förlängd {pad} rutor" if pad else "") + ")")
            if status in ("running", "todo"):
                done = self.client.wait_for_task(st["taskId"], self.poll_seconds, self.log, label=block)
                self._set(st, status="SUCCEEDED", credits=self.client.cost_credits(done))
                self.client.download(self.client.output_url(done), self.block_file(block))
                # En förlängd källa ger ett längre svar: tillbaka till källans rutor, så att QA och split gäller blocket.
                # Svaret är betalt: skärs aldrig så att det kastar. Har det färre rutor än källan lämnas det som det är och
                # QA (framesOk false) säger det; annars stream-copy av de första rutorna (ingen andra kodning), och bara när
                # den inte ger exakt rätt rutantal en omkodning.
                if int(st.get("padFrames") or 0) > 0:
                    rutor, svar = probe(src).frames, probe(self.block_file(block)).frames
                    if svar > rutor:
                        kort = self.blocks_dir / "_kalla" / f"{block}-svar-kort.mp4"
                        trim_frames(self.block_file(block), kort, self.bank.fps, rutor)
                        shutil.move(str(kort), str(self.block_file(block)))
                    elif svar < rutor:
                        self.log(f"{block}: svaret har {svar} rutor, källan {rutor}; inte skuret (QA visar det)")
                self._set(st, file=str(self.block_file(block)), downloadedAt=_now())
                self.log(f"{block}: nedladdat ({st['credits']} krediter)")
        except RunwayError as exc:
            # Terminalt fel från Runway: skriv det till state så blocket inte fastnar som "running".
            if " FAILED" in str(exc) or " CANCELLED" in str(exc):
                self._set(st, status="FAILED", failure=str(exc))
            raise
        self._qa_block(block)

    def _qa_block(self, block: str) -> dict[str, Any]:
        spec = self.bank.block(block)
        src_info = probe(self.bank.root / spec["sourcePath"])
        gen_info = probe(self.block_file(block))
        qa = {
            "source": src_info.to_dict(), "generated": gen_info.to_dict(),
            "framesOk": gen_info.frames == src_info.frames,
            "sizeOk": (gen_info.width, gen_info.height) == (src_info.width, src_info.height),
            "fpsOk": abs(gen_info.fps - src_info.fps) < 0.01,
            "silentOk": not gen_info.has_audio,
        }
        qa["ok"] = all(qa[k] for k in ("framesOk", "sizeOk", "fpsOk", "silentOk"))
        with self._lock:
            st = self.state["blocks"].setdefault(block, {})
        self._set(st, qa=qa, generatedSha256=sha256_file(self.block_file(block)))
        if qa["ok"]:
            self.log(f"{block}: QA ok ({gen_info.frames} rutor, {gen_info.width}x{gen_info.height}, {gen_info.fps:g} fps, tyst)")
        else:
            bad = [k for k in ("framesOk", "sizeOk", "fpsOk", "silentOk") if not qa[k]]
            self.log(f"{block}: QA AVVIKER {bad}: källa {src_info.frames} rutor {src_info.width}x{src_info.height}, "
                     f"genererat {gen_info.frames} rutor {gen_info.width}x{gen_info.height} {gen_info.fps:g} fps"
                     + (" MED LJUD" if gen_info.has_audio else ""))
        return qa

    # ------------------------------------------------------------ steg 3: split
    def step_split(self, blocks: list[str] | None = None, force: bool = False, groups: set[str] | None = None) -> dict[str, Any]:
        """groups: valfria segmentgrupper ur plan.json som också ska klippas (t.ex. {"redo"}). Segment utan grupp klipps alltid."""
        validate_block_names(self.bank, blocks)
        fps = self.bank.fps
        groups = set(groups or ())
        with self._lock:
            self.state["groups"] = sorted(set(self.state.get("groups") or []) | groups)
        produced: dict[str, Any] = {}
        for spec in self.bank.blocks:
            block = spec["block"]
            if blocks and block not in blocks:
                continue
            f = self.block_file(block)
            if not f.is_file():
                self.log(f"{block}: inget genererat block, hoppar över split.")
                continue
            with self._lock:
                st = self.state["blocks"].setdefault(block, {})
            qa = st.get("qa") if st.get("generatedSha256") == sha256_file(f) else None
            qa = qa or self._qa_block(block)
            if not qa.get("framesOk") and not force:
                self.log(f"{block}: ruteantalet avviker från källan; splittar inte (använd --force-split för att ändå klippa).")
                self._retire_assets_of(block, "ruteantal avviker")
                continue
            if not qa.get("ok"):
                self.log(f"{block}: varning, QA-avvikelse men klipper ändå.")
            block_sha = st.get("generatedSha256")
            for seg in spec["segments"]:
                if not seg.get("write", True):
                    continue
                if seg.get("group") and seg["group"] not in groups:
                    continue
                name = seg["name"]
                out = self.assets_dir / f"{self.name}_{name}.mp4"
                self.log(f"{block} → {out.name} (rutor {seg['startFrame']}–{seg['endFrameExclusive'] - 1})")
                info = cut_frames(f, out, fps, seg["startFrame"], seg["endFrameExclusive"])
                sheet = contact_sheet(out, self.qa_dir / f"{self.name}_{name}.jpg", info.frames)
                produced[name] = {
                    "file": str(out), "slot": seg.get("slot"), "poses": seg.get("poses"), "block": block,
                    "startFrame": seg["startFrame"], "endFrameExclusive": seg["endFrameExclusive"],
                    "frames": info.frames, "width": info.width, "height": info.height, "fps": info.fps,
                    "group": seg.get("group"),
                    "durationSeconds": round(info.frames / fps, 4), "sha256": sha256_file(out),
                    "sourceBlockSha256": block_sha, "keyframeSha256": st.get("keyframeSha256"),
                    "taskId": st.get("taskId"), "contactSheet": str(sheet),
                }
        with self._lock:
            self.state["assets"].update(produced)
            known = {seg["name"] for spec in self.bank.blocks for seg in spec["segments"]}
            for name in [n for n in self.state["assets"] if n not in known]:
                a = self.state["assets"].pop(name)
                f = Path(a["file"])
                if f.is_file():
                    f.replace(ensure_dir(self.assets_dir / "_old") / f"{f.stem}_{_stamp()}.mp4")
                self.log(f"{name}: gammalt klippnamn, flyttat till assets/_old.")
        self._save()
        self._poses_and_seams()
        self.write_manifest()
        return produced

    def _poses_and_seams(self) -> None:
        plan = self.bank.plan
        vila_spec = plan.get("vilaPose") or {}
        b1 = self.block_file(vila_spec.get("block", "block_01"))
        if b1.is_file():
            try:
                vila = extract_frame(b1, int(vila_spec.get("frame", 0)), self.pose_dir / f"{self.name}_vila.png")
                redo_spec = plan.get("redoPose") or {}
                redo_src = self.block_file(redo_spec.get("block", "block_01"))
                redo = extract_frame(redo_src, int(redo_spec.get("frame", 60)), self.pose_dir / f"{self.name}_redo.png") if redo_src.is_file() else None
                with self._lock:
                    self.state["poses"] = {"vila": str(vila), "redo": str(redo) if redo else None, "note": redo_spec.get("note")}
            except Exception as exc:  # noqa: BLE001
                self.log(f"Posebilder: {exc}")
        # Skarvark: första och sista rutan i varje klipp bredvid varandra (ska alla vara samma VILA).
        seam_dir = ensure_dir(self.qa_dir / "seam_frames")
        for old in seam_dir.glob("*.png"):
            old.unlink()
        idx = 0
        for name in FINAL_ASSET_ORDER + OPTIONAL_ASSET_ORDER:
            asset = self.state["assets"].get(name)
            if not asset or not Path(asset["file"]).is_file():
                continue
            try:
                extract_frame(asset["file"], 0, seam_dir / f"{idx:03d}.png"); idx += 1
                extract_frame(asset["file"], asset["frames"] - 1, seam_dir / f"{idx:03d}.png"); idx += 1
            except Exception as exc:  # noqa: BLE001
                self.log(f"Skarvruta {name}: {exc}")
        if idx:
            rows = idx // 2
            out = self.qa_dir / f"{self.name}_seams_first-last.jpg"
            r = run_ffmpeg(["-y", "-framerate", "1", "-i", str(seam_dir / "%03d.png"),
                            "-vf", f"scale=160:-2,tile=2x{rows}:padding=4:color=white", "-frames:v", "1", "-q:v", "3", str(out)])
            if r.returncode == 0:
                self.log(f"Skarvark: {out} (vänster=första ruta, höger=sista ruta per klipp)")

    # ---------------------------------------------------------------- manifest
    def write_manifest(self) -> Path:
        with self._lock:
            assets = copy.deepcopy(self.state.get("assets", {}))
            blocks = copy.deepcopy(self.state.get("blocks", {}))
        current_ks = self.keyframe_sha()
        stale: list[str] = []
        for n, a in assets.items():
            bsha = (blocks.get(a.get("block")) or {}).get("generatedSha256")
            if a.get("sourceBlockSha256") != bsha or not Path(a["file"]).is_file():
                stale.append(n)
            elif a.get("keyframeSha256") and current_ks and a["keyframeSha256"] != current_ks:
                stale.append(n)
        missing = [n for n in FINAL_ASSET_ORDER if n not in assets or n in stale]
        optional_present = [n for n in OPTIONAL_ASSET_ORDER if n in assets and n not in stale]
        manifest = {
            "schemaVersion": 2,
            "tool": self.state.get("tool"),
            "dealer": {"name": self.name, "description": self.state.get("description")},
            "motionBank": {"id": self.bank.plan.get("bankId"), "plan": self.bank.plan.get("name"), "root": str(self.bank.root)},
            "keyframe": self.state.get("keyframe"),
            "poses": self.state.get("poses"),
            "blocks": blocks,
            "assets": {n: assets[n] for n in FINAL_ASSET_ORDER + OPTIONAL_ASSET_ORDER if n in assets},
            "optionalAssets": optional_present,
            "groups": self.state.get("groups") or [],
            "staleAssets": stale,
            "missingAssets": missing,
            "complete": not missing,
            "credits": {
                "image": (self.state.get("keyframe") or {}).get("credits"),
                "blocks": {b: v.get("credits") for b, v in blocks.items()},
            },
            "checksRequired": [
                "Identitet, kläder och accessoarer stabila i alla klipp (jämför kontaktarken i qa/)",
                "Första/sista ruta i varje klipp = samma VILA (qa/*_seams_first-last.jpg)",
                "Kortet landar på rätt plats; kontaktrutor mäts på nytt i Admin, inte från Paow",
                "Händer: fem fingrar, inga artefakter vid skon",
            ],
            "generatedAt": _now(),
        }
        profile = build_filmed_profile(self.name, self.bank.root, {n: a for n, a in assets.items() if n not in stale}, current_ks)
        if profile:
            fac = profile["factory"]
            ppath = self.out_dir / "generated" / "filmed_profile.json"
            save_json(ppath, profile)
            mpath = self.out_dir / "generated" / "filmed_measurement.json"
            save_json(mpath, build_measurement(profile))
            manifest["filmedProfile"] = {"file": str(ppath), "measurementFile": str(mpath), "id": profile["id"], "derivedFrom": profile["derivedFrom"],
                                         "takes": len(profile["takes"]), "missingTakes": fac["missingTakes"], "warnings": fac["warnings"]}
            self.log(f"Filmad profil (importform, derivedFrom {profile['derivedFrom']}): {ppath} ({len(profile['takes'])}/35 tagningar)"
                     + (f" SAKNAS: {', '.join(fac['missingTakes'])}" if fac["missingTakes"] else "")
                     + (f" VARNINGAR: {fac['warnings']}" if fac["warnings"] else ""))
        path = self.out_dir / "dealer_manifest.json"
        save_json(path, manifest)
        self.log(f"Manifest: {path} ({'komplett' if not missing else 'saknar ' + ', '.join(missing)}"
                 + (f"; valfria: {', '.join(optional_present)}" if optional_present else "") + ")")
        return path


def _now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def _stamp() -> str:
    return dt.datetime.now().strftime("%Y%m%d-%H%M%S")
