"""A real SQL projection fixture, strict environment binding and usable Atlas output."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import test_system_map as support
from test_catalogue_versions import versions


class ObservationExportTests(support.Fixture):
    def test_sql_scope_history_limits_and_consumer_navigation(self):
        helper = Path(__file__).with_name("fixtures") / "observation-export.mjs"
        result = subprocess.run(["node", str(helper)], capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        observation = json.loads(result.stdout)
        versions.validate_observation(observation)
        changes = [
            lambda o: o["evidence"].update(runtimeObserved=True),
            lambda o: o["evidence"].update(runtimeObserved=0),
            lambda o: o["target"].update(password="forbidden"),
            lambda o: o["coverage"]["boundaries"].update(roomAssets="rendered-selection"),
            lambda o: o["coverage"].update(roomIds=[]),
            lambda o: o["coverage"].update(assetIds=o["coverage"]["assetIds"] + ["unread"]),
            lambda o: o["coverage"].update(operatorIds=o["coverage"]["operatorIds"] + ["unread"]),
            lambda o: o["consumers"][0].update(selections=["runtime-playback"]),
            lambda o: o["relations"][0].update(asset="missing"),
        ]
        for change in changes:
            invalid = deepcopy(observation)
            change(invalid)
            with self.assertRaises(ValueError):
                versions.validate_observation(invalid)
        cache = self.root / ".cache"
        cache.mkdir()
        source = cache / "preview.json"
        source.write_text(json.dumps(observation), encoding="utf-8")
        for environment in (None, "production", "fixture"):
            with self.assertRaises(ValueError):
                versions.read_observation(self.root, source, environment)
        self.assertEqual(versions.read_observation(self.root, source, "preview"), observation)
        # Mislabelled input fails before any old HTML/report is replaced.
        output = cache / "system-map/index.html"
        output.parent.mkdir()
        output.write_text("prior HTML", encoding="utf-8")
        report = output.with_name("report.json")
        report.write_text("prior report", encoding="utf-8")
        for extra in ([], ["--environment", "production"]):
            self.assertEqual(self.invoke("--media-observation", ".cache/preview.json", *extra)[0], 2)
            self.assertEqual(output.read_text(encoding="utf-8"), "prior HTML")
            self.assertEqual(report.read_text(encoding="utf-8"), "prior report")
        self.assertEqual(self.invoke("--media-observation", ".cache/preview.json", "--environment", "preview")[0], 0)
        data = self.artifact_data()
        self.assertEqual(data["mediaObservation"], observation)
        self.assertIn("--environment preview", data["regenerateCommand"])
        ui = subprocess.run(["node", str(helper.with_name("ui.cjs")), str(output), "--smoke"], capture_output=True, text=True, timeout=20)
        self.assertEqual(ui.returncode, 0, ui.stdout + ui.stderr)
