# Kör förlagans egna prov i prov/bygge/: /opt/python/rigg/bin/python -I -B korprov.py
#
# De kräver varken Blender, mätningen eller nät. Svaret är raden "SVAR " och JSON. Ett prov som faller eller hoppas över ger 1.
import json
import sys
import unittest
from pathlib import Path

HAR = Path(__file__).resolve().parent
sys.path.insert(0, str(HAR.parent))  # proven läser bygge.grundperson

filer = sorted((HAR / "bygge").glob("test_*.py"))
svit = unittest.TestLoader().discover(str(HAR / "bygge"), pattern="test_*.py")
svar = unittest.TextTestRunner(stream=sys.stderr, verbosity=2).run(svit)
print("SVAR " + json.dumps({"filer": len(filer), "prov": svar.testsRun, "hoppade": len(svar.skipped)}))
sys.exit(0 if svar.wasSuccessful() and not svar.skipped and svar.testsRun >= len(filer) > 0 else 1)
