#!/usr/bin/env python3
"""Build a local system atlas from START-HERE, tracked JS/TS and reviewed relations.

Run: python tools/system-map.py [--output .cache/system-map/index.html]
Requires Python 3.10+ and Git. Input keeps the four existing table columns;
only relative Markdown links without query/fragment are file-verified.
Exit 0: rendered (warnings allowed), 1: rendered with broken references or strict
anchor failures, 2: invalid input/no output. Use --strict-anchors for map review.
Semantic relations are re-anchored; static references do not prove runtime use or test coverage.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
from html import escape
import importlib.util
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
from urllib.parse import quote, unquote, urlsplit
import webbrowser

HEADERS = ("Produktväg / ansvar", "Kod att börja i", "Data och drift", "Verifiering av gränsen")
SOURCE = "START-HERE.md"
OVERVIEW = "tools/system-map/overview.json"
GITHUB_BLOB = "https://github.com/Jakeminator123/scoutgaming/blob/"
TOKENS = re.compile(r"\[([^\[\]\n]+)\]\(([^()\s]+)\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*")


def git(root: Path, *args: str, codes: tuple[int, ...] = (0,)) -> subprocess.CompletedProcess:
    result = subprocess.run(["git", "-C", str(root), *args], capture_output=True, timeout=30)
    if result.returncode not in codes:
        raise ValueError(f"Git-kommandot {args[0]} misslyckades (kod {result.returncode}).")
    return result


def read_rows(root: Path) -> list[tuple[int, list[str]]]:
    table, in_section, fenced = [], False, False
    with (root / SOURCE).open(encoding="utf-8-sig") as source:
        for number, raw in enumerate(source, 1):
            line = raw.strip()
            if not in_section:
                in_section = bool(re.match(r"^## Systemkarta(?:\s|:|$)", line))
                continue
            if line.startswith("```"):
                fenced = not fenced
            if fenced:
                continue
            if re.match(r"^#{1,2} ", line):
                break
            if line.startswith("|"):
                if not line.endswith("|"):
                    raise ValueError(f"{SOURCE}:{number}: tabellraden måste sluta med |.")
                cells = [cell.strip().replace(r"\|", "|") for cell in re.split(r"(?<!\\)\|", line[1:-1])]
                if len(cells) != 4 or not all(cells):
                    raise ValueError(f"{SOURCE}:{number}: förväntade fyra ifyllda kolumner; använd \\| i celltext.")
                table.append((number, cells))
    if not in_section or len(table) < 3 or tuple(table[0][1]) != HEADERS:
        raise ValueError(f"{SOURCE}: saknar Systemkarta med de fyra befintliga kolumnrubrikerna och minst en datarad.")
    if not all(re.fullmatch(r":?-{3,}:?", cell) for cell in table[1][1]):
        raise ValueError(f"{SOURCE}:{table[1][0]}: ogiltig avskiljarad under kolumnrubrikerna.")
    return table[2:]


def local_reference(root: Path, target: str) -> tuple[str, Path]:
    url = urlsplit(target)
    path = unquote(url.path)
    parts = PurePosixPath(path).parts
    if (url.scheme or url.netloc or url.query or url.fragment or not parts or path.startswith("/")
            or "\\" in path or ":" in path or any(part in ("..", ".git", ".claude", ".codex", "arkiv", "random-stuff-jakob") or part.startswith(".env") for part in parts)
            or any(ord(char) < 32 for char in path)):
        raise ValueError("kräver en relativ reposökväg utan protokoll, query, ankare eller privata konfigurationsfiler")
    relative = PurePosixPath(path).as_posix().rstrip("/")
    try:
        resolved = (root / relative).resolve()
    except (OSError, RuntimeError) as error:
        raise ValueError("sökvägen kunde inte lösas") from error
    if not resolved.is_relative_to(root.resolve()):
        raise ValueError("sökvägen lämnar repot")
    # Private archive names (arkiv, random-stuff-jakob) are already refused per path part above.
    if resolved != root.resolve() / relative:
        raise ValueError("länkade sökvägar stöds inte")
    return relative, resolved


def resolve_references(root: Path, revision: str, targets, required: tuple[str, ...] = ()) -> dict[str, tuple[str, str | None, str | None]]:
    """Check relative repo paths against Git at `revision` and the working copy: target -> (status, local href, relative path).

    A file or a directory with tracked content is accepted; `required` paths must be tracked files in the revision."""
    references, paths = {}, {}
    for target in sorted(set(targets)):
        try:
            paths[target] = local_reference(root, target)
        except ValueError as error:
            references[target] = (f"Osäker/otydlig referens: {error}", None, None)
    # Literal pathspecs: input must not become Git options or wildcard queries.
    requested = [*required, *(relative for relative, _ in paths.values())]
    tracked = git(root, "--literal-pathspecs", "ls-tree", "-r", "-z", "--name-only", revision, "--", *requested).stdout.decode("utf-8").split("\0") if requested else []
    for name in required:
        if name not in tracked:
            raise ValueError(f"{name} är inte spårad i källrevisionen.")
    for target, (relative, resolved) in paths.items():
        is_file, is_dir = relative in tracked, any(name.startswith(relative + "/") for name in tracked)
        if not (is_file or is_dir):
            references[target] = ("Saknas i Git-revisionen", None, relative)
        elif not (resolved.is_file() if is_file else resolved.is_dir()):
            references[target] = ("Git-spårad men saknas lokalt", None, relative)
        else:
            references[target] = ("Git-spårad fil finns lokalt" if is_file else "Mapp med Git-spårat innehåll finns lokalt", resolved.as_uri(), relative)
    return references


def collect_references(root: Path, rows: list, revision: str) -> dict[str, tuple[str, str | None]]:
    targets = {match[2] for _, cells in rows for cell in cells for match in TOKENS.finditer(cell) if match[2]}
    return {target: (status, href) for target, (status, href, _) in resolve_references(root, revision, targets, (SOURCE,)).items()}


def read_overview(root: Path, revision: str) -> tuple[dict | None, list[str]]:
    """Read the optional start view: one card per surface with links to README files and guides."""
    file = root / OVERVIEW
    if not file.is_file():
        return None, []
    try:
        manifest = json.loads(file.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as error:
        raise ValueError(f"{OVERVIEW}: ogiltig JSON ({error}).") from error
    areas = manifest.get("areas") if isinstance(manifest, dict) else None
    if (manifest.get("schemaVersion") if isinstance(manifest, dict) else None) != 1 or not isinstance(areas, list) or not areas:
        raise ValueError(f"{OVERVIEW}: kräver schemaVersion 1 och en icke-tom lista areas.")
    ids, paths = set(), set()
    for area in areas:
        if (not isinstance(area, dict) or not all(isinstance(area.get(key), str) and area[key].strip() for key in ("id", "label", "summary"))
                or area["id"] in ids or not isinstance(area.get("links"), list) or not area["links"]):
            raise ValueError(f"{OVERVIEW}: varje yta kräver unikt id, label, summary och minst en länk.")
        ids.add(area["id"])
        for link in area["links"]:
            if not isinstance(link, dict) or not all(isinstance(link.get(key), str) and link[key].strip() for key in ("label", "path")):
                raise ValueError(f"{OVERVIEW}: ytan {area['id']} har en länk utan label och path.")
            paths.add(link["path"])
    # The same check as the responsibility table: files and directories with tracked content, one error per path.
    references = resolve_references(root, revision, paths, (OVERVIEW,))
    errors = [f"{OVERVIEW}: {path} — {status}" for path, (status, href, _) in sorted(references.items()) if href is None]
    # Links go to the revision that was checked, as the code anchors do; a changed working copy gets no GitHub link.
    dirty = git(root, "diff", "--no-ext-diff", "--no-textconv", "--quiet", "HEAD", "--", OVERVIEW, codes=(0, 1)).returncode == 1
    result = []
    for area in areas:
        links = []
        for link in area["links"]:
            status, href, relative = references[link["path"]]
            links.append({"label": link["label"], "path": link["path"], "status": "ok" if href else "missing", "reason": None if href else status,
                          "local": href, "url": GITHUB_BLOB + revision + "/" + quote(relative, safe="/") if href else None})
        result.append({"id": area["id"], "label": area["label"], "summary": area["summary"], "links": links})
    title, intro = manifest.get("title"), manifest.get("intro")
    return {"title": title if isinstance(title, str) and title.strip() else "Börja här",
            "intro": intro if isinstance(intro, str) else "", "source": OVERVIEW, "revision": revision, "dirty": dirty, "areas": result}, errors


def inline(text: str, references: dict) -> str:
    output, start = [], 0
    for token in TOKENS.finditer(text):
        output.append(escape(text[start:token.start()]))
        label, target, code, strong = token.groups()
        if target:
            status, href = references[target]
            title = escape(f"{target} — {status}", quote=True)
            if href:
                output.append(f'<a class="ref" href="{escape(href, quote=True)}" title="{title}" target="_blank" rel="noopener">{escape(label)} <span aria-label="filreferens verifierad">✓</span></a>')
            else:
                output.append(f'<span class="broken" title="{title}">{escape(label)} <strong>⚠ {escape(status)}</strong></span>')
        elif code:
            output.append(f"<code>{escape(code)}</code>")
        else:
            output.append(f"<strong>{escape(strong)}</strong>")
        start = token.end()
    output.append(escape(text[start:]))
    return "".join(output)


def review_summary(data: dict, *, table_errors=(), table_warnings=(), strict_anchors=False, overview_errors=()) -> dict:
    """Describe existing evidence only; never select tests or change generator exit codes."""
    allowed = {f["id"] for f in data.get("catalogue", {}).get("files", [])}
    revision = data.get("revision")
    if not isinstance(revision, str) or not re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", revision):
        revision = None
    dirty = data.get("dirtyFiles")
    changed = data.get("stats", {}).get("workingChanges")
    known = isinstance(dirty, list) and type(changed) is int and changed >= len(dirty) >= 0
    tree_state = ("dirty" if changed or data.get("sourceDirty") else "clean") if known else "unknown"

    def timestamp(value):
        try:
            return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        except (ValueError, TypeError):
            return None

    generated = timestamp(data.get("generatedAt"))
    observation = data.get("mediaObservation")
    observed = timestamp(observation.get("observedAt")) if observation else None
    age = int((generated - observed).total_seconds()) if generated and observed and generated >= observed else None
    findings = {}

    def add(category, kind, title, detail, path=None, line=None, *, key=None, check="none"):
        # Reuse the filtered inventory. No private paths, raw source or unresolved expressions.
        path = path if path in allowed else None
        line = line if path and type(line) is int and line > 0 else None
        identity = json.dumps([kind, path, line, key], ensure_ascii=False, separators=(",", ":"))
        identifier = kind + ":" + sha256(identity.encode("utf-8")).hexdigest()[:20]
        evidence = [{"path": path, "line": line, "revision": revision if tree_state == "clean" else None,
                     "basis": "commit" if revision and tree_state == "clean" else "working-tree"}] if path else []
        findings[identifier] = {"id": identifier, "category": category, "kind": kind, "title": title,
                                "detail": detail, "check": check, "evidence": evidence}

    for category, kind, entries, check in (("map-error", "responsibility-reference", table_errors, "always"),
                                          ("review-needed", "responsibility-warning", table_warnings, "none")):
        for text in entries:
            match = re.match(r"START-HERE\.md:(\d+):", text)
            detail = ("Ansvarstabellens rad innehåller en referens som inte kunde verifieras." if category == "map-error"
                      else "Ansvarstabellens rad innehåller olänkad kodtext; den texten är inte filverifierad.")
            add(category, kind, "Ansvarstabellens referens behöver översyn", detail, SOURCE,
                int(match[1]) if match else None, key=text, check=check)
    for text in overview_errors:
        add("map-error", "start-reference", "Startvyns länk behöver översyn",
            text.partition(" — ")[2] or text, OVERVIEW, None, key=text, check="always")
    for issue in data.get("issues", []):
        add("map-error", "source-anchor", "Kod- eller regelankare behöver översyn", issue["reason"],
            issue["path"], key=[issue["graph"], issue["edge"]], check="strict-anchors")
    for kind, entries in (("code-reference", data.get("unknown", [])),
                          ("document-reference", data.get("catalogue", {}).get("unknown", []))):
        for item in entries:
            outside = (kind == "code-reference" and item.get("boundary") in {"generated-output", "installed-dependency"}
                       and item.get("availability") == "unknown")
            add("not-analyzed" if outside else "review-needed", kind,
                "Referensmålet är utanför inventeringen" if outside else "Referens kunde inte lösas", item["reason"],
                item["source"], item.get("line"), key=item["reason"])
    placements = {"deviation": ("review-needed", "Placering avviker från läsmodellen"),
                  "uncertain": ("review-needed", "Placeringsregeln är osäker"),
                  "unclassified": ("not-analyzed", "Filtypen är oklassificerad"),
                  "unruled": ("not-analyzed", "Ingen placeringsregel för filen")}
    for item in data.get("organization", {}).get("files", []):
        if item["status"] in placements:
            category, title = placements[item["status"]]
            add(category, "placement-" + item["status"], title,
                "Avser endast placering/klassning. Ingen slutsats om produktfel, användning eller testtäckning.", item["id"])
    for item in data.get("catalogue", {}).get("files", []):
        if item["analysis"] == "metadata":
            add("not-analyzed", "content-not-analyzed", "Filens innehåll har inte analyserats", item["status"], item["id"])
    excluded = data.get("stats", {}).get("excluded", 0)
    if excluded:
        add("not-analyzed", "excluded-paths", "Sökvägar är undantagna", f"{excluded} spårade sökvägar undantagna. Privata namn visas inte.")
    if not revision or not generated or tree_state == "unknown":
        add("review-needed", "snapshot-metadata", "Ögonblicksbildens ursprung är ofullständigt",
            "Git-SHA, genereringstid eller arbetskopiestatus saknas. Aktualitet kan inte fastställas.")
    if tree_state == "dirty":
        add("review-needed", "working-tree-changes", "Arbetskopian innehåller ändringar",
            f"{changed} spårade filer är ändrade. HEAD identifierar inte ensam innehållet i kartan.")
    if observation:
        add("review-needed", "media-observation", "Medieuppgifter är en daterad observation",
            "Registerreferenser lästes inte om när kartan genererades. Kontrollera observationstid och urval; uppspelning är inte verifierad.")
    else:
        add("not-analyzed", "media-not-observed", "Medieunderlag saknas", "Ingen registerobservation har lästs in.")
    add("not-analyzed", "test-results-not-collected", "Testresultat och runtime ingår inte",
        "Testreferenser och registreringar är sökingångar. Inga körresultat, beteendetäckning eller driftbevis har samlats in.")
    circulation = data.get("kretslopp")
    if circulation and circulation.get("policyState") == "read":
        run = circulation.get("run")
        if not run:
            add("not-analyzed", "kretslopp-not-run", "Kretsloppsrapport saknas",
                "Ingen sparad körning av tools/check-all.mjs lästes in; kontrollernas utfall är okänt.", "tools/kretslopp-policy.json")
        else:
            if run.get("warnings"):
                add("review-needed", "kretslopp-warnings", "Kretsloppet rapporterar varningar",
                    f"{run['warnings']} varningar i den senast sparade rapporten ({run.get('generatedAt') or 'okänd tid'}). "
                    "Avvikelser mot register, inte verifierade produktfel.", "tools/kretslopp-policy.json", key=run.get("generatedAt"))
            if run.get("failed"):
                add("review-needed", "kretslopp-failed", "Kontroller i kretsloppet kunde inte köras",
                    f"{run['failed']} kontroller i den senast sparade rapporten avbröts utan fynd; deras utfall är okänt tills de körs igen.",
                    "tools/kretslopp-policy.json", key=run.get("generatedAt"))
            if run.get("stale"):
                add("not-analyzed", "kretslopp-stale", "Kretsloppsrapporten gäller en annan revision",
                    "Rapporten skrevs på en annan commit än kartan; kör node tools/check-all.mjs igen innan utfallet används.",
                    "tools/kretslopp-policy.json", key=run.get("revision"))
    environments = data.get("environments") or {}
    # Environment links need a saved check-environments run; branch owners need only people.json.
    if circulation and circulation.get("policyState") == "read" and environments.get("state") in ("not-run", "missing", "skipped-local"):
        add("not-analyzed", "environments-unknown", "Miljöernas koppling är inte läst",
            "Branch ↔ Vercel ↔ Render ↔ Neon ↔ Blob kommer från tools/check-environments.mjs. " + environments.get("stateNote", ""), "tools/kretslopp-policy.json",
            key=environments.get("state"))
    # A failed run is already kretslopp-failed; only an answer without its contract gets its own finding.
    elif circulation and circulation.get("policyState") == "read" and environments.get("state") == "unreadable":
        add("review-needed", "environments-unreadable", "Miljörapporten kunde inte läsas",
            environments.get("stateNote", "") + " Det är inte ett grönt utfall.", "tools/kretslopp-policy.json", key=environments.get("state"))
    for branch in environments.get("branches", []):
        if branch.get("owner") == "okänd ägare":
            add("review-needed", "branch-owner-unknown", "Branch utan känd ägare",
                f"origin/{branch['name']} matchar ingen person i inbox/people.json och ingen miljöbranch i policyn.", "inbox/people.json", key=branch["name"])
    order = {"map-error": 0, "review-needed": 1, "not-analyzed": 2}
    items = sorted(findings.values(), key=lambda f: (order[f["category"]], f["kind"], f["id"]))
    counts = Counter(item["category"] for item in items)
    return {"schemaVersion": 1, "productStatus": "unknown", "testResults": "not-collected", "runtimeEvidence": "not-collected",
            "source": {"revision": revision, "generatedAt": data.get("generatedAt") if generated else None,
                       "workingTree": {"state": tree_state, "changedTrackedFiles": changed if known else None,
                                       "visibleChangedPaths": sorted(set(dirty if isinstance(dirty, list) else []) & allowed), "untrackedFiles": "not-inventoried"},
                       "freshness": "snapshot-only", "atomicSnapshot": False,
                       "media": {"state": "dated-observation" if observation else "not-provided",
                                 "observedAt": observation.get("observedAt") if observed else None,
                                 "ageSecondsAtGeneration": age, "environment": observation.get("environment") if observation else None,
                                 "runtimeObserved": False}},
            "generatorMode": "strict-anchors" if strict_anchors else "standard",
            "counts": {category: counts[category] for category in order}, "findings": items,
            "limits": "Antal avser fynd, inte unika filer eller buggar. Härlett ur befintliga källor; inga nya kontroller eller CI-grindar. Ögonblicksbild, ingen livekontroll eller atomisk frysning av arbetskopian."}


def render(root: Path, *, strict_anchors: bool = False, media_observation: Path | None = None,
           expected_environment: str | None = None, report_data: dict | None = None,
           regenerate_command: str = "python tools/system-map.py --strict-anchors") -> tuple[str, list[str], list[str]]:
    support = Path(__file__).resolve().parent / "system-map"
    spec = importlib.util.spec_from_file_location("system_map_versions", support / "versions.py")
    versions_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(versions_module)
    observation = versions_module.read_observation(root, media_observation, expected_environment)
    rows = read_rows(root)
    revision = git(root, "rev-parse", "--verify", "HEAD").stdout.decode().strip()
    dirty = git(root, "diff", "--no-ext-diff", "--no-textconv", "--quiet", "HEAD", "--", SOURCE, codes=(0, 1)).returncode == 1
    references = collect_references(root, rows, revision)
    errors, warnings, cards = [], [], []
    # The start view: one card per surface, links checked against Git like the table's references.
    overview, overview_errors = read_overview(root, revision)
    for index, (line, cells) in enumerate(rows, 1):
        for cell in cells:
            # Refuse half-parsed Markdown links instead of silently losing a reference.
            remainder = TOKENS.sub("", cell)
            if "](" in remainder:
                raise ValueError(f"{SOURCE}:{line}: ogiltig Markdownlänk; använd [etikett](relativ/reposökväg).")
            for token in TOKENS.finditer(cell):
                if token[2] and references[token[2]][1] is None:
                    errors.append(f"{SOURCE}:{line}: {token[2]} — {references[token[2]][0]}")
        plain_code = [token[3] for token in TOKENS.finditer(cells[1]) if token[3]]
        if plain_code or not any(token[2] for token in TOKENS.finditer(cells[1])):
            warnings.append(f"{SOURCE}:{line}: kodkolumnen innehåller olänkad text; endast Markdownlänkar filverifieras.")
        name, separator, description = cells[0].partition(":")
        content = "".join(f'<section class="{kind}"><h3>{title}</h3><p>{inline(cell, references)}</p></section>' for kind, title, cell in zip(("code", "data", "checks"), HEADERS[1:], cells[1:]))
        note = '<p class="unverified">Olänkad kodtext är inte filverifierad.</p>' if plain_code else ""
        cards.append(f'<details class="branch" open><summary><span class="number">{index:02}</span><span>{inline(name, references)}</span><span class="fold" aria-hidden="true">⌄</span></summary><div class="branch-body"><p class="responsibility">{inline(description.strip() if separator else cells[0], references)}</p>{content}{note}<footer>Dokumenterat på rad {line} i <a href="{(root / SOURCE).as_uri()}">{SOURCE}</a></footer></div></details>')
    verified = sum(href is not None for _, href in references.values())
    source_state = "Arbetskopian av källan är ändrad efter denna revision." if dirty else "Källan motsvarar Git-revisionen."
    support = Path(__file__).resolve().parent / "system-map"
    spec = importlib.util.spec_from_file_location("system_map_graph", support / "graph.py")
    graph_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(graph_module)
    data = graph_module.build_graph(root, revision, root / "tools/system-map/relations.json")
    data["mediaObservation"] = observation
    data["start"] = overview
    spec = importlib.util.spec_from_file_location("system_map_kretslopp", support / "kretslopp.py")
    kretslopp_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(kretslopp_module)
    # The circulation: checks from the policy, outcomes from the last saved report, never a run.
    data["kretslopp"] = kretslopp_module.build_kretslopp(root, {item["id"] for item in data["catalogue"]["files"]}, revision)
    # A generated graph never replaces or shadows a hand-drawn one: an id that relations.json already uses is an error.
    hand_drawn = {graph["id"] for graph in data["graphs"]}
    generated_errors = []

    def add_generated(graph):
        if not graph:
            return
        if graph["id"] in hand_drawn:
            generated_errors.append(f"tools/system-map/relations.json: grafen {graph['id']} krockar med Atlas genererade graf med samma id; byt id i relations.json.")
            return
        data["graphs"].append(graph)

    add_generated(data["kretslopp"]["graph"])
    spec = importlib.util.spec_from_file_location("system_map_environments", support / "environments.py")
    environments_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(environments_module)
    # Branches and owners from the local origin copy; environment links from the saved report.
    data["environments"] = environments_module.build_environments(root, data["kretslopp"], kretslopp_module.read_json)
    add_generated(data["environments"]["graph"])
    errors.extend(generated_errors)
    table_errors, table_warnings = list(errors), list(warnings)
    errors.extend(overview_errors)
    for issue in data["issues"]:
        (errors if strict_anchors else warnings).append(f"Handgranskat kodankare behöver översyn: {issue['graph']}/{issue['edge']} — {issue['path']} ({issue['reason']}).")
    issues = "".join(f"<li>{escape(issue)}</li>" for issue in [*errors, *warnings])
    issue_box = f'<details class="issues" {"open" if errors or warnings else ""}><summary>{len(errors)} fel · {len(warnings)} varningar i underlaget</summary><ul>{issues}</ul></details>' if issues else ""
    data["contracts"] = [{"id": f"contract-{i}", "name": cells[0].partition(":")[0], "responsibility": cells[0],
                          "line": line, "code": inline(cells[1], references), "data": inline(cells[2], references),
                          "checks": inline(cells[3], references),
                          "files": [unquote(m[2]) for m in TOKENS.finditer(cells[1]) if m[2] and references[m[2]][1]],
                          "tests": [unquote(m[2]) for m in TOKENS.finditer(cells[3]) if m[2] and references[m[2]][1] and graph_module.is_test(unquote(m[2]))]}
                         for i, (line, cells) in enumerate(rows)]
    generated = datetime.now(timezone.utc)
    data["generated"] = generated.strftime("%Y-%m-%d %H:%M UTC")
    data["generatedAt"] = generated.strftime("%Y-%m-%dT%H:%M:%SZ")
    data["sourceDirty"] = dirty
    data["referenceErrors"] = errors
    data["referenceWarnings"] = warnings
    data["reportSchemaVersion"] = 1
    data["regenerateCommand"] = regenerate_command
    data["reviewSummary"] = review_summary(data, table_errors=table_errors, table_warnings=table_warnings, strict_anchors=strict_anchors,
                                           overview_errors=overview_errors)
    if report_data is not None:
        report_data.update(data)
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    values = {"STYLE": (support / "style.css").read_text(encoding="utf-8"),
              "SCRIPT": (support / "app.js").read_text(encoding="utf-8"), "DATA": encoded, "SOURCE": escape(f"{SOURCE} · Systemkarta · rader {rows[0][0]}–{rows[-1][0]}"),
              "REVISION": escape(revision), "SHORT": escape(revision[:12]), "SOURCE_STATE": source_state,
              "DIRTY": " · ändrad arbetskopia" if dirty else "", "TIME": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
              "COUNTS": f"{len(rows)} ansvarsområden · {verified}/{len(references)} filreferenser verifierade",
              "ISSUES": issue_box, "CARDS": "".join(cards)}
    return re.sub(r"@@([A-Z_]+)@@", lambda token: values[token[1]], (support / "template.html").read_text(encoding="utf-8")), errors, warnings


def main(argv: list[str] | None = None, *, root: Path | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".cache/system-map/index.html"), help="Fristående HTML-fil (relativt repot).")
    parser.add_argument("--strict-anchors", action="store_true", help="Ge exit 1 även för kodankare som behöver översyn (kartgranskning).")
    parser.add_argument("--media-observation", type=Path, help="Minimerad, daterad observation under .cache; inga nät- eller databasläsningar görs.")
    parser.add_argument("--environment", choices=("preview", "production", "fixture"), help="Krävs för exportformat 2; måste motsvara medieunderlagets miljö.")
    parser.add_argument("--report", type=Path, default=Path(".cache/system-map/report.json"), help="Maskinläsbar privat rapport under .cache (ersätts vid generering).")
    parser.add_argument("--open", action="store_true", help="Öppna den nyskrivna kartan i standardwebbläsaren, även om underlaget har referensfel.")
    args = parser.parse_args(argv)
    root = (root or Path(__file__).resolve().parent.parent).resolve()
    try:
        if args.environment and not args.media_observation:
            raise ValueError("--environment kräver --media-observation.")
        output = (root / args.output).resolve()
        if output.suffix.lower() != ".html" or not output.is_relative_to(root / ".cache"):
            raise ValueError("Utdata måste vara en .html-fil under repots .cache/; produktfiler får inte skrivas över.")
        report = (root / args.report).resolve()
        if report.suffix.lower() != ".json" or not report.is_relative_to(root / ".cache"):
            raise ValueError("Rapporten måste vara en .json-fil under repots .cache/.")
        if args.media_observation and report == (root / args.media_observation).resolve():
            raise ValueError("Rapporten får inte skriva över medieobservationen.")
        # PowerShell quoting: the command is displayed, never executed by Atlas.
        def argument(path):
            return "'" + path.relative_to(root).as_posix().replace("'", "''") + "'"
        command = "python tools/system-map.py --strict-anchors --output " + argument(output) + " --report " + argument(report)
        if args.media_observation:
            observed_path = (root / args.media_observation).resolve()
            if not observed_path.is_relative_to(root / ".cache"):
                raise ValueError("Medieunderlaget måste ligga under repots .cache/.")
            command += " --media-observation " + argument(observed_path)
            if args.environment:
                command += " --environment " + args.environment
        report_data = {}
        if args.open:
            print("Uppdaterar Atlas från arbetskopian. Vänta tills webbläsaren öppnas...", flush=True)
        html, errors, warnings = render(root, strict_anchors=args.strict_anchors, media_observation=args.media_observation,
            expected_environment=args.environment, report_data=report_data, regenerate_command=command)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(html, encoding="utf-8")
        report.parent.mkdir(parents=True, exist_ok=True)
        report.write_text(json.dumps(report_data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"Skapade {output} ({len(errors)} fel, {len(warnings)} varningar).")
        print(f"Rapport: {report}")
        for label, items in (("FEL", errors), ("VARNING", warnings)):
            for issue in items:
                print(f"{label}: {issue}", file=sys.stderr)
        if args.open:
            try:
                opened = webbrowser.open(output.as_uri(), new=2)
            except (OSError, webbrowser.Error):
                opened = False
            if not opened:
                print(f"VARNING: Webbläsaren kunde inte öppnas. Öppna kartan själv: {output}", file=sys.stderr)
        return 1 if errors else 0
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"Systemkarta: {error} Ingen karta skrevs.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
