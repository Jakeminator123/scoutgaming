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
     "blob": {"store": "croupier-media-private", "storeId": "store_prod", "region": "arn1", "size": 1283541464, "count": 1130, "projects": ["scoutgaming"],
              "files": 446, "folders": 12, "observedAt": "2026-11-04T03:30:00Z", "source": "vercel blob list",
              "objects": 1130, "bytes": 1283541464, "roles": {"game/runtime": {"objects": 2, "bytes": 30}, "dealers": {"objects": 310, "bytes": 600000000}, "old": {"objects": 1, "bytes": 1}, "<b>x</b>": {"objects": 1, "bytes": 1}},
              "dealers": {"kevin-v3": {"objects": 250, "bytes": 400000000}, "astrid": {"objects": 60, "bytes": 200000000}, "d" * 81: {"objects": 1, "bytes": 1}, "bad\n": {"objects": 1, "bytes": 1}},
              "outside": {"objects": 7, "bytes": 1000, "examples": ["old/x.bin", "has space.png"]}}},
    {"id": "preview", "label": "Preview", "branch": "preview", "vercel": {"project": "scoutgaming-preview"},
     "blob": {"store": "scoutgaming-preview-blob", "storeId": "store_x", "registryPaths": 2, "registryFound": 1}},
    {"id": "../evil", "branch": "x"}],
    "branches": [{"name": "preview", "owner": "miljöbranch", "environment": "preview"}],
    "stores": [{"id": "store_prod", "name": "croupier-media-private", "type": "blob", "region": "arn1", "size": 1283541464, "count": 1130, "projects": [{"projectId": "prj_1", "name": "scoutgaming"}], "environment": "production"},
               {"id": "store_x", "name": "scoutgaming-preview-blob", "type": "blob", "size": 486652760, "count": 266, "projects": [], "environment": "preview"},
               {"id": "store_neon", "name": "croupier-production", "type": "integration", "product": "neon", "projects": [{"projectId": "prj_1", "name": "scoutgaming"}], "environment": "production"},
               {"id": "store_old", "name": "gammalt-lager", "type": "blob", "region": "fra1", "size": 2048, "count": 3, "projects": [], "environment": None},
               {"id": "store_dev", "name": "scoutgaming-dev-blob", "type": "blob", "size": 999960, "count": 1, "projects": [], "environment": "dev"},
               {"id": "bad id", "name": "x", "type": "blob"}]}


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
        self.assertEqual(nodes["env:production:blob"]["place"], "croupier-media-private · 1,3 GB · 1130 objekt · 446 filer · 12 mappar")
        self.assertEqual(nodes["env:preview:blob"]["place"], "scoutgaming-preview-blob · 1 av 2 registersökvägar", "the check-environments register count")
        self.assertEqual(nodes["env:preview:neon"]["place"], "okänt · ingen uppgift i rapporten")
        # The Blob node carries the store list's size and project, then the roles in contract order, the dealers by size
        # and the objects outside the contract; only plain example paths are named.
        details = nodes["env:production:blob"]["details"]
        self.assertEqual(details[:5], [["store", "croupier-media-private"], ["storeId", "store_prod"], ["region", "arn1"], ["Storlek", "1,3 GB"], ["Objekt enligt lagerlistan", "1130"]])
        self.assertIn(["Kopplat projekt", "scoutgaming"], details)
        # The roles keep the report's order (the check sorts contract folders first); Atlas does not reorder them,
        # and a role or dealer name that is not a plain short folder name (markup, a newline, 81 characters) is left out.
        self.assertEqual([row for row in details if row[0].startswith("Roll ")], [["Roll game/runtime", "2 objekt · 30 byte"], ["Roll dealers", "310 objekt · 600,0 MB · 2 dealers"], ["Roll old", "1 objekt · 1 byte"]])
        self.assertEqual([row for row in details if row[0].startswith("Dealer ")], [["Dealer kevin-v3", "250 objekt · 400,0 MB"], ["Dealer astrid", "60 objekt · 200,0 MB"]])
        self.assertEqual(details[-1], ["Utanför croupier/media/", "7 objekt · 1,0 kB · t.ex. old/x.bin"])
        self.assertEqual(nodes["env:preview:blob"]["details"], [["store", "scoutgaming-preview-blob"], ["storeId", "store_x"], ["Registersökvägar", "1 av 2"]])
        # The team's stores: the integration row beside its environment's Neon node, an unknown blob store as its own
        # node in the Blob column below the environments, and a row with an unsafe id dropped.
        self.assertEqual([s["id"] for s in summary["stores"]], ["store_prod", "store_x", "store_neon", "store_old", "store_dev"])
        self.assertIn(["Vercel-integration", "croupier-production (neon)"], nodes["env:production:neon"]["details"])
        loose = nodes["store:store_old"]
        self.assertEqual((loose["label"], loose["place"], loose["col"], loose["row"]), ("Blob-lager utan miljö i manifestet", "gammalt-lager · 2,0 kB · 3 objekt · inget kopplat projekt", 4, 2))
        self.assertIn(["Miljö enligt manifestet", "ingen (okänt lager)"], loose["details"])
        # A store whose environment the report left out (a run with --environment) is not called unknown.
        dev = nodes["store:store_dev"]
        self.assertEqual((dev["label"], dev["row"]), ("Blob-lager för miljön dev (inte i rapporten)", 3))
        self.assertEqual(dev["place"], "scoutgaming-dev-blob · 1,0 MB · 1 objekt · inget kopplat projekt", "999 960 byte rounds up to the next unit")
        self.assertIn(["Miljö enligt manifestet", "dev"], dev["details"])
        self.assertNotIn("store:store_prod", nodes, "an owned store is shown on its environment's row only")
        self.assertIn("5 lager i Vercel-teamet enligt rapporten, varav 1 utan miljö i manifestet.", graph["note"])
        self.assertEqual(nodes["owner:jakob"]["row"], 4, "owners start below the environments and the loose stores")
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
