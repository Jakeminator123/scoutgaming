#!/usr/bin/env python3
"""Uppdatera och öppna Atlas: python tools/atlas.py [--check] [--no-open] (Python 3.10+, Git och för --check Node).

--check kör först kretsloppets läsande kontroller (node tools/check-all.mjs, som
skriver .cache/check-all/report.json) och bygger sedan kartan med utfallet
inbakat. Varningar stoppar inte kartan; bara en kontroll som inte kunde köras
ger exitkod 1 efter att kartan ändå skrivits. Inget hämtas, inget körs mot drift.
"""
from pathlib import Path
import runpy
import shutil
import subprocess
import sys

GENERATOR = Path(__file__).resolve().with_name("system-map.py")
CHECK_ALL = Path(__file__).resolve().with_name("check-all.mjs")


def main(argv=None, *, run=subprocess.run, run_map=runpy.run_path, out=print):
    arguments = list(sys.argv[1:] if argv is None else argv)
    check = "--check" in arguments
    open_browser = "--no-open" not in arguments
    passthrough = [argument for argument in arguments if argument not in ("--check", "--no-open")]
    check_status = 0
    if check:
        node = shutil.which("node")
        if not node:
            out("Kretslopp: node saknas; kontrollerna hoppas över och kartan visar den senast sparade rapporten.", file=sys.stderr)
            check_status = 1
        else:
            out("Kör kretsloppets kontroller (node tools/check-all.mjs)...", flush=True)
            result = run([node, str(CHECK_ALL)], cwd=str(GENERATOR.parent.parent), check=False)
            check_status = result.returncode
            if check_status:
                out("Kretslopp: minst en kontroll kunde inte köras; kartan byggs ändå med det som skrevs.", file=sys.stderr)
    sys.argv = [str(GENERATOR), "--strict-anchors", *(["--open"] if open_browser else []), *passthrough]
    try:
        run_map(str(GENERATOR), run_name="__main__")
    except SystemExit as exit_code:
        map_status = exit_code.code if isinstance(exit_code.code, int) else 1
    else:
        map_status = 0
    return map_status or check_status


if __name__ == "__main__":
    raise SystemExit(main())
