"""tools/atlas.py: ett kommando som kör kretsloppet (--check) och bygger kartan, utan att öppna något i prov."""
from contextlib import redirect_stderr, redirect_stdout
import importlib.util
import io
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

SCRIPT = Path(__file__).resolve().parents[2] / "tools/atlas.py"
spec = importlib.util.spec_from_file_location("atlas", SCRIPT)
atlas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(atlas)


class AtlasCommandTests(unittest.TestCase):
    def run_main(self, argv, check_status=0, map_status=0, node="node"):
        calls = {"run": [], "map": []}

        def run(command, **options):
            calls["run"].append((command, options))
            return SimpleNamespace(returncode=check_status)

        def run_map(path, run_name):
            calls["map"].append((path, run_name, list(sys.argv)))
            if map_status:
                raise SystemExit(map_status)

        out, err = io.StringIO(), io.StringIO()
        original_which = atlas.shutil.which
        atlas.shutil.which = lambda name: node
        try:
            with redirect_stdout(out), redirect_stderr(err):
                status = atlas.main(argv, run=run, run_map=run_map, out=lambda *a, **k: print(*a, **{k_: v for k_, v in k.items() if k_ != "flush"}))
        finally:
            atlas.shutil.which = original_which
        return status, calls, out.getvalue() + err.getvalue()

    def test_default_run_builds_the_map_with_strict_anchors_and_opens_it(self):
        status, calls, _ = self.run_main([])
        self.assertEqual(status, 0)
        self.assertEqual(calls["run"], [], "no check runs without --check")
        self.assertEqual(calls["map"][0][2][1:], ["--strict-anchors", "--open"])
        self.assertEqual(calls["map"][0][1], "__main__")

    def test_check_runs_check_all_first_then_the_map_and_passes_other_arguments_through(self):
        status, calls, text = self.run_main(["--check", "--no-open", "--output", ".cache/x/index.html"])
        self.assertEqual(status, 0)
        self.assertEqual(len(calls["run"]), 1)
        command, options = calls["run"][0]
        self.assertEqual(command[0], "node")
        self.assertTrue(command[1].endswith("check-all.mjs"))
        self.assertTrue(Path(options["cwd"]).is_dir())
        self.assertEqual(calls["map"][0][2][1:], ["--strict-anchors", "--output", ".cache/x/index.html"], "--no-open drops --open; own flags are not forwarded")
        self.assertIn("Kör kretsloppets kontroller", text)

    def test_warnings_never_fail_but_an_unrunnable_check_or_missing_node_does_after_the_map_is_built(self):
        status, calls, text = self.run_main(["--check", "--no-open"], check_status=1)
        self.assertEqual(status, 1)
        self.assertEqual(len(calls["map"]), 1, "the map is still built")
        self.assertIn("kunde inte köras", text)
        status, calls, text = self.run_main(["--check", "--no-open"], node=None)
        self.assertEqual(status, 1)
        self.assertEqual(calls["run"], [])
        self.assertEqual(len(calls["map"]), 1)
        self.assertIn("node saknas", text)
        status, _, _ = self.run_main(["--check", "--no-open"], check_status=0, map_status=2)
        self.assertEqual(status, 2, "an invalid map input keeps the generator's exit code")


if __name__ == "__main__":
    unittest.main()
