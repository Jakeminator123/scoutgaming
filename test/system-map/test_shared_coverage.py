"""Atlas-grafen "shared" (Appar och delade bibliotek) täcker varje app, tjänst och paket i repot.

Listan läses ur de spårade mapparna apps/*, services/* och packages/* (repot har ingen rot-package.json med
workspaces). En mapp täcks av en nod vars place är mappen eller ligger i den (services/openclaw/lab täcker
services/openclaw), och noden ingår i minst ett samband; sambandens kodankare prövas av
system-map.py --strict-anchors. En mapp som avsiktligt saknar nod står i EXCEPTIONS med motivering.
"""
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
RELATIONS = ROOT / "tools/system-map/relations.json"
WORKSPACE_ROOTS = ("apps", "services", "packages")

# "<rot>/<namn>": varför mappen inte har någon nod i grafen shared. Tom i dag.
EXCEPTIONS = {}


def workspaces():
    listed = subprocess.run(["git", "ls-files", "-z", "--", *WORKSPACE_ROOTS], cwd=ROOT, check=True,
                            capture_output=True).stdout.decode("utf-8").split("\0")
    return sorted({"/".join(path.split("/")[:2]) for path in listed if path.count("/") >= 2})


def shared_graph():
    graphs = json.loads(RELATIONS.read_text(encoding="utf-8"))["graphs"]
    return next(graph for graph in graphs if graph["id"] == "shared")


def covers(node, workspace):
    return node["place"] == workspace or node["place"].startswith(workspace + "/")


class SharedGraphCoverageTests(unittest.TestCase):
    def test_every_app_service_and_package_has_a_connected_node(self):
        graph = shared_graph()
        connected = {endpoint for edge in graph["edges"] for endpoint in (edge["source"], edge["target"])}
        missing, isolated = [], []
        for workspace in workspaces():
            if workspace in EXCEPTIONS:
                continue
            nodes = [node for node in graph["nodes"] if covers(node, workspace)]
            if not nodes:
                missing.append(workspace)
            elif not any(node["id"] in connected for node in nodes):
                isolated.append(workspace)
        self.assertEqual(missing, [], "lägg till en nod med samband och kodankare i grafen shared "
                                      "(tools/system-map/relations.json), eller ett motiverat undantag i EXCEPTIONS")
        self.assertEqual(isolated, [], "noden saknar samband med kodankare i grafen shared")

    def test_exceptions_are_motivated_and_current(self):
        current = set(workspaces())
        for workspace, reason in EXCEPTIONS.items():
            self.assertTrue(isinstance(reason, str) and reason.strip(), f"{workspace}: undantaget saknar motivering")
            self.assertIn(workspace, current, f"{workspace}: undantaget gäller en mapp som inte finns; ta bort det")
            self.assertFalse(any(covers(node, workspace) for node in shared_graph()["nodes"]),
                             f"{workspace}: har redan en nod; ta bort undantaget")

    def test_workspace_list_is_read_from_the_repository(self):
        found = workspaces()
        for expected in ("apps/admin", "apps/studio", "services/game", "services/studio-worker", "packages/presentation"):
            self.assertIn(expected, found)


if __name__ == "__main__":
    unittest.main()
