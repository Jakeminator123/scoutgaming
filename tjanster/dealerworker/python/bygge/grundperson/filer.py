# Filavtryck, och kvitton som skrivs hela eller inte alls.
# Speglad ur games (motor/bygge/grundperson/filer.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib
import json
import os


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def save_json(path, data):
    temporary = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)
