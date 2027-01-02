# Var Blender, mätningens Python och mätmodellerna ligger, och hur ett hjälpprogram startas.
# Speglad ur games (motor/bygge/lokalt.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib
import os
from pathlib import Path
import shutil
import subprocess

BARN = dict(stdin=subprocess.DEVNULL, timeout=600, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
MODELLER = {
    "face_landmarker.task": "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    "pose_landmarker_heavy.task": "64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b",
    "hand_landmarker.task": "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
}


def modell(namn):
    fil = Path(os.environ["MATMODELLER"]) / namn
    if hashlib.sha256(fil.read_bytes()).hexdigest() != MODELLER[namn]:
        raise ValueError(f"Fel modellversion för {namn}")
    return fil


def python():
    return Path(os.environ["MATNINGENS_PYTHON"])


def blender():
    fil = os.environ.get("BLENDER_EXE") or shutil.which("blender")
    if not fil and os.name == "nt":
        fil = Path(os.environ["ProgramFiles"]) / "Blender Foundation/Blender 5.3/blender.exe"
    if not fil or not Path(fil).is_file():
        raise ValueError("Blender 5.3 behövs för armbågsprovet. Ange BLENDER_EXE.")
    return str(Path(fil).resolve())


def verktygsversioner(rigg_python):
    import json
    import re

    val = {**BARN, "timeout": 30, "check": True, "capture_output": True, "text": True}
    try:
        rad = subprocess.run([blender(), "--version"], **val).stdout.splitlines()[0]
        if not re.match(r"^Blender 5\.3(?:\.|\s|$)", rad):
            raise ValueError("Bygget kräver Blender 5.3.")
        prov = ("import sys,json,numpy,scipy;print(json.dumps(dict("
                "python=sys.version.split()[0],numpy=numpy.__version__,scipy=scipy.__version__)))")
        svar = subprocess.run([rigg_python, "-I", "-B", "-c", prov], **val)
        return dict(blender=rad, **json.loads(svar.stdout))
    except (OSError, IndexError, subprocess.SubprocessError) as e:
        raise ValueError("Kontrollera Blender 5.3 och riggens Python med numpy och scipy.") from e
