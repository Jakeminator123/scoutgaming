"""Miljöer och brancher i Atlas: vem äger vilken branch, och vad varje miljö kopplas till.

Brancherna kommer från den lokala kopian av origin (inga hämtningar) och ägarna
från inbox/people.json och tools/repository-policy.json. Miljöernas koppling
branch ↔ Vercel ↔ Render ↔ Neon ↔ Blob, Blob-räkningarna (storlek, objekt per roll
och dealer, objekt utanför sökvägskontraktet) och teamets alla lager kommer från den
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
             ("neon", "Neon", ("project", "branch", "database", "projectId")),
             ("blob", "Blob", ("store", "storeId", "region", "size", "count", "projects", "files", "folders", "registryPaths", "registryFound", "objects", "bytes", "roles", "dealers", "outside", "observedAt", "source")))
# The path contract's prefix (docs/storage/BLOB-NEON.md#sökvägar-i-blob); the roles arrive in the report in
# the check's display order (tools/check-environments.mjs orderedRoles), so Atlas keeps that order.
MEDIA_PREFIX = "croupier/media/"
LIMITS = ("Brancher läses ur den lokala kopian av origin utan hämtning; ägare följer inbox/people.json och branchpolicyn. "
          "Miljöernas identiteter, teamets lager och Blob-räkningar är den senast sparade rapporten från tools/check-environments.mjs, inte en läsning vid genereringen. "
          "Inget här bevisar deploy, driftstatus eller att en branch är mergad.")
SAFE = re.compile(r"^[\w./@+-]{1,200}$")
# Role and dealer names are folder names from the store's listing: shown only when plain and short, like the
# report's other names ("(rot)" is the check's own name for a file lying directly under the prefix).
FOLDER = re.compile(r"^(?:\(rot\)|[\w.@+-]{1,80}(?:/[\w.@+-]{1,80})?)$")
ENVIRONMENT_ID = re.compile(r"^[A-Za-z0-9][\w-]{0,63}$")


def _count(value) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None


def _bytes(value) -> str | None:
    """Bytes as the check prints them: decimal units, one decimal, Swedish comma; a value that rounds up to
    1000 of a unit is shown in the next unit (tools/check-environments.mjs formatBytes)."""
    if _count(value) is None:
        return None
    if value < 1000:
        return f"{value} byte"
    units = ((10**3, "kB"), (10**6, "MB"), (10**9, "GB"))
    index = max(i for i, (unit, _) in enumerate(units) if value >= unit)
    if index < len(units) - 1 and float(f"{value / units[index][0]:.1f}") >= 1000:
        index += 1
    unit, label = units[index]
    return f"{value / unit:.1f} {label}".replace(".", ",")


def _bucket(value) -> tuple[int, int] | None:
    objects, size = (_count(value.get("objects")), _count(value.get("bytes"))) if isinstance(value, dict) else (None, None)
    return (objects, size) if objects is not None and size is not None else None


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


def _store_rows(data) -> list[dict]:
    """The team's stores as the check listed them: identity, type, region, size, object count, connected projects and
    the manifest environment that owns the store (None for an unknown store). Nothing else of the row is kept."""
    stores = data.get("stores") if isinstance(data, dict) else None
    rows = []
    for item in stores if isinstance(stores, list) else []:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not SAFE.match(item["id"]):
            continue
        projects = item.get("projects") if isinstance(item.get("projects"), list) else []
        names = [project.get("name") or project.get("projectId") for project in projects if isinstance(project, dict)]
        text = lambda field, default=None: item.get(field) if isinstance(item.get(field), str) and SAFE.match(item[field]) else default  # noqa: E731
        rows.append({"id": item["id"], "name": text("name", item["id"]), "type": text("type", "okänd"), "region": text("region"), "product": text("product"),
                     "size": _count(item.get("size")), "count": _count(item.get("count")), "projects": [name for name in names if isinstance(name, str) and SAFE.match(name)],
                     "environment": item["environment"] if isinstance(item.get("environment"), str) and ENVIRONMENT_ID.match(item["environment"]) else None})
    return rows


def _blob_place(entry: dict) -> str:
    """The Blob node's one-line summary: size, object count, legacy file/folder counts and the register paths."""
    count = _count(entry.get("count"))
    objects = count if count is not None else _count(entry.get("objects"))
    paths, found = _count(entry.get("registryPaths")), _count(entry.get("registryFound"))
    parts = [_bytes(entry.get("size")), f"{objects} objekt" if objects is not None else None,
             f"{entry['files']} filer" if _count(entry.get("files")) is not None else None, f"{entry['folders']} mappar" if _count(entry.get("folders")) is not None else None,
             f"{found} av {paths} registersökvägar" if paths is not None and found is not None else None]
    return " · ".join(part for part in parts if part) or "filer okänt"


def _blob_details(entry: dict) -> list[list[str]]:
    """Detail rows for a Blob node: identity, size and project from the store list, the register paths, and when the
    listing ran, the counts per role, per dealer and outside the path contract (counts and example paths only)."""
    rows = [[field, _text(entry[field])] for field in ("store", "storeId", "region") if entry.get(field) is not None]
    if _bytes(entry.get("size")):
        rows.append(["Storlek", _bytes(entry["size"])])
    if _count(entry.get("count")) is not None:
        rows.append(["Objekt enligt lagerlistan", str(entry["count"])])
    projects = [project for project in entry.get("projects", []) if isinstance(project, str)] if isinstance(entry.get("projects"), list) else []
    if projects:
        rows.append(["Kopplat projekt", ", ".join(projects)])
    for field, label in (("files", "Filer"), ("folders", "Mappar"), ("observedAt", "Räknat"), ("source", "Källa")):
        if entry.get(field) is not None:
            rows.append([label, _text(entry[field])])
    paths, found = _count(entry.get("registryPaths")), _count(entry.get("registryFound"))
    if paths is not None and found is not None:
        rows.append(["Registersökvägar", f"{found} av {paths}"])
    listed = _bucket(entry)
    if listed:
        rows.append(["Objekt listade", f"{listed[0]} objekt · {_bytes(listed[1])}"])
    roles = entry.get("roles") if isinstance(entry.get("roles"), dict) else {}
    dealers = {name: bucket for name, bucket in (entry.get("dealers") or {}).items() if isinstance(name, str) and FOLDER.fullmatch(name) and _bucket(bucket)} if isinstance(entry.get("dealers"), dict) else {}
    for role in (role for role in roles if isinstance(role, str) and FOLDER.fullmatch(role) and _bucket(roles[role])):
        objects, size = _bucket(roles[role])
        rows.append([f"Roll {role}", f"{objects} objekt · {_bytes(size)}" + (f" · {len(dealers)} dealers" if role == "dealers" else "")])
    for name, bucket in sorted(dealers.items(), key=lambda item: (-_bucket(item[1])[1], item[0])):
        objects, size = _bucket(bucket)
        rows.append([f"Dealer {name}", f"{objects} objekt · {_bytes(size)}"])
    outside = entry.get("outside") if isinstance(entry.get("outside"), dict) else None
    if outside and _bucket(outside):
        objects, size = _bucket(outside)
        examples = [path for path in outside.get("examples", []) if isinstance(path, str) and SAFE.match(path)] if isinstance(outside.get("examples"), list) else []
        rows.append([f"Utanför {MEDIA_PREFIX}", f"{objects} objekt · {_bytes(size)}" + (f" · t.ex. {', '.join(examples[:3])}" if examples else "")])
    return rows or [["Uppgift", "okänt"]]


def _store_details(store: dict) -> list[list[str]]:
    rows = [["Lager", store["name"]], ["Lager-id", store["id"]], ["Typ", store["type"]]]
    if store.get("product"):
        rows.append(["Produkt", store["product"]])
    if store.get("region"):
        rows.append(["Region", store["region"]])
    if _bytes(store.get("size")):
        rows.append(["Storlek", _bytes(store["size"])])
    if store.get("count") is not None:
        rows.append(["Objekt enligt lagerlistan", str(store["count"])])
    rows.append(["Kopplat projekt", ", ".join(store["projects"]) if store["projects"] else "inget"])
    rows.append(["Miljö enligt manifestet", store["environment"] or "ingen (okänt lager)"])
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
    stores = _store_rows(check_data) if environments is not None else []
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
               "environments": environments or [], "stores": stores, "limits": LIMITS}
    summary["graph"] = _graph(summary) if branches or environments or stores else None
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
            count = _blob_place(first) if key == "blob" and first else ""
            node_id = "env:" + environment["id"] + ":" + key
            place = _text(primary) if entries else "okänt · ingen uppgift i rapporten"
            if key == "blob" and first:
                details = _blob_details(first)
            else:
                details = [[field, _text(entry.get(field))] for entry in entries for field in fields if entry.get(field) is not None] or [["Uppgift", "okänt"]]
            # The team's integration rows (Neon) that stand for this environment are listed beside its Neon node, never judged.
            if key == "neon":
                details.extend(["Vercel-integration", store["name"] + (" (" + store["product"] + ")" if store.get("product") else "")]
                               for store in summary.get("stores", []) if store["type"] == "integration" and store["environment"] == environment["id"])
            nodes.append({"id": node_id, "label": label + (" · " + str(len(entries)) + " tjänster" if len(entries) > 1 else ""), "place": place + (" · " + count if count else ""),
                          "col": col, "row": row, "details": details, "files": []})
            edges.append({"id": previous + "->" + node_id, "source": previous, "target": node_id, "kind": "Miljö", "label": "deployar" if key == "vercel" else "använder",
                          "type": "data", "level": "environments", "status": "anchored", "conditional": not entries, "evidence": [],
                          "explanation": environment["label"] + ": " + label + " enligt den sparade rapporten från tools/check-environments.mjs."})
            previous = node_id
    # Stores of the team not shown on an environment's row: one node each in the Blob column (integration rows in
    # the Neon column). A store without an environment in the manifest is an unknown store; a store whose
    # environment the report did not include (a run with --environment) is said so, not called unknown.
    known = {environment["id"] for environment in environments}
    loose = [store for store in summary.get("stores", []) if store["environment"] not in known]
    for index, store in enumerate(loose):
        kind = "Integration" if store["type"] == "integration" else "Blob-lager"
        label = kind + (" utan miljö i manifestet" if store["environment"] is None else " för miljön " + store["environment"] + " (inte i rapporten)")
        place = " · ".join(part for part in (store["name"], _bytes(store.get("size")), f"{store['count']} objekt" if store.get("count") is not None else None,
                                             "kopplat till " + ", ".join(store["projects"]) if store["projects"] else "inget kopplat projekt") if part)
        nodes.append({"id": "store:" + store["id"], "label": label, "place": place, "col": 3 if kind == "Integration" else 4, "row": len(environments) + index,
                      "details": _store_details(store), "files": []})
    unknown = [store for store in loose if store["environment"] is None]
    base_row = len(environments) + len(loose)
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
    stores = summary.get("stores", [])
    store_note = (" " + str(len(stores)) + " lager i Vercel-teamet enligt rapporten" + (", varav " + str(len(unknown)) + " utan miljö i manifestet" if unknown else "") + ".") if stores else ""
    return {"id": "environments", "category": "environments", "kind": "environments", "title": "Miljöer: branch → Vercel → Render → Neon → Blob",
            "note": state_note + " " + str(len(summary["branches"])) + " brancher i den lokala kopian av origin." + store_note + " " + LIMITS, "nodes": nodes, "edges": edges}
