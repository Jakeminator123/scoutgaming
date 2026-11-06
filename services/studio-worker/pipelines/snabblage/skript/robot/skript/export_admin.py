"""Admin-export med verktygets egen funktion (samma som appens steg 5). Körs från dealer-factory-mappen med dess venv.
python export_admin.py <dealer> <admin-id>"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))
from dealer_factory.admin_export import export_for_admin  # noqa: E402

out = export_for_admin(Path("dealer_outputs") / sys.argv[1], sys.argv[1], sys.argv[2])
print(out)
