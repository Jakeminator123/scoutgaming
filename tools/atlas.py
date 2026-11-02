#!/usr/bin/env python3
"""Uppdatera och öppna Atlas: python tools/atlas.py (Python 3.10+ och Git)."""
from pathlib import Path
import runpy
import sys


if __name__ == "__main__":
    generator = Path(__file__).resolve().with_name("system-map.py")
    sys.argv = [str(generator), "--strict-anchors", "--open", *sys.argv[1:]]
    runpy.run_path(str(generator), run_name="__main__")
