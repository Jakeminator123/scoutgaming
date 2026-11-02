"""Explain file placement against a small editable, source-anchored reading model."""
from collections import Counter
import json
from pathlib import PurePosixPath

MODEL = "tools/system-map/organization.json"


def build_organization(root, catalogue, allowed, texts, controls, bounded_text, proof, matches):
    def need(value):
        if not value:
            raise ValueError("Ogiltig Atlas-placeringsmodell; se tools/system-map/organization.json.")

    def strings(values):
        return isinstance(values, list) and all(isinstance(v, str) and v for v in values)

    model_text = bounded_text(root, MODEL) if MODEL in allowed else None
    if model_text is None:
        return {"status": "unavailable", "rules": [], "categories": [], "issues": [], "modelProof": None,
                "files": [{"id": f["id"], "category": None, "status": "unclassified", "rules": [], "evidence": []} for f in catalogue["files"]],
                "counts": {"unclassified": len(catalogue["files"])},
                "limits": "Placeringsmodellen saknas eller är undantagen. Ingen klassning eller regelkontroll hävdas."}
    model = json.loads(model_text)
    need(isinstance(model, dict) and type(model.get("schemaVersion")) is int and model["schemaVersion"] == 1)
    categories, rules = model.get("categories"), model.get("rules")
    need(isinstance(categories, list) and isinstance(rules, list))
    ids = set()
    for category in categories:
        need(isinstance(category, dict) and isinstance(category.get("id"), str) and category["id"] not in ids
             and isinstance(category.get("label"), str) and strings(category.get("extensions", [])) and strings(category.get("patterns", [])))
        ids.add(category["id"])
    issues, rule_ids = [], set()
    for rule in rules:
        need(isinstance(rule, dict) and isinstance(rule.get("id"), str) and rule["id"] not in rule_ids
             and isinstance(rule.get("label"), str) and isinstance(rule.get("consequence"), str)
             and strings(rule.get("patterns")) and bool(rule["patterns"]) and strings(rule.get("allow"))
             and set(rule["allow"]).issubset(ids))
        rule_ids.add(rule["id"])
        source = rule.get("source")
        need(isinstance(source, dict) and isinstance(source.get("path"), str) and isinstance(source.get("match"), str))
        path = source["path"]
        lines = [i for i, line in enumerate(texts.get(path, "").splitlines(), 1) if line.strip() == source["match"].strip()]
        rule.pop("source")
        rule["proof"] = proof(path, lines[0]) if len(lines) == 1 and path in allowed else None
        rule["status"] = "anchored" if rule["proof"] else "needs-review"
        if not rule["proof"]:
            # Do not export unknown source paths; a changed model may point to private material.
            issues.append({"graph": "organization", "edge": rule["id"], "path": path if path in allowed else MODEL, "reason": "regelankare saknas eller är tvetydigt"})
    exception = model.get("documentExceptions")
    need(isinstance(exception, dict) and exception.get("rule") in rule_ids and exception.get("category") in ids and isinstance(exception.get("source"), str))
    documented = {e["target"]: e["evidence"][0] for e in catalogue["edges"] if e["source"] == exception["source"]}
    helpers, exception_path = {}, model.get("testExceptions")
    need(isinstance(exception_path, str))
    exception_text = bounded_text(root, exception_path) if exception_path in allowed else None
    if exception_text is not None:
        entries = json.loads(exception_text)
        need(isinstance(entries, list))
        for entry in entries:
            if not isinstance(entry, dict) or not isinstance(entry.get("path"), str) or entry["path"] not in allowed or entry.get("kind") != "helper":
                continue
            path = entry["path"]
            rows = [i for i, line in enumerate(exception_text.splitlines(), 1) if '"path"' in line and json.dumps(path) in line]
            if len(rows) == 1:
                helpers[path] = proof(exception_path, rows[0])
    registrations = {c["path"]: c["proof"] for c in controls["commands"]}
    files = []
    for file in catalogue["files"]:
        path = file["id"]
        category = next((c["id"] for c in categories
                         if (not c.get("extensions") or PurePosixPath(path).suffix.lower() in c["extensions"])
                         and (not c.get("patterns") or any(matches(path, pattern) for pattern in c["patterns"]))), None)
        evidence, status, uncertainty = [], "unruled", None
        if path in helpers:
            category = "test-support"
            evidence.append(helpers[path])
        if path in registrations:
            evidence.append(registrations[path])
        applied = [rule for rule in rules if any(matches(path, pattern) for pattern in rule["patterns"])]
        if category is None:
            status = "unclassified"
        elif applied:
            status = "match"
            for rule in applied:
                if rule["status"] != "anchored":
                    status = "uncertain"
                    break
                if category not in rule["allow"]:
                    if rule["id"] == exception["rule"] and category == exception["category"]:
                        if exception["source"] not in texts:
                            status = "uncertain"
                            uncertainty = "Undantagens dokumentkälla saknas eller är undantagen; ingen avvikelse kan fastställas."
                        elif path in documented:
                            evidence.append(documented[path])
                            status = "exception"
                        else:
                            status = "deviation"
                    else:
                        status = "deviation"
                    if status in {"uncertain", "deviation"}:
                        break
        files.append({"id": path, "category": category, "status": status, "rules": [r["id"] for r in applied], "evidence": evidence, "uncertainty": uncertainty})
    return {"status": "available", "modelProof": proof(MODEL, 1), "rules": rules, "categories": categories,
            "files": files, "issues": issues, "counts": dict(Counter(f["status"] for f in files)),
            "limits": "Ändringsbar läsmodell, inget globalt mapplås. Filnamn/ändelse och spårade registreringar klassar förekomst, inte filens semantik. Källankare belägger den tolkade placeringsregeln; en avvikelse kräver granskning, aldrig automatisk flytt/radering. Oklassificerade filer och filer utan deklarerad placeringsregel redovisas separat. Undantag återläses från dokumentindex och befintligt testundantagsregister."}
