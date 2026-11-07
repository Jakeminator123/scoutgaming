from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import os

from .config import BANK_ENV, DEFAULT_BANK_DIRNAME, PLAN_FILENAME
from .utils import load_json, project_root, sha256_file


@dataclass
class BankInfo:
    root: Path
    plan: dict[str, Any]
    pose_frame: Path
    manifest: dict[str, Any] | None

    @property
    def fps(self) -> int:
        return int(self.plan.get("fps", 24))

    @property
    def blocks(self) -> list[dict[str, Any]]:
        return self.plan["blocks"]

    def block(self, name: str) -> dict[str, Any]:
        for b in self.blocks:
            if b["block"] == name:
                return b
        raise KeyError(f"Okänt block: {name}")

    def total_seconds(self, blocks: list[str] | None = None) -> float:
        sel = [b for b in self.blocks if not blocks or b["block"] in blocks]
        return sum(b["frames"] for b in sel) / self.fps


def default_bank_dir() -> Path:
    chosen = os.environ.get(BANK_ENV, "").strip()
    return Path(chosen) if chosen else project_root() / DEFAULT_BANK_DIRNAME


def load_bank(root: str | Path | None = None, verify_sha: bool = True) -> BankInfo:
    path = Path(root) if root else default_bank_dir()
    if not path.is_dir():
        raise FileNotFoundError(f"Bankmappen finns inte: {path}")
    plan_path = path / PLAN_FILENAME
    if not plan_path.is_file():
        raise FileNotFoundError(f"Saknar {PLAN_FILENAME} i {path}")
    plan = load_json(plan_path)
    problems: list[str] = []
    for block in plan["blocks"]:
        src = path / block["sourcePath"]
        if not src.is_file():
            problems.append(f"saknas: {src}")
            continue
        if verify_sha and block.get("sourceSha256"):
            actual = sha256_file(src)
            if actual != block["sourceSha256"]:
                problems.append(f"SHA-256 avviker: {src.name} ({actual[:12]}… ≠ {block['sourceSha256'][:12]}…)")
        seg_end = max(s["endFrameExclusive"] for s in block["segments"])
        if seg_end != block["frames"]:
            problems.append(f"{block['block']}: segmenten slutar på {seg_end} men blocket har {block['frames']} rutor")
    pose = path / plan.get("poseFrame", "pose_references/VILA.png")
    if not pose.is_file():
        problems.append(f"saknar posebild: {pose}")
    if problems:
        raise RuntimeError("Banken är inte komplett:\n  - " + "\n  - ".join(problems))
    manifest_path = path / "manifest.json"
    manifest = load_json(manifest_path) if manifest_path.is_file() else None
    return BankInfo(root=path, plan=plan, pose_frame=pose, manifest=manifest)
