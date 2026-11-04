"""Kretsloppet i Atlas: kontrollerna i tools/kretslopp-policy.json och deras senaste utfall.

Utfallet läses ur .cache/check-all/report.json när filen finns (skriven av
tools/check-all.mjs); annars visas "ingen körning". Inget körs här, inga
varningar återskapas och inga filinnehåll utanför de två filerna läses.
"""
from __future__ import annotations

import json
from pathlib import Path

POLICY = "tools/kretslopp-policy.json"
REPORT = ".cache/check-all/report.json"
MAX_REPORT_BYTES = 8 * 1024 * 1024
STATUSES = {"ok": "Inga varningar", "warnings": "Varningar", "failed": "Kunde inte köras", "skipped": "Hoppad", "not-run": "Ingen körning"}
# Why a check was skipped (tools/check-all.mjs): the tool is not in the checkout, or it is but needs keys outside CI.
SKIPPED = {"missing": "verktyget saknas", "local": "körs bara lokalt"}
LIMITS = ("Kontrollerna jämför repot med dess register och ger varningar, inga lås. Utfallet är den senast sparade rapporten "
          "från tools/check-all.mjs i arbetskopians .cache, inte en körning vid genereringen och inget produktbevis.")


def read_json(path: Path, limit: int = 1024 * 1024):
    """(value, state): state is read, missing or invalid. Symlinks and oversized files are invalid, never followed."""
    try:
        if not path.is_file() or path.is_symlink() or path.stat().st_size > limit:
            return None, "missing" if not path.exists() else "invalid"
        return json.loads(path.read_text(encoding="utf-8")), "read"
    except (OSError, ValueError, UnicodeDecodeError):
        return None, "invalid"


def _report_path(policy) -> str:
    """The policy's reportDirectory (under .cache) decides where check-all wrote; Atlas reads the same place."""
    directory = policy.get("reportDirectory") if isinstance(policy, dict) else None
    if not isinstance(directory, str) or not directory.startswith(".cache/") or ".." in directory or "\\" in directory:
        directory = ".cache/check-all"
    return directory.rstrip("/") + "/report.json"


def _policy_checks(policy) -> list[dict] | None:
    if not isinstance(policy, dict) or policy.get("schemaVersion") != 1 or not isinstance(policy.get("checks"), list):
        return None
    checks = []
    for item in policy["checks"]:
        if not isinstance(item, dict) or not all(isinstance(item.get(key), str) and item[key] for key in ("id", "label", "tool")):
            return None
        registers = [path for path in item.get("registers", []) if isinstance(path, str)]
        checks.append({"id": item["id"], "label": item["label"], "tool": item["tool"], "optional": bool(item.get("optional", False)), "registers": registers})
    return checks


def _skipped_reason(item: dict) -> str | None:
    """missing or local for a skipped check; a report written before the field existed says it in its note."""
    if item.get("status") != "skipped":
        return None
    reason = item.get("skipped")
    if isinstance(reason, str) and reason in SKIPPED:
        return reason
    note = item.get("note") if isinstance(item.get("note"), str) else ""
    return "local" if "Körs bara lokalt" in note else "missing" if "saknas" in note else None


def _report_results(report) -> dict[str, dict] | None:
    if not isinstance(report, dict) or report.get("schemaVersion") != 1 or not isinstance(report.get("checks"), list):
        return None
    results = {}
    for item in report["checks"]:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or item.get("status") not in STATUSES:
            return None
        warnings = item.get("warnings") if isinstance(item.get("warnings"), list) else []
        counts = item.get("counts") if isinstance(item.get("counts"), dict) else {}
        results[item["id"]] = {"status": item["status"], "warnings": len(warnings), "counts": {str(k): v for k, v in counts.items() if type(v) is int},
                               "note": item.get("note") if isinstance(item.get("note"), str) else "",
                               "skipped": _skipped_reason(item),
                               # The tool answered, but not in its contract: the outcome is unknown, not green.
                               "unreadable": item.get("unreadable") is True,
                               "data": item.get("data") if isinstance(item.get("data"), dict) else None}
    return results


def build_kretslopp(root: Path, allowed: set[str], revision: str | None = None) -> dict:
    """Summarize policy and the last report without exposing file contents or paths outside the inventory."""
    policy, policy_state = read_json(root / POLICY)
    checks = _policy_checks(policy) if policy_state == "read" else None
    report_path = _report_path(policy) if checks is not None else REPORT
    result = {"policy": POLICY, "policyState": "read" if checks is not None else policy_state if policy_state != "read" else "invalid",
              "reportPath": report_path, "reportState": "missing", "run": None, "checks": [], "checkData": {}, "graph": None, "statusNames": STATUSES,
              "skippedNames": SKIPPED, "limits": LIMITS}
    if checks is None:
        return result
    report, report_state = read_json(root / report_path, MAX_REPORT_BYTES)
    results = _report_results(report) if report_state == "read" else None
    result["reportState"] = "read" if results is not None else "invalid" if report_state != "missing" else "missing"
    if results is not None:
        totals = report.get("totals") if isinstance(report.get("totals"), dict) else {}
        report_revision = report.get("revision") if isinstance(report.get("revision"), str) else None
        result["run"] = {"generatedAt": report.get("generatedAt") if isinstance(report.get("generatedAt"), str) else None,
                         "revision": report_revision, "warnings": totals.get("warnings") if type(totals.get("warnings")) is int else None,
                         "failed": sum(1 for item in results.values() if item["status"] == "failed"),
                         "unreadable": sum(1 for item in results.values() if item["unreadable"]),
                         # A report from another commit describes another tree; the map says so instead of trusting it.
                         "stale": bool(revision and report_revision and revision != report_revision)}
        result["checkData"] = {check_id: item["data"] for check_id, item in results.items() if item["data"]}
    for check in checks:
        outcome = (results or {}).get(check["id"])
        result["checks"].append({**check, "toolTracked": check["tool"] in allowed,
                                 "status": outcome["status"] if outcome else "not-run", "warnings": outcome["warnings"] if outcome else None,
                                 "counts": outcome["counts"] if outcome else {}, "note": outcome["note"] if outcome else "",
                                 "skipped": outcome["skipped"] if outcome else None, "unreadable": outcome["unreadable"] if outcome else False})
    result["graph"] = _graph(result)
    return result


def _graph(summary: dict) -> dict:
    checks = summary["checks"]
    registers = []
    for check in checks:
        for path in check["registers"]:
            if path not in registers:
                registers.append(path)
    nodes, edges = [], []
    run = summary["run"] or {}
    for row, path in enumerate(registers):
        nodes.append({"id": "register:" + path, "label": Path(path).name, "place": path, "col": 0, "row": row, "files": [path]})
    for row, check in enumerate(checks):
        outcome = ("ingen körning" if check["status"] == "not-run" else "rapporten kunde inte läsas" if check["unreadable"]
                   else "hoppad: " + SKIPPED[check["skipped"]] if check["skipped"]
                   else str(check["warnings"]) + " varningar" if check["status"] == "warnings" else STATUSES[check["status"]].lower())
        nodes.append({"id": "check:" + check["id"], "label": check["label"], "place": check["tool"], "col": 1, "row": row, "files": [check["tool"]]})
        for path in check["registers"]:
            edges.append({"id": path + "->" + check["id"], "source": "register:" + path, "target": "check:" + check["id"], "kind": "Register",
                          "label": "läses av", "type": "data", "level": "kretslopp", "status": "anchored", "conditional": False, "evidence": [],
                          "explanation": check["label"] + " jämför repot mot " + path + ". Registret är sanningen; avvikelser blir varningar."})
        edges.append({"id": check["id"] + "->report", "source": "check:" + check["id"], "target": "report", "kind": "Varningar", "label": outcome,
                      "type": "call", "level": "kretslopp", "status": "anchored", "conditional": check["optional"], "evidence": [],
                      "explanation": "tools/check-all.mjs kör " + check["tool"] + " och lägger dess fynd som varningar i rapporten."})
    middle = max(0, (max(len(checks), len(registers)) - 1) // 2)
    warnings = run.get("warnings")
    generated = run.get("generatedAt") or ""
    report_note = ("ingen körning" if summary["reportState"] == "missing" else "ogiltig rapport" if summary["reportState"] == "invalid"
                   else (str(warnings) if warnings is not None else "?") + " varningar " + generated).strip()
    if run.get("stale"):
        report_note += " (från en annan revision än kartan)"
    if run.get("failed"):
        report_note += " · " + str(run["failed"]) + " kontroller kunde inte köras"
    if run.get("unreadable"):
        report_note += " · " + str(run["unreadable"]) + " rapporter kunde inte läsas"
    nodes.append({"id": "report", "label": "Kretsloppsrapport", "place": summary["reportPath"] + " · " + report_note, "col": 2, "row": middle, "files": ["tools/check-all.mjs"]})
    nodes.append({"id": "atlas", "label": "Atlas visar utfallet", "place": "tools/system-map/kretslopp.py", "col": 3, "row": middle, "files": ["tools/system-map/kretslopp.py"]})
    edges.append({"id": "report->atlas", "source": "report", "target": "atlas", "kind": "Rapport", "label": "report.json", "type": "data", "level": "kretslopp",
                  "status": "anchored", "conditional": False, "evidence": [],
                  "explanation": "Atlas läser den senast sparade rapporten vid generering. Den kör inga kontroller och friskförklarar ingen gammal rapport."})
    return {"id": "kretslopp", "category": "kretslopp", "kind": "kretslopp", "title": "Kretslopp: register → kontroll → varning",
            "note": "Senaste körning: " + report_note + ". " + LIMITS, "nodes": nodes, "edges": edges}
