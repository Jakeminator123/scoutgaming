"""Small, isolated fixtures: no product data or network access."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from html.parser import HTMLParser
import importlib.util
import io
import json
import os
import posixpath
import re
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / "tools/system-map.py"
spec = importlib.util.spec_from_file_location("system_map", SCRIPT)
system_map = importlib.util.module_from_spec(spec)
spec.loader.exec_module(system_map)


class Elements(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.tags, self.text = [], []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def handle_data(self, data):
        self.text.append(data)


class Fixture(unittest.TestCase):
    def setUp(self):
        cache = SCRIPT.parent.parent / ".cache/system-map-tests"
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix="fixture-", dir=cache)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.command("init", "--quiet")
        for path in ["src/main.py", "src/extra.py", "apps/admin/[[...path]]/route.ts", "docs/with space.md"]:
            file = self.root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text("fixture\n", encoding="utf-8")
        self.write_table()
        self.write_relations({"version": 1, "graphs": []})
        self.command("add", ".")
        self.command("-c", "user.name=System Map Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "commit", "--quiet", "-m", "fixture")

    def command(self, *args):
        return subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True, text=True).stdout.strip()

    def write_table(self, code="[Koden](src/main.py)", name="Admin: välj bolag", data="Neon: utkast", checks="Behörighetsprov"):
        table = "| " + " | ".join(system_map.HEADERS) + " |\n| --- | --- | --- | --- |\n"
        source = f"# Fixture\n\n## Systemkarta: ansvar\n\n```text\nINTE EN TABELL\n```\n\n{table}| {name} | {code} | {data} | {checks} |\n\n## Annat\n[inte underlag](missing-outside-section)\n"
        (self.root / system_map.SOURCE).write_text(source, encoding="utf-8")

    def invoke(self, *args):
        out, error = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(error):
            status = system_map.main(list(args), root=self.root)
        return status, out.getvalue(), error.getvalue()

    def artifact_data(self):
        html = (self.root / ".cache/system-map/index.html").read_text(encoding="utf-8")
        return json.loads(html.split('<script id="atlas-data" type="application/json">', 1)[1].split('</script>', 1)[0])

    def write_relations(self, data):
        file = self.root / "tools/system-map/relations.json"
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(data), encoding="utf-8")

    def relation_fixture(self):
        return {"version": 1, "graphs": [{"id": "chain", "category": "code", "title": "Fixture chain", "nodes": [
            {"id": "a", "label": "Caller", "place": "Fixture", "col": 0, "row": 0},
            {"id": "b", "label": "Callee", "place": "Fixture", "col": 1, "row": 0}], "edges": [
            {"id": "a-b", "source": "a", "target": "b", "kind": "Anrop", "label": "Run", "explanation": "Fixture calls run.",
             "conditional": False, "evidence": [{"path": "apps/ui/main.mjs", "match": "run();"}]}]}]}


class OverviewMirrorTests(unittest.TestCase):
    def test_docs_readme_mirrors_the_start_view(self):
        """docs/README.md is the GitHub copy of overview.json: the same surfaces and the same links, in both directions."""
        repo = SCRIPT.parent.parent
        manifest = json.loads((repo / system_map.OVERVIEW).read_text(encoding="utf-8"))
        text = (repo / "docs/README.md").read_text(encoding="utf-8")
        section = text.split("## Översikt per yta", 1)[1].split("\n## ", 1)[0]
        rows = [line for line in section.splitlines() if line.startswith("| ") and not line.startswith("| Yta") and not line.startswith("| ---")]
        self.assertEqual([row.split("|")[1].strip() for row in rows], [area["label"] for area in manifest["areas"]])
        for row, area in zip(rows, manifest["areas"]):
            with self.subTest(area=area["id"]):
                linked = {posixpath.normpath(posixpath.join("docs", target.split("#", 1)[0])) for target in re.findall(r"\]\(([^)]+)\)", row)}
                expected = {link["path"] for link in area["links"]} - {"docs/README.md"}
                self.assertEqual(linked, expected)


class ReviewSummaryTests(unittest.TestCase):
    def source(self):
        return {"revision": "a" * 40, "generatedAt": "2026-11-03T00:00:00Z", "dirtyFiles": [], "sourceDirty": False,
                "stats": {"workingChanges": 0, "excluded": 0}, "mediaObservation": None,
                "catalogue": {"files": [{"id": "START-HERE.md", "analysis": "document", "status": "läst"},
                                         {"id": "src/code.mjs", "analysis": "code", "status": "läst"},
                                         {"id": "docs/data.sqlite", "analysis": "metadata", "status": "enbart metadata"}], "unknown": []},
                "organization": {"files": [{"id": "docs/data.sqlite", "status": "deviation"}]},
                "unknown": [{"source": "src/code.mjs", "line": 4, "reason": "dynamisk import"}],
                "issues": [{"graph": "code", "edge": "a-b", "path": "src/code.mjs", "reason": "ambiguous"}]}

    def test_review_summary_separates_anchor_failures_from_uncertainty_and_analysis_limits(self):
        data = self.source()
        result = system_map.review_summary(data, table_errors=["START-HERE.md:12: saknad referens"], strict_anchors=True)
        kinds = {item["kind"]: item for item in result["findings"]}
        self.assertEqual(result["schemaVersion"], 1)
        self.assertEqual(result["productStatus"], "unknown")
        self.assertEqual(result["counts"], {"map-error": 2, "review-needed": 2, "not-analyzed": 3})
        self.assertEqual(kinds["source-anchor"]["check"], "strict-anchors")
        for kind in ["code-reference", "placement-deviation"]:
            self.assertEqual(kinds[kind]["category"], "review-needed")
            self.assertEqual(kinds[kind]["check"], "none")
        self.assertIsNone(kinds["source-anchor"]["evidence"][0]["line"])
        self.assertEqual(kinds["code-reference"]["evidence"][0]["revision"], "a" * 40)
        private = system_map.review_summary(data, table_errors=["START-HERE.md:12: .env.private nekas"])
        self.assertNotIn(".env.private", json.dumps(private))
        data["generatedAt"] = "2026-11-04T00:00:00Z"
        later = system_map.review_summary(data, table_errors=["START-HERE.md:12: saknad referens"], strict_anchors=True)
        self.assertEqual([f["id"] for f in result["findings"]], [f["id"] for f in later["findings"]])

    def test_review_summary_missing_git_and_dirty_state_never_claim_exact_commit_evidence(self):
        for state in ("missing", "dirty", "private-change"):
            with self.subTest(state=state):
                data = self.source()
                if state == "missing":
                    del data["revision"], data["dirtyFiles"], data["stats"]["workingChanges"]
                else:
                    data["dirtyFiles"] = ["src/code.mjs" if state == "dirty" else ".env.private"]
                    data["stats"]["workingChanges"] = 1
                result = system_map.review_summary(data)
                self.assertEqual(result["source"]["workingTree"]["state"], "unknown" if state == "missing" else "dirty")
                self.assertTrue(all(p["revision"] is None for f in result["findings"] for p in f["evidence"]))
                self.assertNotIn(".env.private", json.dumps(result))
                self.assertEqual(result["productStatus"], "unknown")

    def test_review_summary_old_media_has_separate_date_and_no_current_runtime_or_test_claim(self):
        data = self.source()
        data["mediaObservation"] = {"observedAt": "2026-01-01T00:00:00Z", "environment": "fixture"}
        result = system_map.review_summary(data)
        media = result["source"]["media"]
        self.assertEqual(media["observedAt"], "2026-01-01T00:00:00Z")
        self.assertGreater(media["ageSecondsAtGeneration"], 300 * 86400)
        self.assertFalse(media["runtimeObserved"])
        self.assertFalse(result["source"]["atomicSnapshot"])
        self.assertEqual(result["testResults"], "not-collected")
        self.assertEqual(result["runtimeEvidence"], "not-collected")
        self.assertEqual(next(f for f in result["findings"] if f["kind"] == "media-observation")["category"], "review-needed")


class SystemMapTests(Fixture):
    def test_missing_git_cannot_refresh_an_old_review_snapshot(self):
        self.assertEqual(self.invoke()[0], 0)
        report = self.root / ".cache/system-map/report.json"
        original = report.read_bytes()
        with patch.object(system_map, "git", side_effect=ValueError("Git kan inte läsas")):
            status, _, error = self.invoke("--strict-anchors")
        self.assertEqual(status, 2)
        self.assertIn("Ingen karta skrevs", error)
        self.assertEqual(report.read_bytes(), original)

    def test_review_summary_in_generated_html_matches_report_and_supports_filters_and_evidence(self):
        self.write_table(code="[Koden](missing.py)")
        self.assertEqual(self.invoke("--strict-anchors")[0], 1)
        data = self.artifact_data()
        report = json.loads((self.root / ".cache/system-map/report.json").read_text(encoding="utf-8"))
        self.assertEqual(data["reviewSummary"], report["reviewSummary"])
        result = subprocess.run(["node", str(Path(__file__).with_name("fixtures") / "ui.cjs"),
                                 str(self.root / ".cache/system-map/index.html"), "--review"],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_start_view_links_are_checked_against_git_and_shown_first(self):
        overview = self.root / system_map.OVERVIEW
        links = [{"label": "Koden", "path": "src/main.py"}, {"label": "Mappen", "path": "src"}, {"label": "Borta", "path": "docs/gone.md"},
                 {"label": "Ankare", "path": "src/main.py#x"}]
        overview.write_text(json.dumps({"schemaVersion": 1, "title": "Börja här", "intro": "Fixture", "areas": [
            {"id": "spelet", "label": "Spelet", "summary": "Regler", "links": links},
            {"id": "igen", "label": "Igen", "summary": "Samma länk två gånger", "links": [links[2]]}]}), encoding="utf-8")
        status, _, error = self.invoke()
        self.assertEqual(status, 2, "an untracked overview.json is refused like an untracked START-HERE")
        self.assertIn("overview.json", error)
        self.command("add", ".")
        self.command("-c", "user.name=System Map Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "commit", "--quiet", "-m", "overview")
        status, _, error = self.invoke()
        self.assertEqual(status, 1)
        self.assertEqual(error.count("docs/gone.md"), 1, "one error per path, not per occurrence")
        self.assertIn("Saknas i Git-revisionen", error)
        self.assertIn("Osäker/otydlig referens", error)
        data = self.artifact_data()
        start, revision = data["start"], self.command("rev-parse", "HEAD")
        self.assertEqual([link["status"] for link in start["areas"][0]["links"]], ["ok", "ok", "missing", "missing"])
        self.assertTrue(start["areas"][0]["links"][0]["url"].endswith(f"/blob/{revision}/src/main.py"))
        self.assertFalse(start["dirty"])
        findings = [f for f in data["reviewSummary"]["findings"] if f["kind"] == "start-reference"]
        self.assertEqual(sorted(f["detail"] for f in findings), sorted(["Saknas i Git-revisionen", start["areas"][0]["links"][3]["reason"]]))
        result = subprocess.run(["node", str(Path(__file__).with_name("fixtures") / "ui.cjs"),
                                 str(self.root / ".cache/system-map/index.html"), "--start"],
                                capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        for broken in ({"schemaVersion": 2, "areas": []}, {"schemaVersion": 1, "areas": [{"id": "a", "label": "A", "summary": "", "links": []}]}):
            with self.subTest(broken=broken):
                overview.write_text(json.dumps(broken), encoding="utf-8")
                status, _, error = self.invoke()
                self.assertEqual(status, 2)
                self.assertIn("overview.json", error)

    def test_open_uses_new_output_and_preserves_reference_error_status(self):
        for broken, expected in [(False, 0), (True, 1)]:
            with self.subTest(broken=broken):
                self.write_table(code="[Koden](missing.py)" if broken else "[Koden](src/main.py)")
                output = self.root / ".cache/atlas with space/index.html"
                def open_generated(url, *, new):
                    self.assertEqual(url, output.as_uri())
                    self.assertTrue(output.is_file())
                    self.assertEqual(new, 2)
                    return True
                with patch.object(system_map.webbrowser, "open", side_effect=open_generated) as browser:
                    status, _, _ = self.invoke("--open", "--output", ".cache/atlas with space/index.html")
                self.assertEqual(status, expected)
                browser.assert_called_once()

    def test_open_does_not_open_old_map_after_invalid_input(self):
        self.assertEqual(self.invoke()[0], 0)
        with patch.object(system_map.webbrowser, "open") as browser:
            status, _, _ = self.invoke("--open", "--environment", "preview")
        self.assertEqual(status, 2)
        browser.assert_not_called()

    def test_browser_failure_keeps_generated_map_and_reports_manual_open(self):
        for result in [False, OSError("No browser")]:
            with self.subTest(result=result):
                with patch.object(system_map.webbrowser, "open", side_effect=[result]):
                    status, _, error = self.invoke("--open")
                self.assertEqual(status, 0)
                self.assertTrue((self.root / ".cache/system-map/index.html").is_file())
                self.assertIn("Öppna kartan själv", error)

    def test_missing_relations_manifest_fails_without_replacing_previous_artifact(self):
        self.assertEqual(self.invoke()[0], 0)
        artifact = self.root / ".cache/system-map/index.html"
        original = artifact.read_bytes()
        (self.root / "tools/system-map/relations.json").unlink()
        for args in [(), ("--strict-anchors",)]:
            status, _, error = self.invoke(*args)
            self.assertEqual(status, 2)
            self.assertIn("relations.json saknas", error)
            self.assertIn("Ingen karta skrevs", error)
            self.assertEqual(artifact.read_bytes(), original)

    def test_invalid_relation_schema_returns_input_error_without_a_new_artifact(self):
        base = self.relation_fixture()
        cases = [(None, "rot"), ({}, "version"), ({"version": 1}, "graphs"), ({"version": 1, "graphs": {}}, "graphs")]
        edits = [(("version",), 2), (("graphs", 0), None), (("graphs", 0, "title"), ""),
                 (("graphs", 0, "nodes"), {}), (("graphs", 0, "nodes", 0, "col"), False),
                 (("graphs", 0, "nodes", 1, "id"), "a"), (("graphs", 0, "edges"), None),
                 (("graphs", 0, "edges", 0, "source"), "unknown"), (("graphs", 0, "edges", 0, "conditional"), "false"),
                 (("graphs", 0, "edges", 0, "evidence"), []), (("graphs", 0, "edges", 0, "evidence"), None),
                 (("graphs", 0, "edges", 0, "evidence", 0), {}),
                 (("graphs", 0, "edges", 0, "evidence", 0, "path"), "../outside.mjs"),
                 (("graphs", 0, "edges", 0, "evidence", 0, "match"), ""),
                 (("graphs", 0, "edges", 0, "evidence", 0, "match"), ["run();"])]
        for path, value in edits:
            data = deepcopy(base)
            target = data
            for key in path[:-1]:
                target = target[key]
            target[path[-1]] = value
            cases.append((data, str(path[-1]) if isinstance(path[-1], str) else "[0]"))
        for data, location in cases:
            with self.subTest(location=location, data=data):
                self.write_relations(data)
                for args in [(), ("--strict-anchors",)]:
                    status, _, error = self.invoke(*args)
                    self.assertEqual(status, 2)
                    self.assertIn("relations.json:", error)
                    self.assertIn(location, error)
                    self.assertIn("Ingen karta skrevs", error)
                    self.assertFalse((self.root / ".cache/system-map/index.html").exists())
        for args in [(), ("--strict-anchors",)]:
            (self.root / "tools/system-map/relations.json").write_text('{"version":', encoding="utf-8")
            self.assertEqual(self.invoke(*args)[0], 2)
            self.assertFalse((self.root / ".cache/system-map/index.html").exists())

    def test_real_git_files_directories_literal_brackets_and_encoded_spaces(self):
        self.write_table(code="[Fil](src/main.py), [mapp](src), [route](apps/admin/[[...path]]/route.ts), [guide](docs/with%20space.md)")
        html, errors, warnings = system_map.render(self.root)
        self.assertEqual((errors, warnings), ([], []))
        parsed = Elements(html)
        links = [attrs["href"] for tag, attrs in parsed.tags if tag == "a"]
        self.assertIn((self.root / "apps/admin/[[...path]]/route.ts").as_uri(), links)
        self.assertIn((self.root / "docs/with space.md").as_uri(), links)
        self.assertIn(self.command("rev-parse", "HEAD"), "".join(parsed.text))
        self.assertIn("Arbetskopian av källan är ändrad", html)
        self.assertNotIn("missing-outside-section", html)

    def test_default_artifact_and_unchanged_source_revision(self):
        status, out, error = self.invoke()
        self.assertEqual(status, 0, error)
        artifact = self.root / ".cache/system-map/index.html"
        self.assertTrue(artifact.is_file())
        self.assertIn(str(artifact), out)
        self.assertIn("Källan motsvarar Git-revisionen", artifact.read_text(encoding="utf-8"))

    def test_missing_untracked_and_locally_deleted_references_fail_clearly(self):
        (self.root / "untracked.py").write_text("fixture", encoding="utf-8")
        (self.root / "src/extra.py").unlink()
        self.write_table(code="[Saknad](missing.py), [Ej spårad](untracked.py), [Borttagen](src/extra.py)")
        status, _, error = self.invoke()
        self.assertEqual(status, 1)
        self.assertIn("missing.py — Saknas i Git-revisionen", error)
        self.assertIn("untracked.py — Saknas i Git-revisionen", error)
        self.assertIn("src/extra.py — Git-spårad men saknas lokalt", error)
        parsed = Elements((self.root / ".cache/system-map/index.html").read_text(encoding="utf-8"))
        self.assertFalse(any(tag == "a" and "ref" in attrs.get("class", "") for tag, attrs in parsed.tags))

    def test_unsafe_references_are_not_clickable(self):
        for target in ["javascript:alert", "https://example.invalid/file", "../outside", "/absolute", "%2e%2e/outside", ".env.local", "src/main.py?x=1", "src/main.py#L3",
                       "random-stuff-jakob/jakob-docs/arkiv/private.md", "docs/arkiv/private.md"]:
            with self.subTest(target=target):
                self.write_table(code=f"[Osäker]({target})")
                html, errors, _ = system_map.render(self.root)
                self.assertEqual(len(errors), 1)
                self.assertFalse(any(tag == "a" and "ref" in attrs.get("class", "") for tag, attrs in Elements(html).tags))

    def test_html_is_escaped_and_source_cannot_expand_template_markers(self):
        text = '<img src=x onerror="alert(1)"> & @@CARDS@@'
        self.write_table(code='[<svg onload="alert">](src/main.py)', name="Admin: " + text, data="`</script><script>alert(1)</script>`")
        html, errors, _ = system_map.render(self.root)
        parsed = Elements(html)
        self.assertEqual(errors, [])
        self.assertFalse(any(tag == "img" or "onload" in attrs or "onerror" in attrs for tag, attrs in parsed.tags))
        self.assertEqual(sum(tag == "script" and attrs.get("type") != "application/json" for tag, attrs in parsed.tags), 1)
        self.assertIn(text, "".join(parsed.text))
        self.assertIn("</script><script>alert(1)</script>", "".join(parsed.text))

    def test_unlinked_code_is_explicitly_unverified(self):
        self.write_table(code="`main.py` under `src`")
        html, errors, warnings = system_map.render(self.root)
        self.assertEqual(errors, [])
        self.assertEqual(len(warnings), 1)
        self.assertIn("Olänkad kodtext är inte filverifierad", html)

    def test_bad_table_or_partial_markdown_link_returns_input_error(self):
        for change in [lambda text: text.replace("Data och drift", "Fel rubrik"), lambda text: text.replace("| Neon: utkast |", "| |"), lambda text: text.replace("(src/main.py)", "(src/main.py")]:
            self.write_table()
            path = self.root / system_map.SOURCE
            path.write_text(change(path.read_text(encoding="utf-8")), encoding="utf-8")
            status, _, error = self.invoke()
            self.assertEqual(status, 2)
            self.assertIn("Ingen karta skrevs", error)
            self.assertFalse((self.root / ".cache/system-map/index.html").exists())

    def test_output_cannot_overwrite_product_files(self):
        original = (self.root / "src/main.py").read_bytes()
        for output in ["src/main.py", "apps/index.html", "../outside.html", ".cache/../index.html"]:
            status, _, error = self.invoke("--output", output)
            self.assertEqual(status, 2)
            self.assertIn("Utdata måste", error)
        self.assertEqual((self.root / "src/main.py").read_bytes(), original)


graph_spec = importlib.util.spec_from_file_location("system_map_graph", SCRIPT.parent / "system-map/graph.py")
graph = importlib.util.module_from_spec(graph_spec)
graph_spec.loader.exec_module(graph)


class GraphTests(Fixture):
    def add(self, files):
        for path, text in files.items():
            file = self.root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
        self.command("add", "--", *files)

    def build(self):
        return graph.build_graph(self.root, self.command("rev-parse", "HEAD"), self.root / "tools/system-map/relations.json")

    def test_control_references_preserve_evidence_and_private_boundaries(self):
        self.add({"AGENTS.md": "See `tools/ci-changes.mjs` and `.githooks/pre-commit-full`.\n",
                  ".github/workflows/ci.yml": "run: node tools/ci-changes.mjs\n# node tools/hidden.mjs\n",
                  ".githooks/pre-commit-full": "# registry\n",
                  ".cursor/rules/repo.mdc": "Read `AGENTS.md`.\n",
                  "GEMINI.md": "Read `AGENTS.md`.\n",
                  ".windsurf/rules/scoutgaming.md": "Read `AGENTS.md`.\n",
                  ".ignore": "tools/hidden.mjs\n",
                  ".cursorignore": ".env*\n!.env.example\n/private/\n",
                  ".codex/config.toml": 'secret = "PRIVATE_CODEX_BYTES"\n',
                  ".claude/settings.json": '{"secret":"PRIVATE_CLAUDE_BYTES"}',
                  "tools/ci-changes.mjs": "export const run = 1;\n",
                  "tools/hidden.mjs": "IGNORED_PRIVATE_BYTES\n"})
        data = self.build()
        controls = data["controls"]
        self.assertIn("AGENTS.md", {f["id"] for f in controls["files"]})
        for path in ["GEMINI.md", ".windsurf/rules/scoutgaming.md"]:
            self.assertEqual(next(f for f in controls["files"] if f["id"] == path)["category"], "Agentregler")
            self.assertIn((path, "AGENTS.md"), {(e["source"], e["target"]) for e in controls["edges"]})
        self.assertIn((".github/workflows/ci.yml", "tools/ci-changes.mjs", 1),
                      {(e["source"], e["target"], e["line"]) for e in controls["edges"]})
        self.assertIn(("AGENTS.md", ".githooks/pre-commit-full"), {(e["source"], e["target"]) for e in controls["edges"]})
        rules = next(f for f in controls["files"] if f["id"] == ".cursorignore")
        self.assertEqual([p["pattern"] for p in rules["patterns"]], [".env*", "!.env.example", "/private/"])
        self.assertTrue(rules["proof"]["dirty"])
        self.assertIsNone(rules["proof"]["url"])
        encoded = json.dumps(data)
        for marker in ["PRIVATE_CODEX_BYTES", "PRIVATE_CLAUDE_BYTES", "IGNORED_PRIVATE_BYTES", ".codex/config.toml"]:
            self.assertNotIn(marker, encoded)
        self.assertFalse(any(e["target"] == "tools/hidden.mjs" for e in controls["edges"]))

    def test_registry_commands_require_known_runner_and_exact_safe_matching(self):
        runner = 'run_check "$selected" "$name" "$seconds" node --test --test-concurrency=4 --test-reporter=spec "$@"\n'
        self.add({".githooks/pre-commit-full": runner +
                  'run_node_tests studio ui "apps/ui/test/**/*.test.mjs"\n'
                  'run_check access standalone 180 node test/standalone.mjs\n'
                  'run_check contracts map 90 python -m unittest discover -s test/system-map -v\n'
                  'run_check contracts tool 60 node tools/check.mjs\n'
                  'run_node_tests bad unsafe "test/$(oops).mjs"\n',
                  "apps/ui/test/a.test.mjs": "export {};\n", "apps/ui/test/nested/b.test.mjs": "export {};\n",
                  "test/standalone.mjs": "export {};\n", "test/unregistered.mjs": "export {};\n",
                  "test/system-map/test_fixture.py": "pass\n", "test/system-map/helper.py": "pass\n",
                  "tools/check.mjs": "export {};\n"})
        commands = self.build()["controls"]["commands"]
        self.assertEqual({c["path"] for c in commands}, {"apps/ui/test/a.test.mjs", "apps/ui/test/nested/b.test.mjs", "test/standalone.mjs", "test/system-map/test_fixture.py"})
        direct = next(c for c in commands if c["path"] == "apps/ui/test/a.test.mjs")
        self.assertEqual(direct["command"], 'node --test --test-concurrency=2 --test-reporter=spec "apps/ui/test/a.test.mjs"')
        self.assertEqual(direct["proof"]["line"], 2)
        self.assertEqual(direct["runnerProof"]["line"], 1)
        self.assertEqual(direct["suiteCommand"], "sh .githooks/pre-commit-full studio")
        self.assertEqual(next(c for c in commands if c["path"] == "test/standalone.mjs")["command"], 'node "test/standalone.mjs"')
        (self.root / ".githooks/pre-commit-full").write_text('run_node_tests studio ui "apps/ui/test/**/*.test.mjs"\n', encoding="utf-8")
        self.assertEqual(self.build()["controls"]["commands"], [])

    def test_semantic_control_anchors_use_actual_ci_and_hook_lines(self):
        self.add({".github/workflows/ci.yml": "run: sh .githooks/pre-commit-full contracts\n",
                  ".githooks/pre-commit-full": "run_check contracts map 60 python tools/system-map.py\n"})
        relations = self.relation_fixture()
        relations["graphs"][0]["edges"][0]["evidence"] = [
            {"path": ".github/workflows/ci.yml", "match": "run: sh .githooks/pre-commit-full contracts"},
            {"path": ".githooks/pre-commit-full", "match": "run_check contracts map 60 python tools/system-map.py"}]
        self.write_relations(relations)
        self.assertEqual(self.invoke("--strict-anchors")[0], 0)
        edge = self.artifact_data()["graphs"][0]["edges"][0]
        self.assertEqual(edge["status"], "anchored")
        self.assertEqual([p["line"] for p in edge["evidence"]], [1, 1])
        (self.root / ".github/workflows/ci.yml").write_text("changed\n", encoding="utf-8")
        self.assertEqual(self.invoke("--strict-anchors")[0], 1)

    def test_harness_tests_never_offer_plain_node_or_hook_commands(self):
        self.add({".githooks/pre-commit-full":
                  'run_check "$selected" "$name" "$seconds" node --test --test-concurrency=4 --test-reporter=spec "$@"\n'
                  'run_node_tests engine http test/engine.mjs\n'
                  'run_node_tests presentation browser test/browser.mjs test/plain.mjs\n',
                  "test/engine.mjs": "export {};\n",
                  "test/browser.mjs": "const driver = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;\n",
                  "test/plain.mjs": "export {};\n",
                  ".github/workflows/ci.yml": "run: node tools/run-engine-qa.mjs --postgres-bin /isolated/bin\n"
                  'CROUPIER_BROWSER_FIXTURE_MODULE="$driver/index.mjs" \\\n'})
        commands = {c["path"]: c for c in self.build()["controls"]["commands"]}
        for path in ["test/engine.mjs", "test/browser.mjs"]:
            self.assertIsNone(commands[path]["command"])
            self.assertIsNone(commands[path]["suiteCommand"])
            self.assertTrue(commands[path]["requirements"])
            self.assertTrue(any(p["path"] == ".github/workflows/ci.yml" for p in commands[path]["requirements"][0]["evidence"]))
        self.assertIn("--test-concurrency=2", commands["test/plain.mjs"]["command"])
        self.assertEqual(commands["test/plain.mjs"]["requirements"], [])

    def test_environment_platform_and_transitive_skip_guards_withhold_commands(self):
        self.add({".githooks/pre-commit-full":
                  'run_check "$selected" "$name" "$seconds" node --test --test-concurrency=4 --test-reporter=spec "$@"\n'
                  'run_node_tests database isolated test/postgres.mjs test/container.mjs test/indirect.mjs test/plain.mjs\n',
                  "test/postgres.mjs": "const config = process.env.CROUPIER_POSTGRES_QA_CONFIG;\ntest('db', {skip: !config}, run);\n",
                  "test/container.mjs": "test('container', {skip: process.platform !== 'linux'}, run);\n",
                  "test/indirect.mjs": "import './helpers/guard.mjs';\n",
                  "test/helpers/guard.mjs": "import '../indirect.mjs';\nexport function guard(t) { if (!process.env.SYNTHETIC_QA) t.skip('fixture prerequisite'); }\n",
                  "test/plain.mjs": "// test.skip('comment');\nconst text = 'skip: process.platform';\nexport {};\n"})
        commands = {c["path"]: c for c in self.build()["controls"]["commands"]}
        for path in ["test/postgres.mjs", "test/container.mjs", "test/indirect.mjs"]:
            self.assertIsNone(commands[path]["command"])
            self.assertIsNone(commands[path]["suiteCommand"])
            self.assertTrue(commands[path]["requirements"])
        self.assertIn("CROUPIER_POSTGRES_QA_CONFIG", commands["test/postgres.mjs"]["requirements"][0]["reason"])
        self.assertIn("process.platform", commands["test/container.mjs"]["requirements"][0]["reason"])
        proofs = commands["test/indirect.mjs"]["requirements"][0]["evidence"]
        self.assertTrue(any(p["path"] == "test/helpers/guard.mjs" and p["line"] == 2 for p in proofs))
        self.assertTrue(any(p["path"] == "test/indirect.mjs" and p["line"] == 1 for p in proofs))
        self.assertIsNotNone(commands["test/plain.mjs"]["command"])
        self.assertIsNone(commands["test/plain.mjs"]["suiteCommand"])
        self.assertTrue(commands["test/plain.mjs"]["suiteRequirement"])

    def test_parser_ignores_comments_strings_regex_and_nested_templates(self):
        source = r'''
// import './not-comment.mjs';
/* require('./not-comment2.mjs') */
const note = "import './not-string.mjs'";
const template = `outer ${`inner ${import('./not-template.mjs')}`} import('./not-template2.mjs')`;
const regex = /import\(['"]\.\/not-regex.mjs['"]\)/g;
if (ready) /require\('\.\/not-regex2.mjs'\)/.test(text);
obj.require('./not-method.mjs'); obj.import('./not-method2.mjs');
import item, {
  other as renamed
} from './real.mjs';
export { item } from "./export.mjs";
import type { Type } from './type.js';
import './side.mjs';
const c = require('./require.cjs');
await import('./dynamic.mjs', {with: {type: 'json'}});
await import('./prefix-' + choice);
await import(`./${choice}.mjs`);
'''
        refs = graph.references(source)
        self.assertEqual([r["specifier"] for r in refs], ["./real.mjs", "./export.mjs", "./type.js", "./side.mjs", "./require.cjs", "./dynamic.mjs", None, None])
        self.assertEqual([r["mode"] for r in refs], ["import", "export", "type", "import", "require", "dynamic", "dynamic", "dynamic"])
        self.assertEqual(refs[0]["line"], source[:source.index("import item")].count("\n") + 1)

    def test_regex_expression_positions_do_not_create_false_references(self):
        for expression in ["ready ? /require('fake')/ : /import('fake')/", "ready ?? /require('fake')/",
                           "ready && /require('fake')/", "ready |= /require('fake')/", "ready !== /require('fake')/",
                           "ready + /require('fake')/", "ready / /require('fake')/", "typeof /require('fake')/",
                           "void /require('fake')/", "await /require('fake')/", "[.../require('fake')/.source]"]:
            with self.subTest(expression=expression):
                refs = graph.references(f"const pattern = {expression};\nrequire('./real.cjs');")
                self.assertEqual(refs, [{"line": 2, "mode": "require", "specifier": "./real.cjs"}])
        self.assertEqual(graph.references("function f() { throw /require('fake')/; }"), [])

    def test_division_after_values_and_postfix_operators_keeps_real_references(self):
        for value in ["ready++", "ready--", "'return'", "'='", "obj.return", "obj.if(ready)", "(ready)", "/ready/"]:
            with self.subTest(value=value):
                self.assertEqual([r["specifier"] for r in graph.references(f"const n = {value} / require('./real.cjs') / 2;")], ["./real.cjs"])
        self.assertEqual([r["specifier"] for r in graph.references("if (ready) 'value' / require('./real.cjs');")], ["./real.cjs"])

    def test_resolves_relative_alias_workspace_and_test_references_without_inventing_targets(self):
        self.add({"apps/ui/tsconfig.json": json.dumps({"compilerOptions": {"paths": {"@/*": ["./*"]}}}),
                  "apps/ui/main.ts": "import './local.js';\nimport '@/local';\nexport { value } from '@fixture/shared';\nimport thing from './missing.mjs';\nimport unknown from '@/missing';\nimport('https://secret.invalid/?token=PRIVATE');\nimport('./'+choice);\nimport fs from 'node:fs';",
                  "apps/ui/local.ts": "export const value=1;",
                  "packages/shared/package.json": json.dumps({"name": "@fixture/shared", "exports": "./entry.mjs"}),
                  "packages/shared/entry.mjs": "export const value=1;",
                  "test/behavior.mjs": "import '../apps/ui/local.ts';"})
        data = self.build()
        refs = [e for e in data["edges"] if e["source"] == "apps/ui/main.ts"]
        self.assertEqual([e["target"] for e in refs], ["apps/ui/local.ts", "apps/ui/local.ts", "packages/shared/entry.mjs"])
        self.assertEqual(data["edges"][-1]["type"], "test")
        self.assertEqual(data["stats"]["unknown"], 4)
        self.assertEqual(data["stats"]["external"], 1)
        self.assertNotIn("PRIVATE", json.dumps(data))
        self.assertNotIn("secret.invalid", json.dumps(data))
        self.assertTrue(next(n for n in data["nodes"] if n["id"] == "apps/ui/main.ts")["dirty"])

    def test_ignored_import_targets_keep_nodes_and_edges_without_content_reads(self):
        hidden = {"apps/ui/manifest.json": '{"secret":"PRIVATE_RESOURCE_BYTES"}',
                  "apps/ui/hidden.mjs": "import './SENSITIVE.mjs';",
                  "apps/ui/tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./*"]}}}',
                  "packages/hidden/package.json": '{"name":"@private/package"}',
                  "GEMINI.md": "PRIVATE_RULE_BYTES"}
        self.add({**hidden, ".ignore": "\n".join('/' + path for path in hidden) + "\n",
                  "apps/ui/main.mjs": "import value from './manifest.json' with {type:'json'};\nimport './hidden.mjs';\nimport '@/manifest.json';"})
        read_text = Path.read_text
        def checked_read(path, *args, **kwargs):
            self.assertNotIn(path, {self.root / name for name in hidden}, "filtered content must never be read")
            return read_text(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked_read):
            status, _, error = self.invoke()
        self.assertEqual(status, 0, error)
        data = self.artifact_data()
        for path in ["apps/ui/manifest.json", "apps/ui/hidden.mjs"]:
            node = next(n for n in data["nodes"] if n["id"] == path)
            self.assertEqual(node["analysis"], "metadata")
            self.assertIn(".ignore", node["status"])
            self.assertIsNone(node["lines"])
        self.assertEqual([(e["source"], e["target"], e["line"]) for e in data["edges"]],
                         [("apps/ui/main.mjs", "apps/ui/manifest.json", 1), ("apps/ui/main.mjs", "apps/ui/hidden.mjs", 2)])
        self.assertEqual(data["unknown"][0]["reason"], "olöst alias")
        self.assertNotIn("GEMINI.md", {f["id"] for f in data["controls"]["files"]})
        for marker in ["PRIVATE_RESOURCE_BYTES", "PRIVATE_RULE_BYTES", "SENSITIVE.mjs", "@private/package"]:
            self.assertNotIn(marker, json.dumps(data))

    def test_type_references_resolve_tracked_declarations_and_preserve_import_mode(self):
        self.add({"apps/ui/tsconfig.json": json.dumps({"compilerOptions": {"paths": {"@/*": ["./*"]}}}),
                  "apps/ui/main.ts": "import type { Value } from './contract.mjs';\nexport type { Value } from './contract.mjs';\nimport type { Value as Alias } from '@/contract.mjs';\nimport './runtime.mjs';",
                  "apps/ui/contract.d.mts": "export interface Value { value: string }",
                  "apps/ui/runtime.mjs": "export const value = 1;"})
        data = self.build()
        refs = [e for e in data["edges"] if e["source"] == "apps/ui/main.ts"]
        self.assertEqual([(e["target"], e["mode"]) for e in refs],
                         [("apps/ui/contract.d.mts", "type")] * 3 + [("apps/ui/runtime.mjs", "import")])
        self.assertEqual(data["unknown"], [])

    def test_type_references_never_supply_declarations_to_executable_imports(self):
        self.add({"apps/ui/main.mjs": "import { Value } from './contract.mjs';\nimport './contract.mjs';\nexport { Value } from './contract.mjs';\nrequire('./contract.mjs');\nimport('./contract.mjs');\nimport type from './contract.mjs';\nimport type, { Value } from './contract.mjs';",
                  "apps/ui/contract.d.mts": "export interface Value { value: string }"})
        data = self.build()
        self.assertEqual(data["edges"], [])
        self.assertEqual([u["mode"] for u in data["unknown"]], ["import", "import", "export", "require", "dynamic", "import", "import"])
        self.assertTrue(all(u["reason"] == "olöst lokal referens" for u in data["unknown"]))

    def test_type_references_reject_explicit_executable_declaration_targets(self):
        self.add({"apps/ui/main.ts": "import './contract.d.mts';\nexport { Value } from './contract.d.mts';\nrequire('./contract.d.mts');\nimport('./contract.d.mts');\nimport type { Value } from './contract.d.mts';",
                  "apps/ui/contract.d.mts": "export interface Value { value: string }"})
        data = self.build()
        self.assertEqual([(e["line"], e["mode"]) for e in data["edges"]], [(5, "type")])
        self.assertEqual([u["line"] for u in data["unknown"]], [1, 2, 3, 4])

    def test_type_references_keep_private_and_untracked_declarations_hidden(self):
        self.add({".gitignore": "/apps/ui/private/\n",
                  "apps/ui/main.ts": "import type { Value } from './private/contract.mjs';\nimport type { Value as Other } from './untracked.mjs';\nimport type { Value as Secret } from './.env.mjs';"})
        hidden = ["apps/ui/private/contract.d.mts", "apps/ui/untracked.d.mts", "apps/ui/.env.d.mts"]
        for path in hidden:
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("PRIVATE_DECLARATION_CONTENT", encoding="utf-8")
        self.command("add", "-f", "--", hidden[0], hidden[2])
        read_text = Path.read_text
        def checked_read(path, *args, **kwargs):
            self.assertNotIn(path, {self.root / name for name in hidden}, "declaration content must stay private")
            return read_text(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked_read):
            data = self.build()
        self.assertEqual(data["edges"], [])
        self.assertEqual(len(data["unknown"]), 3)
        for marker in [*hidden, "PRIVATE_DECLARATION_CONTENT"]:
            self.assertNotIn(marker, json.dumps(data))

    def test_type_references_mark_generated_targets_unanalyzed_without_reading_them(self):
        self.add({"apps/ui/next-env.d.ts": "import './.next/types/routes.d.ts';\nimport './.next/types/absent.d.ts';"})
        generated = self.root / "apps/ui/.next/types/routes.d.ts"
        generated.parent.mkdir(parents=True, exist_ok=True)
        generated.write_text("GENERATED_CONTENT_MUST_NOT_BE_READ", encoding="utf-8")
        self.command("add", "-f", "--", "apps/ui/.next/types/routes.d.ts")
        read_text = Path.read_text
        def checked_read(path, *args, **kwargs):
            self.assertNotEqual(path, generated, "even tracked generated content must not be read")
            return read_text(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked_read):
            self.assertEqual(self.invoke("--strict-anchors")[0], 0)
        data = self.artifact_data()
        self.assertEqual(data["edges"], [])
        self.assertEqual([(u["boundary"], u["availability"]) for u in data["unknown"]],
                         [("generated-output", "unknown")] * 2)
        findings = [f for f in data["reviewSummary"]["findings"] if f["kind"] == "code-reference"]
        self.assertEqual([f["category"] for f in findings], ["not-analyzed"] * 2)
        self.assertEqual(data["reviewSummary"]["productStatus"], "unknown")
        self.assertNotIn("GENERATED_CONTENT_MUST_NOT_BE_READ", json.dumps(data))
        self.assertNotIn("apps/ui/.next/types/routes.d.ts", json.dumps(data))
        report = json.loads((self.root / ".cache/system-map/report.json").read_text(encoding="utf-8"))
        self.assertEqual(data["reviewSummary"], report["reviewSummary"])

    def test_type_references_mark_dependency_targets_unanalyzed_without_reading_them(self):
        self.add({"apps/ui/main.mjs": "import './node_modules/example/index.mjs';\nimport './node_modules/absent/index.mjs';"})
        dependency = self.root / "apps/ui/node_modules/example/index.mjs"
        dependency.parent.mkdir(parents=True, exist_ok=True)
        dependency.write_text("INSTALLED_CONTENT_MUST_NOT_BE_READ", encoding="utf-8")
        self.command("add", "-f", "--", "apps/ui/node_modules/example/index.mjs")
        read_text = Path.read_text
        def checked_read(path, *args, **kwargs):
            self.assertNotEqual(path, dependency, "dependency content must not be read")
            return read_text(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked_read):
            self.assertEqual(self.invoke("--strict-anchors")[0], 0)
        data = self.artifact_data()
        self.assertEqual(data["edges"], [])
        self.assertEqual([(u["boundary"], u["availability"]) for u in data["unknown"]],
                         [("installed-dependency", "unknown")] * 2)
        findings = [f for f in data["reviewSummary"]["findings"] if f["kind"] == "code-reference"]
        self.assertEqual([f["category"] for f in findings], ["not-analyzed"] * 2)
        self.assertNotIn("INSTALLED_CONTENT_MUST_NOT_BE_READ", json.dumps(data))
        self.assertNotIn("apps/ui/node_modules/example/index.mjs", json.dumps(data))

    def test_type_references_keep_ordinary_missing_sources_for_review(self):
        self.add({"apps/ui/main.mjs": "import './missing.mjs';\nimport './.next/../missing.mjs';\nimport './node_modules-helper.mjs';"})
        self.assertEqual(self.invoke("--strict-anchors")[0], 0)
        data = self.artifact_data()
        self.assertEqual(len(data["unknown"]), 3)
        self.assertTrue(all(u["reason"] == "olöst lokal referens" and "boundary" not in u for u in data["unknown"]))
        findings = [f for f in data["reviewSummary"]["findings"] if f["kind"] == "code-reference"]
        self.assertEqual([f["category"] for f in findings], ["review-needed"] * 3)
        self.assertEqual(data["reviewSummary"]["productStatus"], "unknown")

    def test_content_filters_keep_metadata_but_private_and_untracked_paths_stay_hidden(self):
        self.add({".ignore": "/apps/private/\n", ".gitignore": "/apps/ignored/\n",
                  "apps/private/secret.mjs": "import './SENSITIVE.mjs';",
                  "apps/ui/main.mjs": "import './visible.mjs';\nimport '../ignored/secret.mjs';\nimport '../../random-stuff-jakob/jakob-docs/arkiv/private.mjs';",
                  "apps/ui/visible.mjs": "export const visible=1;",
                  "apps/ui/large.mjs": "x" * (graph.MAX_BYTES + 1),
                  "random-stuff-jakob/jakob-docs/arkiv/private.mjs": "PRIVATE"})
        ignored = self.root / "apps/ignored/secret.mjs"
        ignored.parent.mkdir(parents=True); ignored.write_text("SECRET", encoding="utf-8")
        self.command("add", "-f", "apps/ignored/secret.mjs")
        (self.root / "apps/ui/untracked.mjs").write_text("PRIVATE", encoding="utf-8")
        data = self.build()
        paths = {n["id"] for n in data["nodes"]}
        self.assertIn("apps/ui/visible.mjs", paths)
        self.assertTrue(all("private" not in p and "ignored" not in p and "untracked" not in p and "large" not in p for p in paths))
        self.assertEqual(data["stats"]["skipped"], {"innehåll undantaget av .ignore": 1, "över 1 MB": 1})
        metadata = {f["id"]: f for f in data["otherFiles"]}
        self.assertIn(".ignore", metadata["apps/private/secret.mjs"]["status"])
        for path in ["apps/ignored/secret.mjs", "apps/ui/untracked.mjs", "random-stuff-jakob/jakob-docs/arkiv/private.mjs"]:
            self.assertNotIn(path, json.dumps(data))
        self.assertNotIn("SENSITIVE", json.dumps(data))

    def test_symlink_cannot_read_outside_source(self):
        self.add({"apps/ui/actual.mjs": "import './safe.mjs';"})
        link = self.root / "apps/ui/link.mjs"
        try:
            os.symlink(self.root / "src/main.py", link)
        except OSError as error:
            self.skipTest(f"Host permits no file symlinks: {error.errno}")
        self.command("add", "apps/ui/link.mjs")
        self.assertFalse(graph.safe_path(self.root, "apps/ui/link.mjs"))
        self.assertNotIn("apps/ui/link.mjs", {n["id"] for n in self.build()["nodes"]})

    def illustrated_fixture(self):
        manifest = self.relation_fixture()
        graph = manifest['graphs'][0]
        graph['presentation'] = 'illustrated'
        graph['edges'][0]['kind'] = 'Data'
        for node in graph['nodes']:
            node.update(runtime='Fixture process', isolation='Code boundary',
                        description='Hand-reviewed explanation', illustration='service')
        other = deepcopy(graph)
        other.update(id='another-illustration', title='Another illustration')
        manifest['graphs'].append(other)
        return manifest

    def test_illustrated_navigation_tracks_relocated_and_broken_source_anchors(self):
        manifest = self.illustrated_fixture()
        self.add({'apps/ui/main.mjs': '// relocated\n\nrun();\n',
                  'test/feature/caller.mjs': "import '../../apps/ui/main.mjs';\n",
                  'tools/system-map/relations.json': json.dumps(manifest)})
        self.command('-c', 'user.name=System Map Fixture', '-c', 'user.email=fixture@example.invalid',
                     '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'illustrated fixture')
        for text, status, exit_code in [('// relocated\n\nrun();\n', 'anchored', 0),
                                        ('different();', 'needs-review', 1),
                                        ('run();\nrun();', 'needs-review', 1)]:
            with self.subTest(status=status, text=text):
                (self.root / 'apps/ui/main.mjs').write_text(text, encoding='utf-8')
                self.assertEqual(self.invoke('--strict-anchors')[0], exit_code)
                data = self.artifact_data()
                for graph in data['graphs']:
                    self.assertTrue(all(n['status'] == status for n in graph['nodes']))
                    proof = graph['edges'][0]['evidence'][0]
                    self.assertEqual(proof['line'], 3 if status == 'anchored' else None)
                result = subprocess.run(['node', str(Path(__file__).with_name('fixtures') / 'ui.cjs'),
                                         str(self.root / '.cache/system-map/index.html'), '--illustrated'],
                                        capture_output=True, text=True, timeout=20)
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_illustrated_manifest_rejects_unsupported_shapes_and_unbound_nodes(self):
        for field, value in [('illustration', 'unknown'), ('illustration', []), ('runtime', ''),
                             ('isolation', None), ('description', []), ('id', 'orphan')]:
            manifest = self.illustrated_fixture()
            manifest['graphs'][0]['nodes'][0][field] = value
            self.write_relations(manifest)
            status, _, error = self.invoke('--strict-anchors')
            self.assertEqual(status, 2)
            self.assertIn('relations.json:', error)
        manifest = self.illustrated_fixture()
        manifest['graphs'][0]['presentation'] = 'unknown'
        self.write_relations(manifest)
        self.assertEqual(self.invoke('--strict-anchors')[0], 2)

    def test_hosting_configuration_anchors_are_read_from_tracked_bounded_sources(self):
        manifest = self.relation_fixture()
        manifest['graphs'][0]['edges'][0]['evidence'] = [
            {'path': 'vercel.json', 'match': '"framework": "node"'},
            {'path': 'ops/cloud/Dockerfile.game', 'match': 'CMD ["node", "server.mjs"]'}]
        self.add({'vercel.json': '{\n"framework": "node"\n}',
                  'ops/cloud/Dockerfile.game': 'CMD ["node", "server.mjs"]\n',
                  'tools/system-map/relations.json': json.dumps(manifest)})
        self.assertEqual(self.invoke('--strict-anchors')[0], 0)
        self.assertEqual([p['line'] for p in self.artifact_data()['graphs'][0]['edges'][0]['evidence']], [2, 1])
        (self.root / 'vercel.json').write_text('{}', encoding='utf-8')
        self.assertEqual(self.invoke('--strict-anchors')[0], 1)

    def test_semantic_anchors_relocate_and_warn_or_fail_by_mode(self):
        manifest = self.relation_fixture()
        self.add({"apps/ui/main.mjs": "// moved\n\nrun();\n", "tools/system-map/relations.json": json.dumps(manifest)})
        data = self.build();edge = data["graphs"][0]["edges"][0]
        self.assertEqual(edge["status"], "anchored")
        self.assertEqual(edge["evidence"][0]["line"], 3)
        self.assertIsNone(edge["evidence"][0]["url"], "dirty source must not claim an exact HEAD link")
        for args in [(), ("--strict-anchors",)]:
            self.assertEqual(self.invoke(*args)[0], 0)
            self.assertEqual(self.artifact_data()["graphs"][0]["edges"][0]["evidence"][0]["line"], 3)
        for text, status in [("different();", "missing"), ("run();\nrun();", "ambiguous")]:
            (self.root / "apps/ui/main.mjs").write_text(text, encoding="utf-8")
            data = self.build();proof = data["graphs"][0]["edges"][0]["evidence"][0]
            self.assertEqual(proof["status"], status)
            self.assertIsNone(proof["line"])
            self.assertEqual(len(data["issues"]), 1)
            for args, expected in [((), 0), (("--strict-anchors",), 1)]:
                with self.subTest(status=status, args=args):
                    code, out, error = self.invoke(*args)
                    self.assertEqual(code, expected)
                    self.assertIn("VARNING:" if not args else "FEL:", error)
                    self.assertIn("behöver översyn", error)
                    self.assertIn("1 varningar" if not args else "1 fel", out)
                    artifact = self.artifact_data()
                    edge = artifact["graphs"][0]["edges"][0]
                    self.assertEqual(edge["status"], "needs-review")
                    self.assertEqual(edge["evidence"][0]["status"], status)
                    for field in ["line", "url", "local"]:
                        self.assertIsNone(edge["evidence"][0][field])
                    self.assertEqual(len(artifact["referenceWarnings"]), 0 if args else 1)
                    self.assertEqual(len(artifact["referenceErrors"]), 1 if args else 0)
                    html = (self.root / ".cache/system-map/index.html").read_text(encoding="utf-8")
                    fallback = html.split("<noscript>", 1)[1].split("</noscript>", 1)[0]
                    self.assertIn("Handgranskat kodankare behöver översyn", "".join(Elements(fallback).text))

    def test_quote_only_anchor_change_warns_and_does_not_hide_reference_errors(self):
        manifest = self.relation_fixture()
        manifest["graphs"][0]["edges"][0]["evidence"][0]["match"] = "run('value');"
        self.add({"apps/ui/main.mjs": 'run("value");', "tools/system-map/relations.json": json.dumps(manifest)})
        self.assertEqual(self.invoke()[0], 0)
        self.assertEqual(self.artifact_data()["stats"]["stale"], 1)
        self.assertEqual(self.invoke("--strict-anchors")[0], 1)
        self.write_table(code="[Saknad](missing.py)")
        for args in [(), ("--strict-anchors",)]:
            code, _, error = self.invoke(*args)
            self.assertEqual(code, 1)
            self.assertIn("FEL: START-HERE.md:", error)
            self.assertIn("missing.py — Saknas i Git-revisionen", error)

    def test_obsolete_relations_can_be_removed_without_preserving_counts_or_names(self):
        manifest = self.relation_fixture()
        self.add({"apps/ui/main.mjs": "run();", "tools/system-map/relations.json": json.dumps(manifest)})
        self.assertEqual(self.build()["stats"]["semantic"], 1)
        manifest["graphs"][0]["edges"] = []
        self.write_relations(manifest)
        self.assertEqual(self.build()["stats"]["semantic"], 0)
        self.assertEqual(self.invoke()[0], 0)
        manifest["graphs"] = []
        self.write_relations(manifest)
        self.assertEqual(self.invoke()[0], 0)


if __name__ == "__main__":
    unittest.main()
