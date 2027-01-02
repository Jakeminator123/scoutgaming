# Ett steg som bara försöker skapa en socket, i byggets och i mätningens Python. dorrprov.ts startar det.
#
# En socket går att skapa också i en container utan nät, så svaret skiljer spärren från containern. Det är en rad JSON.
import json
import os
import subprocess
import sys

FORSOKET = """
import socket
try:
    socket.socket(socket.AF_INET, socket.SOCK_STREAM).close()
    print("gick")
except PermissionError:
    print("nekat")
"""


def forsok(program):
    return subprocess.run([program, "-I", "-c", FORSOKET], stdout=subprocess.PIPE, text=True, check=True, timeout=60).stdout.strip()


print(json.dumps({"rigg": forsok(sys.executable), "matning": forsok(os.environ["MATNINGENS_PYTHON"])}))
