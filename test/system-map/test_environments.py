"""Miljöer och brancher i Atlas: lokala origin-refs, people.json, policyn och den sparade rapportens miljödata."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_system_map import Fixture  # noqa: E402
from test_kretslopp import POLICY  # noqa: E402

PEOPLE = {"jakob": {"name": "Jakob", "github": "Jakeminator123", "branch": "main", "role": "ägare"},
          "kevin": {"name": "Kevin", "github": "invoicesolv", "branch": "kevin", "role": "partnerportal"}}
REPORT_DATA = {"environments": [
    {"id": "production", "label": "Produktion", "branch": "main",
     "vercel": {"project": "scoutgaming", "domain": "www.scoutgaming.tech"},
     "render": [{"service": "croupier-v3", "host": "croupier-v3.onrender.com"}, {"service": "croupier-lab-director"}],
     "neon": {"project": "croupier-production", "database": "croupier_game"},
     "blob": {"store": "croupier-media-private", "files": 446, "folders": 12, "observedAt": "2026-11-04T03:30:00Z", "source": "vercel blob list"}},
    {"id": "preview", "label": "Preview", "branch": "preview", "vercel": {"project": "scoutgaming-preview"},
     "blob": {"store": "scoutgaming-preview-blob", "storeId": "store_x", "registryPaths": 2, "registryFound": 1}},
    {"id": "../evil", "branch": "x"}],
    "branches": [{"name": "preview", "owner": "miljöbranch", "environment": "preview"}]}


class EnvironmentsTests(Fixture):
    def add(self, files):
        for path, text in files.items():
            file = self.root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
        self.command("add", "--", *files)

    def refs(self, *names):
        head = self.command("rev-parse", "HEAD")
        for name in names:
            self.command("update-ref", "refs/remotes/origin/" + name, head)

    def environments(self):
        self.assertEqual(self.invoke("--strict-anchors")[0], 0)
        data = self.artifact_data()
        return data, data["environments"], next((g for g in data["graphs"] if g["id"] == "environments"), None)

    def test_branches_get_owners_from_people_and_policy_without_a_report(self):
        self.add({"inbox/people.json": json.dumps(PEOPLE), "tools/repository-policy.json": json.dumps({"environmentBranches": ["preview"]})})
        self.refs("main", "preview", "jakob/claude-x", "codex/kevin-fix", "roulette-on-kevin-staging", "mystery", "HEAD")
        data, summary, graph = self.environments()
        self.assertEqual(summary["state"], "not-run")
        self.assertEqual({b["name"]: b["owner"] for b in summary["branches"]},
                         {"main": "jakob", "preview": "miljöbranch", "jakob/claude-x": "jakob", "codex/kevin-fix": "kevin", "roulette-on-kevin-staging": "kevin", "mystery": "okänd ägare"})
        self.assertEqual(next(b for b in summary["branches"] if b["name"] == "main")["basis"], "people.json branch")
        self.assertTrue(all(b["updatedAt"] for b in summary["branches"]))
        self.assertEqual([(o["owner"], o["count"]) for o in summary["owners"]], [("jakob", 2), ("kevin", 2), ("miljöbranch", 1), ("okänd ägare", 1)])
        self.assertEqual(summary["environments"], [])
        self.assertEqual(graph["kind"], "environments")
        self.assertEqual({n["id"] for n in graph["nodes"]}, {"owner:jakob", "owner:kevin", "owner:miljöbranch", "owner:okänd ägare"})
        self.assertEqual(graph["edges"], [])
        self.assertIn("ingen körning av tools/check-environments.mjs", graph["note"])
        owner = next(n for n in graph["nodes"] if n["id"] == "owner:kevin")
        self.assertEqual(sorted(item.split(" · ")[0] for item in owner["list"]), ["codex/kevin-fix", "roulette-on-kevin-staging"])
        kinds = [f["kind"] for f in data["reviewSummary"]["findings"]]
        self.assertNotIn("environments-unknown", kinds, "without a policy no circulation run is expected")
        unknown = [f for f in data["reviewSummary"]["findings"] if f["kind"] == "branch-owner-unknown"]
        self.assertEqual(len(unknown), 1)
        self.assertIn("origin/mystery", unknown[0]["detail"])

    def test_saved_environment_data_links_branch_vercel_render_neon_and_blob(self):
        self.add({"inbox/people.json": json.dumps(PEOPLE), "tools/repository-policy.json": json.dumps({"environmentBranches": ["preview"]}),
                  "tools/kretslopp-policy.json": json.dumps(POLICY), "tools/check-documentation.mjs": "export {};\n", "docs/README.md": "# Dokument\n", "docs/TERMINOLOGI.md": "# Ordlista\n"})
        self.refs("main", "preview")
        report = {"schemaVersion": 1, "generatedAt": "2026-11-04T03:31:00Z", "revision": self.command("rev-parse", "HEAD"), "totals": {"checks": 3, "warnings": 0, "failed": 0, "skipped": 0},
                  "checks": [{"id": "documentation", "status": "ok", "warnings": [], "counts": {}}, {"id": "terminology", "status": "ok", "warnings": [], "counts": {}},
                             {"id": "environments", "status": "ok", "warnings": [], "counts": {}, "data": REPORT_DATA}]}
        (self.root / ".cache/check-all").mkdir(parents=True)
        (self.root / ".cache/check-all/report.json").write_text(json.dumps(report), encoding="utf-8")
        data, summary, graph = self.environments()
        self.assertEqual(summary["state"], "read")
        self.assertEqual([e["id"] for e in summary["environments"]], ["production", "preview"], "an unsafe id is dropped, not rendered")
        production = summary["environments"][0]
        self.assertEqual(production["providers"]["render"], [{"service": "croupier-v3", "host": "croupier-v3.onrender.com"}, {"service": "croupier-lab-director"}])
        self.assertEqual(production["providers"]["blob"][0]["files"], 446)
        self.assertEqual(next(b for b in summary["branches"] if b["name"] == "preview")["environment"], "preview")
        nodes = {n["id"]: n for n in graph["nodes"]}
        self.assertEqual(nodes["env:production:render"]["label"], "Render · 2 tjänster")
        self.assertIn("446 filer · 12 mappar", nodes["env:production:blob"]["place"])
        self.assertEqual(nodes["env:preview:blob"]["place"], "scoutgaming-preview-blob · 1 av 2 registersökvägar", "the check-environments register count")
        self.assertEqual(nodes["env:preview:neon"]["place"], "okänt · ingen uppgift i rapporten")
        edges = {(e["source"], e["target"]): e for e in graph["edges"]}
        self.assertFalse(edges[("env:production:branch", "env:production:vercel")]["conditional"])
        self.assertTrue(edges[("env:preview:render", "env:preview:neon")]["conditional"], "a missing provider is drawn as an open question")
        self.assertEqual(edges[("owner:jakob", "env:production:branch")]["label"], "main")
        self.assertNotIn("branch-owner-unknown", [f["kind"] for f in data["reviewSummary"]["findings"]])
        self.assertNotIn("environments-unknown", [f["kind"] for f in data["reviewSummary"]["findings"]])
        self.assertEqual(data["kretslopp"]["run"]["stale"], False)
        helper = Path(__file__).with_name("fixtures") / "ui.cjs"
        result = subprocess.run(["node", str(helper), str(self.root / ".cache/system-map/index.html"), "--smoke"], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_stale_or_failed_report_is_said_so_and_missing_environment_run_is_a_finding(self):
        self.add({"inbox/people.json": json.dumps(PEOPLE), "tools/kretslopp-policy.json": json.dumps(POLICY), "tools/check-documentation.mjs": "export {};\n",
                  "docs/README.md": "# Dokument\n", "docs/TERMINOLOGI.md": "# Ordlista\n"})
        report = {"schemaVersion": 1, "generatedAt": "2026-11-04T03:31:00Z", "revision": "c" * 40, "totals": {"checks": 3, "warnings": 0, "failed": 1, "skipped": 1},
                  "checks": [{"id": "documentation", "status": "failed", "warnings": [], "counts": {}, "note": "Kontrollen kunde inte köras: exitkod 2."},
                             {"id": "terminology", "status": "ok", "warnings": [], "counts": {}},
                             {"id": "environments", "status": "skipped", "skipped": "missing", "warnings": [], "counts": {}}]}
        (self.root / ".cache/check-all").mkdir(parents=True)
        (self.root / ".cache/check-all/report.json").write_text(json.dumps(report), encoding="utf-8")
        data, summary, graph = self.environments()
        self.assertEqual(summary["state"], "missing")
        self.assertIn("saknas i den här arbetskopian", summary["stateNote"])
        self.assertEqual(data["kretslopp"]["run"]["stale"], True)
        self.assertEqual(data["kretslopp"]["run"]["failed"], 1)
        kinds = {f["kind"]: f for f in data["reviewSummary"]["findings"]}
        self.assertEqual(kinds["kretslopp-stale"]["category"], "not-analyzed")
        self.assertEqual(kinds["kretslopp-failed"]["category"], "review-needed")
        self.assertEqual(kinds["environments-unknown"]["category"], "not-analyzed")
        circulation = next(g for g in data["graphs"] if g["id"] == "kretslopp")
        self.assertIn("från en annan revision än kartan", circulation["note"])
        self.assertIn("1 kontroller kunde inte köras", circulation["note"])
        self.assertIsNone(graph, "no branches and no environments means no graph")

    def test_each_reason_without_environment_data_has_its_own_state_and_note(self):
        self.add({"inbox/people.json": json.dumps(PEOPLE), "tools/kretslopp-policy.json": json.dumps(POLICY), "tools/check-documentation.mjs": "export {};\n",
                  "docs/README.md": "# Dokument\n", "docs/TERMINOLOGI.md": "# Ordlista\n"})
        self.refs("main")
        (self.root / ".cache/check-all").mkdir(parents=True)
        cases = [({"status": "skipped", "skipped": "local"}, "skipped-local", "körs bara lokalt", "environments-unknown", "not-analyzed"),
                 ({"status": "skipped"}, "missing", "saknas", "environments-unknown", "not-analyzed"),
                 ({"status": "skipped", "note": "Körs bara lokalt: verktyget finns, men kontrollen behöver nycklar."}, "skipped-local", "körs bara lokalt", "environments-unknown", "not-analyzed"),
                 ({"status": "skipped", "skipped": ["local"], "note": "Valfritt verktyg saknas; kontrollen hoppas över."}, "missing", "saknas", "environments-unknown", "not-analyzed"),
                 ({"status": "failed", "unreadable": True, "counts": {"unreadable": 1}}, "unreadable", "saknade sitt kontrakt", "environments-unreadable", "review-needed"),
                 ({"status": "failed"}, "failed", "kunde inte köras", "kretslopp-failed", "review-needed")]
        for outcome, state, words, kind, category in cases:
            with self.subTest(state=state):
                check = {"id": "environments", "warnings": [], "counts": {}, **outcome}
                report = {"schemaVersion": 1, "generatedAt": "2026-11-04T03:31:00Z", "revision": self.command("rev-parse", "HEAD"),
                          "totals": {"checks": 1, "warnings": 0, "failed": 0, "skipped": 0}, "checks": [check]}
                (self.root / ".cache/check-all/report.json").write_text(json.dumps(report), encoding="utf-8")
                data, summary, graph = self.environments()
                self.assertEqual(summary["state"], state)
                self.assertIn(words, summary["stateNote"])
                self.assertIn(summary["stateNote"], graph["note"])
                finding = next(f for f in data["reviewSummary"]["findings"] if f["kind"] == kind)
                self.assertEqual(finding["category"], category)
                circulation = data["kretslopp"]
                edges = {(e["source"], e["target"]): e["label"] for e in next(g for g in data["graphs"] if g["id"] == "kretslopp")["edges"]}
                expected = {"skipped-local": "hoppad: körs bara lokalt", "missing": "hoppad: verktyget saknas" if outcome.get("note") else "hoppad",
                            "unreadable": "rapporten kunde inte läsas", "failed": "kunde inte köras"}[state]
                self.assertEqual(edges[("check:environments", "report")], expected)
                if state == "failed":
                    self.assertNotIn("environments-unreadable", [f["kind"] for f in data["reviewSummary"]["findings"]], "one cause, one finding")
                if state == "unreadable":
                    self.assertEqual(circulation["run"]["unreadable"], 1)
                    self.assertIn("1 rapporter kunde inte läsas", next(g for g in data["graphs"] if g["id"] == "kretslopp")["note"])


if __name__ == "__main__":
    unittest.main()
