"""Kretsloppet i Atlas: policyn ger noderna, den sparade rapporten ger utfallet, inget körs."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_system_map import Fixture  # noqa: E402

POLICY = {"schemaVersion": 1, "reportDirectory": ".cache/check-all", "checks": [
    {"id": "documentation", "label": "Dokumentlänkar", "tool": "tools/check-documentation.mjs", "args": ["--json"], "format": "json-errors", "registers": ["docs/README.md"]},
    {"id": "terminology", "label": "Gamla ord", "tool": "tools/check-terminology.mjs", "args": ["--json"], "format": "json-warnings", "registers": ["docs/TERMINOLOGI.md", "docs/README.md"]},
    {"id": "environments", "label": "Miljöer", "tool": "tools/check-environments.mjs", "optional": True, "registers": []}]}


class KretsloppTests(Fixture):
    def add(self, files):
        for path, text in files.items():
            file = self.root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
        self.command("add", "--", *files)

    def with_policy(self):
        self.add({"tools/kretslopp-policy.json": json.dumps(POLICY), "tools/check-documentation.mjs": "export {};\n",
                  "docs/README.md": "# Dokument\n", "docs/TERMINOLOGI.md": "# Ordlista\n"})

    def kretslopp(self, *args):
        self.assertEqual(self.invoke("--strict-anchors", *args)[0], 0)
        data = self.artifact_data()
        return data, data["kretslopp"], next((g for g in data["graphs"] if g["id"] == "kretslopp"), None)

    def test_without_policy_nothing_is_claimed_and_no_graph_is_added(self):
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["policyState"], "missing")
        self.assertEqual(summary["checks"], [])
        self.assertIsNone(graph)
        self.assertFalse(any(f["kind"].startswith("kretslopp") for f in data["reviewSummary"]["findings"]))

    def test_policy_without_report_shows_every_check_as_not_run(self):
        self.with_policy()
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["policyState"], "read")
        self.assertEqual(summary["reportState"], "missing")
        self.assertIsNone(summary["run"])
        self.assertEqual([(c["id"], c["status"], c["toolTracked"], c["optional"]) for c in summary["checks"]],
                         [("documentation", "not-run", True, False), ("terminology", "not-run", False, False), ("environments", "not-run", False, True)])
        self.assertEqual(graph["category"], "kretslopp")
        self.assertEqual(graph["kind"], "kretslopp")
        self.assertEqual({n["id"] for n in graph["nodes"]},
                         {"register:docs/README.md", "register:docs/TERMINOLOGI.md", "check:documentation", "check:terminology", "check:environments", "report", "atlas"})
        edges = {(e["source"], e["target"]): e for e in graph["edges"]}
        self.assertEqual(edges[("check:documentation", "report")]["label"], "ingen körning")
        self.assertTrue(edges[("check:environments", "report")]["conditional"])
        self.assertEqual(edges[("register:docs/README.md", "check:terminology")]["label"], "läses av")
        self.assertTrue(all(e["level"] == "kretslopp" and e["evidence"] == [] for e in graph["edges"]))
        self.assertIn("ingen körning", graph["note"])
        finding = next(f for f in data["reviewSummary"]["findings"] if f["kind"] == "kretslopp-not-run")
        self.assertEqual(finding["category"], "not-analyzed")
        self.assertEqual(finding["evidence"][0]["path"], "tools/kretslopp-policy.json")
        # The data for graphs from relations.json is unchanged: the circulation graph is appended last.
        self.assertEqual(data["graphs"][-1]["id"], "kretslopp")
        self.assertEqual(data["stats"]["semantic"], 0)

    def test_saved_report_gives_outcomes_per_check_and_a_review_finding(self):
        self.with_policy()
        report = {"schemaVersion": 1, "generatedAt": "2026-11-03T22:00:00Z", "revision": "b" * 40, "totals": {"checks": 3, "warnings": 5, "failed": 0, "skipped": 1},
                  "checks": [{"id": "documentation", "status": "ok", "warnings": [], "counts": {}},
                             {"id": "terminology", "status": "warnings", "warnings": [{"file": "docs/a.md", "line": 1}] * 5, "counts": {"document": 4, "ui": 1}},
                             {"id": "environments", "status": "skipped", "warnings": [], "counts": {}, "note": "Valfritt verktyg saknas; kontrollen hoppas över."}]}
        (self.root / ".cache/check-all").mkdir(parents=True)
        (self.root / ".cache/check-all/report.json").write_text(json.dumps(report), encoding="utf-8")
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["reportState"], "read")
        self.assertEqual(summary["run"], {"generatedAt": "2026-11-03T22:00:00Z", "revision": "b" * 40, "warnings": 5, "failed": 0, "unreadable": 0, "stale": True})
        self.assertEqual(summary["checkData"], {}, "checks without data carry none")
        statuses = {c["id"]: (c["status"], c["warnings"], c["counts"]) for c in summary["checks"]}
        self.assertEqual(statuses["documentation"], ("ok", 0, {}))
        self.assertEqual(statuses["terminology"], ("warnings", 5, {"document": 4, "ui": 1}))
        self.assertEqual(statuses["environments"], ("skipped", 0, {}))
        self.assertEqual(next(e["label"] for e in graph["edges"] if e["source"] == "check:environments"), "hoppad: verktyget saknas", "a report without the skipped field gets the reason from its note")
        self.assertEqual(next(c for c in summary["checks"] if c["id"] == "environments")["note"], "Valfritt verktyg saknas; kontrollen hoppas över.")
        edges = {(e["source"], e["target"]): e["label"] for e in graph["edges"]}
        self.assertEqual(edges[("check:terminology", "report")], "5 varningar")
        self.assertEqual(edges[("check:documentation", "report")], "inga varningar")
        self.assertIn("5 varningar 2026-11-03T22:00:00Z", graph["note"])
        finding = next(f for f in data["reviewSummary"]["findings"] if f["kind"] == "kretslopp-warnings")
        self.assertEqual(finding["category"], "review-needed")
        self.assertIn("5 varningar", finding["detail"])
        self.assertNotIn("docs/a.md", json.dumps(summary), "individual warnings stay in the report; Atlas carries counts only")
        # The real generated UI runs against the DOM double with the circulation present.
        helper = Path(__file__).with_name("fixtures") / "ui.cjs"
        result = subprocess.run(["node", str(helper), str(self.root / ".cache/system-map/index.html"), "--smoke"], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_atlas_reads_the_report_where_the_policy_says_check_all_writes_it(self):
        policy = {**POLICY, "reportDirectory": ".cache/kretslopp"}
        self.add({"tools/kretslopp-policy.json": json.dumps(policy), "tools/check-documentation.mjs": "export {};\n",
                  "docs/README.md": "# Dokument\n", "docs/TERMINOLOGI.md": "# Ordlista\n"})
        report = {"schemaVersion": 1, "generatedAt": "2026-11-04T01:00:00Z", "revision": self.command("rev-parse", "HEAD"), "totals": {"checks": 1, "warnings": 0, "failed": 0, "skipped": 0},
                  "checks": [{"id": "documentation", "status": "ok", "warnings": [], "counts": {}}]}
        (self.root / ".cache/kretslopp").mkdir(parents=True)
        (self.root / ".cache/kretslopp/report.json").write_text(json.dumps(report), encoding="utf-8")
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["reportPath"], ".cache/kretslopp/report.json")
        self.assertEqual(summary["reportState"], "read")
        self.assertEqual(summary["run"]["stale"], False)
        self.assertEqual(next(c for c in summary["checks"] if c["id"] == "documentation")["status"], "ok")
        # A directory outside .cache is never read; the default applies.
        (self.root / "tools/kretslopp-policy.json").write_text(json.dumps({**POLICY, "reportDirectory": "docs/out"}), encoding="utf-8")
        self.assertEqual(self.kretslopp()[1]["reportPath"], ".cache/check-all/report.json")

    def test_a_hand_drawn_graph_with_a_generated_id_is_an_error_and_is_not_shadowed(self):
        self.with_policy()
        self.write_relations({"version": 1, "graphs": [{"id": "kretslopp", "category": "code", "title": "Handritad", "nodes": [
            {"id": "a", "label": "A", "place": "Fixture", "col": 0, "row": 0}], "edges": []}]})
        self.command("add", "--", "tools/system-map/relations.json")
        code, out, err = self.invoke("--strict-anchors")
        self.assertNotEqual(code, 0)
        self.assertIn("grafen kretslopp krockar med Atlas genererade graf", out + err)

    def test_invalid_report_or_policy_never_breaks_the_map(self):
        self.with_policy()
        (self.root / ".cache/check-all").mkdir(parents=True)
        (self.root / ".cache/check-all/report.json").write_text("{not json", encoding="utf-8")
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["reportState"], "invalid")
        self.assertIsNone(summary["run"])
        self.assertIn("ogiltig rapport", graph["note"])
        (self.root / ".cache/check-all/report.json").write_text(json.dumps({"schemaVersion": 2, "checks": []}), encoding="utf-8")
        self.assertEqual(self.kretslopp()[1]["reportState"], "invalid")
        (self.root / "tools/kretslopp-policy.json").write_text(json.dumps({"schemaVersion": 1, "checks": [{"id": 1}]}), encoding="utf-8")
        data, summary, graph = self.kretslopp()
        self.assertEqual(summary["policyState"], "invalid")
        self.assertIsNone(graph)


if __name__ == "__main__":
    unittest.main()
