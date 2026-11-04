"""Behavioral fixtures for complete inventory, bounded reads and version provenance."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import subprocess
from unittest.mock import patch
import test_system_map as support

spec = importlib.util.spec_from_file_location("versions", support.SCRIPT.parent / "system-map/versions.py")
versions = importlib.util.module_from_spec(spec)
spec.loader.exec_module(versions)


def observation():
    return {"schemaVersion": 1, "observedAt": "2026-01-01T00:00:00Z", "environment": "fixture",
            "source": {"kind": "neon-readonly-projection", "readerRevision": None, "readerPath": None, "projectionSha256": "a" * 64},
            "coverage": {"operatorIds": ["fixture"], "roomIds": ["room"], "assetIds": ["clip", "table"],
                         "checkedRelations": ["frozen-package", "room-config"], "completeness": "partial"},
            "assets": [{"key": "clip-a", "id": "clip", "kind": "video", "recordRevision": "rev-a", "projectRevision": None, "sha256": "b" * 64},
                       {"key": "clip-b", "id": "clip", "kind": "video", "recordRevision": "rev-b", "projectRevision": None, "sha256": "c" * 64},
                       {"key": "table-a", "id": "table", "kind": "table", "recordRevision": None, "projectRevision": "project-a", "sha256": None}],
            "consumers": [{"key": "pack-7", "kind": "published-package", "id": "fixture", "operatorId": "fixture", "packageRevision": 7, "configVersion": None},
                          {"key": "room-a", "kind": "room-config", "id": "room", "operatorId": "fixture", "packageRevision": 7, "configVersion": "config-a"}],
            "relations": [{"asset": "clip-a", "consumer": "pack-7", "kind": "frozen-package"},
                          {"asset": "table-a", "consumer": "room-a", "kind": "room-config"}]}


class CatalogueVersionsTests(support.Fixture):
    def add(self, files):
        for path, text in files.items():
            file = self.root / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(text, encoding="utf-8")
        self.command("add", "--", *files)

    def build(self):
        return support.graph.build_graph(self.root, self.command("rev-parse", "HEAD"), self.root / "tools/system-map/relations.json")

    def placement_fixture(self):
        self.add({"rules.md": "# Organisation\nDocuments live here.\nColocated tests are valid.\n",
                  "docs/README.md": "[Registry](registry.json)\n", "docs/registry.json": "{}",
                  "docs/deep/read.md": "[Code](../../apps/ui/main.mjs)\n", "docs/deep/accidental.sqlite": "SQLite fixture bytes must not be read",
                  "apps/ui/main.mjs": "export const ok = 1;", "apps/ui/main.test.mjs": "import './main.mjs';",
                  "tools/orphan-tests-exceptions.json": "[]", "tools/system-map/organization.json": json.dumps({
                      "schemaVersion": 1,
                      "categories": [{"id": "database", "label": "Databas", "extensions": [".sqlite"]},
                                     {"id": "document", "label": "Dokument", "extensions": [".md"]},
                                     {"id": "configuration", "label": "Konfiguration", "extensions": [".json"]},
                                     {"id": "test", "label": "Test", "extensions": [".mjs"], "patterns": ["**/*.test.mjs"]},
                                     {"id": "code", "label": "Kod", "extensions": [".mjs", ".py"]}],
                      "rules": [{"id": "docs", "label": "Dokumentyta", "patterns": ["docs/**"], "allow": ["document"],
                                 "source": {"path": "rules.md", "match": "Documents live here."}, "consequence": "Review non-documents."},
                                {"id": "colocated", "label": "Komponentnära", "patterns": ["**/*.test.mjs"], "allow": ["test"],
                                 "source": {"path": "rules.md", "match": "Colocated tests are valid."}, "consequence": "Check registration separately."}],
                      "documentExceptions": {"source": "docs/README.md", "rule": "docs", "category": "configuration"},
                      "testExceptions": "tools/orphan-tests-exceptions.json"})})

    def test_source_backed_placement_flags_database_allows_documented_exception_and_colocation(self):
        self.placement_fixture()
        self.add({"docs/mystery.xyz": "UNREAD", "apps/ui/mystery.xyz": "UNREAD"})
        original = Path.read_text
        def checked(path, *args, **kwargs):
            self.assertNotEqual(path.suffix, ".sqlite", "placement is metadata only")
            return original(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked):
            data = self.build()
        files = {f["id"]: f for f in data["organization"]["files"]}
        for path, status in {"docs/deep/accidental.sqlite": "deviation", "docs/registry.json": "exception",
                             "apps/ui/main.test.mjs": "match", "apps/ui/main.mjs": "unruled", "docs/mystery.xyz": "unclassified"}.items():
            self.assertEqual(files[path]["status"], status)
        self.assertEqual(files["docs/registry.json"]["evidence"][0]["path"], "docs/README.md")
        self.assertEqual(sum(data["organization"]["counts"].values()), len(data["catalogue"]["files"]))
        self.add({"rules.md": "# Changed rule, no anchor\nColocated tests are valid.\n"})
        changed = self.build()
        self.assertEqual(next(f for f in changed["organization"]["files"] if f["id"] == "docs/deep/accidental.sqlite")["status"], "uncertain")
        self.assertEqual(self.invoke("--strict-anchors")[0], 1)

    def test_overview_marks_only_director_and_gateway_as_paused_speech_paths(self):
        # The realtime ingress (apps/speech) also carries the shared-table WebSocket, so it is not "paused".
        nodes = [{"id": node, "label": node, "place": "Fixture", "col": 0, "row": row}
                 for row, node in enumerate(["ingress", "director", "gateway", "engine"])]
        self.add({"tools/system-map/relations.json": json.dumps({"version": 1, "graphs": [
            {"id": "runtime", "category": "runtime", "title": "Runtime", "nodes": nodes, "edges": []}]})})
        self.assertEqual(self.invoke()[0], 0)
        result = subprocess.run(["node", str(Path(__file__).with_name("fixtures") / "ui.cjs"), str(self.root / ".cache/system-map/index.html"), "--overview"],
                                capture_output=True, text=True, encoding="utf-8", timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        subtitles = json.loads(result.stdout)
        self.assertEqual(subtitles["ingress"], "WebSocket · delat bord och tal")
        self.assertEqual(subtitles["director"], "Talväg · villkorad / pausad")
        self.assertEqual(subtitles["gateway"], "Talväg · villkorad / pausad")
        self.assertEqual(subtitles["engine"], "Kort · sko · saldo · utfall")

    def test_generated_ui_navigation_filters_and_export_execute_without_browser_or_network(self):
        self.placement_fixture()
        helper = Path(__file__).with_name("fixtures") / "ui.cjs"
        self.assertEqual(self.invoke()[0], 0)
        output = self.root / ".cache/system-map/index.html"
        report = json.loads((self.root / ".cache/system-map/report.json").read_text(encoding="utf-8"))
        self.assertEqual(report, self.artifact_data())
        for with_media in (False, True):
            if with_media:
                (self.root / ".cache/media.json").write_text(json.dumps(observation()), encoding="utf-8")
                self.assertEqual(self.invoke("--media-observation", ".cache/media.json")[0], 0)
            result = subprocess.run(["node", str(helper), str(output)], capture_output=True, text=True, timeout=20)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        previous = output.read_text(encoding="utf-8")
        self.assertEqual(self.invoke("--report", "product.json")[0], 2)
        self.assertEqual(output.read_text(encoding="utf-8"), previous)
        self.assertFalse((self.root / "product.json").exists())
        self.assertEqual(self.invoke("--media-observation", ".cache/media.json", "--report", ".cache/media.json")[0], 2)
        self.assertEqual(json.loads((self.root / ".cache/media.json").read_text(encoding="utf-8")), observation())

    def test_real_category_model_does_not_classify_runtime_helpers_as_test_support(self):
        self.placement_fixture()
        self.add({"tools/system-map/organization.json": (support.SCRIPT.parent / "system-map/organization.json").read_text(encoding="utf-8"),
                  "apps/ui/helpers/product.mjs": "export const product = true;",
                  "test/deep/fixtures/data.mjs": "export const fixture = true;"})
        files = {f["id"]: f for f in self.build()["organization"]["files"]}
        self.assertEqual(files["apps/ui/helpers/product.mjs"]["category"], "code")
        self.assertEqual(files["test/deep/fixtures/data.mjs"]["category"], "test-support")

    def test_filtered_exception_source_leaves_placement_uncertain_without_reading_it(self):
        self.placement_fixture()
        self.add({".ignore": "/docs/README.md\n"})
        original = Path.read_text
        def checked(path, *args, **kwargs):
            self.assertNotEqual(path, self.root / "docs/README.md")
            return original(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked):
            files = {f["id"]: f for f in self.build()["organization"]["files"]}
        self.assertEqual(files["docs/registry.json"]["status"], "uncertain")
        self.assertIn("undantagen", files["docs/registry.json"]["uncertainty"])
        self.assertEqual(files["docs/deep/accidental.sqlite"]["status"], "deviation")

    def test_staged_deletion_does_not_claim_a_clean_head_snapshot(self):
        self.command("rm", "src/extra.py")
        data = self.build()
        self.assertEqual(data["stats"]["workingChanges"], 1)
        self.assertNotIn("src/extra.py", {f["id"] for f in data["catalogue"]["files"]})
        self.assertEqual(len(data["catalogue"]["files"]) + data["stats"]["excluded"], data["stats"]["tracked"])

    def test_recursive_inventory_accounts_for_every_tracked_file_without_reading_exclusions(self):
        self.add({"docs/README.md": "[Deep](guides/deep/guide.md)\n",
                  "docs/guides/deep/guide.md": "[Code](../../../apps/ui/main.mjs#L1)\n[space](../../with%20space.md)\n",
                  "apps/ui/main.mjs": "export const ok = 1;\n", "docs/data.json": "{}",
                  "notes/deep/file.unknown": "UNREAD_BYTES", ".ignore": "/docs/filtered/\n",
                  "docs/filtered/secret.md": "PRIVATE_DOCUMENT_BYTES",
                  "random-stuff-jakob/jakob-docs/arkiv/private.md": "PRIVATE_ARCHIVE_BYTES"})
        original = Path.read_text
        forbidden = {self.root / name for name in ("docs/filtered/secret.md", "notes/deep/file.unknown", "random-stuff-jakob/jakob-docs/arkiv/private.md")}
        def checked(path, *args, **kwargs):
            self.assertNotIn(path, forbidden)
            return original(path, *args, **kwargs)
        with patch.object(Path, "read_text", checked):
            data = self.build()
        files = {f["id"]: f for f in data["catalogue"]["files"]}
        self.assertEqual(len(files) + data["stats"]["excluded"], data["stats"]["tracked"])
        self.assertEqual(files["docs/guides/deep/guide.md"]["analysis"], "document")
        self.assertEqual(files["notes/deep/file.unknown"]["analysis"], "metadata")
        self.assertIn(".ignore", files["docs/filtered/secret.md"]["status"])
        directories = {d["path"]: d for d in data["catalogue"]["directories"]}
        self.assertEqual(directories["docs"]["total"], 5)
        self.assertEqual(directories["docs/guides/deep"]["total"], 1)
        for text in ("PRIVATE_DOCUMENT_BYTES", "PRIVATE_ARCHIVE_BYTES", "UNREAD_BYTES", "arkiv/private.md"):
            self.assertNotIn(text, json.dumps(data))

    def test_document_links_are_directed_line_anchored_and_do_not_treat_code_examples_as_consumers(self):
        self.add({"docs/deep/read.md": "[Code](../../apps/ui/main.mjs#L1)\n`[ignored](../../apps/ui/main.mjs)`\n```md\n[ignored](../../apps/ui/main.mjs)\n```\n[ref]: ../with%20space.md\n[private](../../.env.local)\n[web](https://example.invalid/private)\n",
                  "apps/ui/main.mjs": "export const ok = 1;"})
        data = self.build()
        refs = [e for e in data["catalogue"]["edges"] if e["source"] == "docs/deep/read.md"]
        self.assertEqual([(e["target"], e["line"]) for e in refs], [("apps/ui/main.mjs", 1), ("docs/with space.md", 6)])
        self.assertTrue(refs[0]["hasFragment"])
        self.assertTrue(refs[0]["evidence"][0]["dirty"])
        self.assertIsNone(refs[0]["evidence"][0]["url"])
        self.assertEqual([u for u in data["catalogue"]["unknown"] if u["source"] == "docs/deep/read.md"], [{"source": "docs/deep/read.md", "line": 7, "reason": "mål utanför tillåten spårad filinventering"}])
        self.assertNotIn(".env.local", json.dumps(data["catalogue"]))
        self.command("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "commit", "--quiet", "-m", "document")
        proof = next(e for e in self.build()["catalogue"]["edges"] if e["source"] == "docs/deep/read.md")["evidence"][0]
        self.assertIn(self.command("rev-parse", "HEAD"), proof["url"])
        self.assertTrue(proof["url"].endswith("#L1"))

    def test_document_links_to_tracked_directories_resolve_without_file_edges(self):
        self.add({"docs/deep/read.md": "[Folder](../../apps/ui/)\n[Folder](../../apps/ui)\n[Root](../../)\n[Missing](../../apps/missing/)\n"
                                       "[Private](../../random-stuff-jakob/)\n[Filtered](../filtered/)\n",
                  "apps/ui/main.mjs": "export const ok = 1;", ".ignore": "/docs/filtered/\n", "docs/filtered/secret.md": "PRIVATE",
                  "random-stuff-jakob/jakob-docs/arkiv/private.md": "PRIVATE_ARCHIVE_BYTES"})
        data = self.build()
        self.assertEqual([e for e in data["catalogue"]["edges"] if e["source"] == "docs/deep/read.md"], [])
        # Only folders with inventoried tracked files resolve (a .ignore'd file is listed, unread);
        # missing and private folders stay unknown.
        self.assertEqual([u["line"] for u in data["catalogue"]["unknown"] if u["source"] == "docs/deep/read.md"], [4, 5])
        self.assertNotIn("random-stuff-jakob", json.dumps(data["catalogue"]["unknown"]))

    def test_indented_code_cannot_create_document_edges_or_placement_exceptions(self):
        self.placement_fixture()
        example, real = "[Example only](example.json)", "[Registry](registry.json)"
        cases = [
            ("spaces", "    " + example, []),
            ("tab", "\t" + example, []),
            ("mixed tab stop", " \t" + example, []),
            ("continued chunks", "    first chunk\n\n\t" + example + "\n\t\n        " + example, []),
            ("indented definition", "    [example]: example.json", []),
            ("after heading", "# Heading\n    " + example, []),
            ("after setext heading", "Heading\n-------\n    " + example, []),
            ("after definition", "[registry]: registry.json\n    " + example, [1]),
            ("dedented prose", "    " + example + "\n" + real, [2]),
            ("fence inside indented code", "    ```\n    " + example + "\n    ```\n" + real, [4]),
            ("paragraph continuation", "Paragraph\n    " + real, [2]),
            ("tabbed paragraph continuation", "Paragraph\n\t" + real, [2]),
            ("list paragraph", "1.  Description\n\n    " + real, [3]),
            ("lazy list continuation", "1.  Description\ncontinued paragraph\n\n    " + real, [4]),
            ("nested list paragraph", "- Outer\n  - Inner\n\n    " + real, [4]),
            ("list code and following prose", "- Example\n\n      " + example + "\n\n  " + real, [5]),
            ("tabbed list code", "- Example\n\n\t  " + example, []),
            ("list starting with code", "1.     " + example + "\n\n   " + real, [3]),
            ("quoted code", ">     " + example + "\n>\n> " + real, [3]),
            ("quoted list code", "> - Example\n>\n>       " + example + "\n>\n>   " + real, [5]),
            ("list fence", "- Example\n\n  ```md\n  " + example + "\n  ```\n\n  " + real, [7]),
            ("fence ends with container", "- ```md\n  " + example + "\n" + real, [3]),
        ]
        for label, text, lines in cases:
            with self.subTest(label=label):
                self.add({"docs/README.md": text + "\n", "docs/example.json": "{}"})
                data = self.build()
                edges = [e for e in data["catalogue"]["edges"] if e["source"] == "docs/README.md"]
                self.assertEqual([(e["target"], e["line"]) for e in edges], [("docs/registry.json", line) for line in lines])
                files = {f["id"]: f for f in data["organization"]["files"]}
                self.assertEqual(files["docs/example.json"]["status"], "deviation")
                self.assertEqual(files["docs/registry.json"]["status"], "exception" if lines else "deviation")

    def test_html_examples_cannot_create_document_edges_or_placement_exceptions(self):
        self.placement_fixture()
        example, real = "[Example only](example.json)", "[Registry](registry.json)"
        cases = [
            ("comment", "<!-- " + example + " -->\n" + real, [2]),
            ("multiline comment", "<!--\n" + example + "\n\n[example]: example.json\n-->\n" + real, [6]),
            ("unterminated comment", "<!--\n" + example, []),
            ("inline comment", "Text <!-- " + example + " --> " + real, [1]),
            ("links around comment", real + " <!-- " + example + " --> " + real, [1]),
            ("multiline inline comment", "Text <!--\n" + example + "\n<pre>\n--> " + real, [4]),
            ("declaration", "<!DOCTYPE example\n" + example + ">\n" + real, [3]),
            ("processing instruction", "<?example\n" + example + "?>\n" + real, [3]),
            ("cdata", "<![CDATA[\n" + example + "]]>\n" + real, [3]),
            ("div block until blank", "<div>\n" + example + "\n</div>\n" + example + "\n\n" + real, [6]),
            ("closing block tag", "</div>\n" + example + "\n\n" + real, [4]),
            ("custom block tag", "<custom>\n" + example + "\n</custom>\n\n" + real, [5]),
            ("inline attributes", 'Text <span title="' + example + '">' + real + '</span>', [1]),
            ("quoted attribute terminator", 'Text <span title="> ' + example + '">' + real + '</span>', [1]),
            ("multiline inline attributes", 'Text <span title="\n' + example + '\n">' + real + '</span>', [3]),
            ("angle link destination", "[Registry](<registry.json>)", [1]),
            ("inline comment marker in code", "Text `<!--` " + real, [1]),
            ("code after inline comment end", "Text <!--\n--> `<!--` " + real, [2]),
            ("comment marker in fenced code", "```\n<!--\n```\n" + real, [4]),
            ("comment marker in indented code", "    <!--\n" + real, [2]),
            ("quoted raw block", "> <pre>\n> " + example + "\n> </pre>\n> " + real, [4]),
            ("list raw block", "- <pre>\n  " + example + "\n  </pre>\n  " + real, [4]),
            ("raw block ends with container", "> <pre>\n> " + example + "\n" + real, [3]),
            ("raw quote ends on unquoted blank", "> <pre>\n> " + example + "\n\n> " + real, [4]),
            ("unterminated raw block", "<pre>\n" + example, []),
            ("raw closing line remains raw", "<pre>" + example + "</pre> " + example + "\n" + real, [2]),
            ("inline comment with unclosed tail", real + " <!-- " + example, [1]),
        ]
        cases.extend((tag, "<" + tag.upper() + " class='example'>\n\n" + example + "\n</" + tag + ">\n" + real, [5])
                     for tag in ("pre", "script", "style", "textarea"))
        for label, text, lines in cases:
            with self.subTest(label=label):
                self.add({"docs/README.md": text + "\n", "docs/example.json": "{}"})
                data = self.build()
                edges = [e for e in data["catalogue"]["edges"] if e["source"] == "docs/README.md"]
                self.assertEqual([(e["target"], e["line"]) for e in edges], [("docs/registry.json", line) for line in lines])
                files = {f["id"]: f for f in data["organization"]["files"]}
                self.assertEqual(files["docs/example.json"]["status"], "deviation")
                self.assertEqual(files["docs/registry.json"]["status"], "exception" if lines else "deviation")

    def test_versions_come_from_declarations_not_comments_names_or_hidden_packages(self):
        self.add({"apps/ui/main.mjs": "/*\nexport const FAKE_SCHEMA_VERSION = 99;\n*/\nexport const ROOM_SCHEMA_VERSION = 2;\nexport const UNKNOWN_SCHEMA_VERSION = compute();\n",
                  "apps/ui/package.json": '{"name":"person-v99","version":"0.2.0"}',
                  "apps/private/package.json": '{"version":"99.0.0"}', ".ignore": "/apps/private/\n"})
        data = self.build()
        self.assertEqual({(v["label"], v["value"]) for v in data["versions"]}, {("ROOM_SCHEMA_VERSION", "2"), ("apps/ui/package.json", "0.2.0")})
        self.assertEqual(next(v for v in data["versions"] if v["value"] == "2")["proof"]["line"], 4)

    def test_observed_versions_remain_separate_and_unknown_without_input(self):
        self.assertEqual(self.invoke()[0], 0)
        self.assertIsNone(self.artifact_data()["mediaObservation"])
        path = self.root / ".cache/media.json"
        path.write_text(json.dumps(observation()), encoding="utf-8")
        self.assertEqual(self.invoke("--media-observation", ".cache/media.json")[0], 0)
        data = self.artifact_data()
        self.assertEqual(data["mediaObservation"], observation())
        self.assertNotEqual(data["revision"], data["mediaObservation"]["source"]["readerRevision"])
        self.assertEqual(len([a for a in data["mediaObservation"]["assets"] if a["id"] == "clip"]), 2)

    def test_observation_rejects_payloads_or_dangling_unchecked_and_wrong_type_relations(self):
        changes = [lambda d: d.update(rawProfile={"secret": "NEVER_EXPORT"}),
                   lambda d: d["source"].update(readerRevision="a" * 40),
                   lambda d: d["assets"][0].update(url="https://example.invalid/secret"),
                   lambda d: d["assets"][0].update(sha256="not-a-digest"),
                   lambda d: d["assets"][1].update(key="clip-a"),
                   lambda d: d["consumers"][0].update(packageRevision=True),
                   lambda d: d["relations"][0].update(asset="missing"),
                   lambda d: d["coverage"].update(assetIds=[]),
                   lambda d: d["coverage"].update(operatorIds=[]),
                   lambda d: d["coverage"].update(checkedRelations=[]),
                   lambda d: d["relations"][0].update(kind="room-config"),
                   lambda d: d.update(observedAt="2999-01-01T00:00:00Z")]
        for change in changes:
            with self.subTest(change=changes.index(change)):
                data = deepcopy(observation()); change(data)
                with self.assertRaises(ValueError):
                    versions.validate_observation(data)
        path = self.root / ".cache/media.json";path.parent.mkdir(exist_ok=True)
        path.write_text('{"schemaVersion":1,"schemaVersion":1}', encoding="utf-8")
        self.assertEqual(self.invoke("--media-observation", ".cache/media.json")[0], 2)
        self.assertFalse((self.root / ".cache/system-map/index.html").exists())
        path = self.root / "outside.json";path.write_text(json.dumps(observation()), encoding="utf-8")
        self.assertEqual(self.invoke("--media-observation", "outside.json")[0], 2)
