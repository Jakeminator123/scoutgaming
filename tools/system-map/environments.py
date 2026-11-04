"""Miljöer och brancher i Atlas: vem äger vilken branch, och vad varje miljö kopplas till.

Brancherna kommer från den lokala kopian av origin (inga hämtningar) och ägarna
från inbox/people.json och tools/repository-policy.json. Miljöernas koppling
branch ↔ Vercel ↔ Render ↔ Neon ↔ Blob och Blob-räkningarna kommer från den
senast sparade kretsloppsrapporten när tools/check-environments.mjs har kört;
utan den visas miljöerna som okända. Allt är läsning; inget skrivs eller hämtas.
"""
from __future__ import annotations

import json
from pathlib import Path
import re
import subprocess

PEOPLE = "inbox/people.json"
POLICY = "tools/repository-policy.json"
ENVIRONMENTS_CHECK = "environments"
PROVIDERS = (("vercel", "Vercel", ("project", "domain", "projectId")), ("render", "Render", ("service", "host", "serviceId")),
             ("neon", "Neon", ("project", "branch", "database", "projectId")), ("blob", "Blob", ("store", "storeId", "files", "folders", "registryPaths", "registryFound", "observedAt", "source")))
LIMITS = ("Brancher läses ur den lokala kopian av origin utan hämtning; ägare följer inbox/people.json och branchpolicyn. "
          "Miljöernas identiteter och Blob-räkningar är den senast sparade rapporten från tools/check-environments.mjs, inte en läsning vid genereringen. "
          "Inget här bevisar deploy, driftstatus eller att en branch är mergad.")
SAFE = re.compile(r"^[\w./@+-]{1,200}$")
ENVIRONMENT_ID = re.compile(r"^[A-Za-z0-9][\w-]{0,63}$")


def _fallback_read_json(path: Path, limit: int = 1024 * 1024):
    try:
        if not path.is_file() or path.is_symlink() or path.stat().st_size > limit:
            return None, "missing"
        return json.loads(path.read_text(encoding="utf-8")), "read"
    except (OSError, ValueError, UnicodeDecodeError):
        return None, "invalid"


def read_people(root: Path, read_json=_fallback_read_json) -> list[dict]:
    data, _ = read_json(root / PEOPLE)
    people = []
    if isinstance(data, dict):
        for key, person in data.items():
            if isinstance(person, dict) and isinstance(person.get("name"), str):
                people.append({"key": key, "name": person["name"], "branch": person.get("branch") if isinstance(person.get("branch"), str) else None})
    return people


def read_branches(root: Path) -> list[dict]:
    """Remote-tracking branches of origin as last fetched; no network."""
    try:
        result = subprocess.run(["git", "-C", str(root), "for-each-ref", "--format=%(refname)%09%(committerdate:iso-strict)", "refs/remotes/origin/"],
                                capture_output=True, text=True, timeout=30, encoding="utf-8")
    except (OSError, subprocess.SubprocessError):
        return []
    if result.returncode != 0:
        return []
    branches = []
    for line in result.stdout.splitlines():
        name, _, date = line.partition("\t")
        # The full ref keeps origin/HEAD apart from a branch that happens to be called origin.
        name = name.removeprefix("refs/remotes/origin/")
        if name in ("HEAD", "") or not SAFE.match(name):
            continue
        branches.append({"name": name, "updatedAt": date.strip() or None})
    return branches


def owner_of(name: str, people: list[dict], policy: dict | None) -> tuple[str, str]:
    """(owner key or marker, how it was decided). Environment branches and unknown names are not people."""
    environment_branches = policy.get("environmentBranches", []) if isinstance(policy, dict) else []
    if name in environment_branches:
        return "miljöbranch", "repository-policy environmentBranches"
    for person in people:
        if person["branch"] == name:
            return person["key"], "people.json branch"
    tokens = [token for token in re.split(r"[/_-]", name.lower()) if token]
    for person in people:
        if person["key"].lower() in tokens or (person["branch"] and person["branch"].lower() in tokens):
            return person["key"], "namn i branchen"
    return "okänd ägare", "ingen person eller policy matchar"


def _text(value, limit=120):
    if value is None or value == "":
        return "okänt"
    text = str(value) if not isinstance(value, (dict, list)) else json.dumps(value, ensure_ascii=False)
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _environment_rows(data) -> list[dict] | None:
    environments = data.get("environments") if isinstance(data, dict) else None
    if not isinstance(environments, list):
        return None
    rows = []
    for item in environments:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not ENVIRONMENT_ID.match(item["id"]):
            continue
        row = {"id": item["id"], "label": item.get("label") if isinstance(item.get("label"), str) else item["id"],
               "branch": item.get("branch") if isinstance(item.get("branch"), str) else None, "providers": {}}
        for key, _label, fields in PROVIDERS:
            value = item.get(key)
            entries = value if isinstance(value, list) else [value] if isinstance(value, dict) else []
            row["providers"][key] = [{field: entry.get(field) for field in fields if entry.get(field) is not None} for entry in entries if isinstance(entry, dict)]
        rows.append(row)
    return rows


# Why the environment links are or are not known, from the circulation's result for check-environments.
STATE_NOTES = {
    "read": "Miljöuppgifter från den sparade rapporten.",
    "not-run": "Miljöer: ingen körning av tools/check-environments.mjs har sparats; kör node tools/check-all.mjs.",
    "missing": "Miljöer: tools/check-environments.mjs saknas i den här arbetskopian.",
    "skipped-local": "Miljöer: kontrollen körs bara lokalt (nycklar läggs aldrig i CI); rapporten kommer från en körning i CI. Kör node tools/check-all.mjs lokalt.",
    "unreadable": "Miljöer: tools/check-environments.mjs svarade, men rapporten saknade sitt kontrakt (schemaVersion 1, warnings, environments); utfallet är okänt.",
    "failed": "Miljöer: tools/check-environments.mjs kunde inte köras; utfallet är okänt.",
}


def environment_state(environments, check) -> str:
    if environments is not None:
        return "read"
    if check is None or check["status"] == "not-run":
        return "not-run"
    if check.get("unreadable"):
        return "unreadable"
    if check["status"] == "skipped":
        return "skipped-local" if check.get("skipped") == "local" else "missing"
    if check["status"] == "failed":
        return "failed"
    # It ran and answered without environments: the report was not in its contract.
    return "unreadable"


def build_environments(root: Path, kretslopp: dict, read_json=_fallback_read_json) -> dict:
    """read_json is the circulation module's guarded reader (kretslopp.read_json), so both modules read JSON the same way."""
    people = read_people(root, read_json)
    policy, _ = read_json(root / POLICY)
    branches = read_branches(root)
    for branch in branches:
        branch["owner"], branch["basis"] = owner_of(branch["name"], people, policy)
    check_data = (kretslopp.get("checkData") or {}).get(ENVIRONMENTS_CHECK)
    check = next((item for item in kretslopp.get("checks", []) if item["id"] == ENVIRONMENTS_CHECK), None)
    environments = _environment_rows(check_data)
    reported_branches = check_data.get("branches") if isinstance(check_data, dict) and isinstance(check_data.get("branches"), list) else []
    reported = {item["name"]: item for item in reported_branches if isinstance(item, dict) and isinstance(item.get("name"), str)}
    for branch in branches:
        extra = reported.get(branch["name"])
        if extra and isinstance(extra.get("environment"), str):
            branch["environment"] = extra["environment"]
    state = environment_state(environments, check)
    owners = {}
    for branch in branches:
        owners.setdefault(branch["owner"], []).append(branch)
    summary = {"people": PEOPLE, "policy": POLICY, "state": state, "stateNote": STATE_NOTES[state], "run": kretslopp.get("run"), "branches": branches,
               "owners": [{"owner": owner, "name": next((p["name"] for p in people if p["key"] == owner), owner), "count": len(items)} for owner, items in sorted(owners.items())],
               "environments": environments or [], "limits": LIMITS}
    summary["graph"] = _graph(summary) if branches or environments else None
    return summary


def _graph(summary: dict) -> dict:
    nodes, edges = [], []
    environments = summary["environments"]
    for row, environment in enumerate(environments):
        branch_id = "env:" + environment["id"] + ":branch"
        nodes.append({"id": branch_id, "label": environment["label"], "place": "branch " + _text(environment["branch"]), "col": 0, "row": row,
                      "details": [["Miljö", environment["id"]], ["Branch", _text(environment["branch"])]], "files": []})
        previous = branch_id
        for col, (key, label, fields) in enumerate(PROVIDERS, start=1):
            entries = environment["providers"].get(key, [])
            first = entries[0] if entries else {}
            primary = next((first.get(field) for field in fields if first.get(field) is not None), None)
            count = ""
            if key == "blob" and first:
                files, folders = first.get("files"), first.get("folders")
                paths, found = first.get("registryPaths"), first.get("registryFound")
                parts = [f"{files} filer" if isinstance(files, int) else None, f"{folders} mappar" if isinstance(folders, int) else None,
                         f"{found} av {paths} registersökvägar" if isinstance(paths, int) and isinstance(found, int) else None]
                count = " · ".join(part for part in parts if part) or "filer okänt"
            node_id = "env:" + environment["id"] + ":" + key
            place = _text(primary) if entries else "okänt · ingen uppgift i rapporten"
            details = [[field, _text(entry.get(field))] for entry in entries for field in fields if entry.get(field) is not None] or [["Uppgift", "okänt"]]
            nodes.append({"id": node_id, "label": label + (" · " + str(len(entries)) + " tjänster" if len(entries) > 1 else ""), "place": place + (" · " + count if count else ""),
                          "col": col, "row": row, "details": details, "files": []})
            edges.append({"id": previous + "->" + node_id, "source": previous, "target": node_id, "kind": "Miljö", "label": "deployar" if key == "vercel" else "använder",
                          "type": "data", "level": "environments", "status": "anchored", "conditional": not entries, "evidence": [],
                          "explanation": environment["label"] + ": " + label + " enligt den sparade rapporten från tools/check-environments.mjs."})
            previous = node_id
    base_row = len(environments)
    for index, owner in enumerate(summary["owners"]):
        items = [branch for branch in summary["branches"] if branch["owner"] == owner["owner"]]
        nodes.append({"id": "owner:" + owner["owner"], "label": owner["name"] + " · " + str(owner["count"]) + " brancher", "place": "ägare enligt " + PEOPLE,
                      "col": index % 5, "row": base_row + index // 5,
                      "details": [["Ägare", owner["name"]], ["Antal brancher", str(owner["count"])]],
                      "list": [branch["name"] + (" · " + branch["updatedAt"][:10] if branch.get("updatedAt") else "") + " · " + branch["basis"] for branch in items], "files": []})
        for environment in environments:
            if environment["branch"] and any(branch["name"] == environment["branch"] for branch in items):
                edges.append({"id": "owner:" + owner["owner"] + "->env:" + environment["id"], "source": "owner:" + owner["owner"], "target": "env:" + environment["id"] + ":branch",
                              "kind": "Branch", "label": environment["branch"], "type": "data", "level": "environments", "status": "anchored", "conditional": False, "evidence": [],
                              "explanation": "Miljöns branch tillhör den här ägaren enligt " + PEOPLE + "."})
    state_note = summary["stateNote"]
    return {"id": "environments", "category": "environments", "kind": "environments", "title": "Miljöer: branch → Vercel → Render → Neon → Blob",
            "note": state_note + " " + str(len(summary["branches"])) + " brancher i den lokala kopian av origin. " + LIMITS, "nodes": nodes, "edges": edges}
