# Prövar utan_nat.py: python -I -B natprov.py [program ...]
#
# Provet lyssnar själv på 127.0.0.1, så inget utanför datorn nås. Först visar det att varje väg går utan spärren, annars hade
# ett nej inte betytt något. Sedan ska samma vägar nekas med den: i programmet, i dess barn, i en tråd och genom io_uring.
# Programmen på raden är Pythonmiljöerna som också ska prövas. Svaret är raden "SVAR " och JSON.
import json
import socket
import subprocess
import sys
from pathlib import Path

SPARREN = Path(__file__).resolve().parents[1] / "utan_nat.py"

VAGARNA = r"""
import ctypes, json, os, socket, subprocess, sys, threading
port = int(sys.argv[1])
ut = {}

def prova(namn, vag):
    try:
        vag()
        ut[namn] = "gick"
    except PermissionError:
        ut[namn] = "nekat"
    except Exception as fel:
        ut[namn] = type(fel).__name__

def tcp():
    socket.create_connection(("127.0.0.1", port), 5).close()

def udp():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.sendto(b"x", ("127.0.0.1", port))

def ipv6():
    socket.socket(socket.AF_INET6, socket.SOCK_STREAM).close()

def lokal():
    socket.socket(socket.AF_UNIX, socket.SOCK_STREAM).close()

def ko():
    libc = ctypes.CDLL(None, use_errno=True)
    fd = libc.syscall(425, 4, ctypes.create_string_buffer(120))
    if fd >= 0:
        return os.close(fd)
    fel = ctypes.get_errno()
    raise PermissionError if fel == 13 else OSError(fel, os.strerror(fel))

def barnet():
    kod = "import socket,sys\ntry: socket.create_connection(('127.0.0.1', %d), 5)\nexcept PermissionError: sys.exit(13)" % port
    svar = subprocess.run([sys.executable, "-I", "-c", kod]).returncode
    if svar == 13:
        raise PermissionError
    if svar:
        raise RuntimeError

def traden():
    felen = []
    def inne():
        try:
            tcp()
        except Exception as fel:
            felen.append(fel)
    t = threading.Thread(target=inne)
    t.start()
    t.join()
    if felen:
        raise felen[0]

for namn, vag in dict(tcp=tcp, udp=udp, ipv6=ipv6, lokal=lokal, barnet=barnet, traden=traden, ko=ko).items():
    prova(namn, vag)
ut["oppna"] = sorted(int(n) for n in os.listdir("/proc/self/fd") if int(n) > 2 and os.path.exists("/proc/self/fd/" + n))
print(json.dumps(ut))
"""


def kor(program, port, sparrad, extra=()):
    fore = [sys.executable, "-I", "-B", str(SPARREN)] if sparrad else []
    svar = subprocess.run([*fore, program, "-I", "-c", VAGARNA, str(port)], capture_output=True, text=True, timeout=60, pass_fds=extra)
    if svar.returncode:
        raise RuntimeError(svar.stderr)
    return json.loads(svar.stdout)


def main():
    svar = {}
    with socket.create_server(("127.0.0.1", 0), backlog=64) as lyssnar:
        port = lyssnar.getsockname()[1]
        for program in [sys.executable, *sys.argv[1:]]:
            # En öppen anslutning som programmet hade ärvt ska vara stängd efter spärren.
            svar[program] = {"utan": kor(program, port, False, (lyssnar.fileno(),)), "med": kor(program, port, True, (lyssnar.fileno(),))}
    for program, utfall in svar.items():
        # Kärnan kan ha io_uring avstängt. Då säger vägen inget, men den får inte ha gått.
        oppna = {n: v for n, v in utfall["utan"].items() if n not in ("ko", "oppna")}
        if set(oppna.values()) != {"gick"} or not utfall["utan"]["oppna"]:
            raise RuntimeError(f"Vägarna går inte utan spärren, så provet säger inget: {program} {utfall}")
        if {v for n, v in utfall["med"].items() if n != "oppna"} != {"nekat"} or utfall["med"]["oppna"]:
            raise RuntimeError(f"Nätet är inte stängt: {program} {utfall}")
    # Ett program som inte finns, eller inget alls, ger ett fel och inte ett tyst noll.
    for argument in ([], ["/finns/inte"]):
        if subprocess.run([sys.executable, "-I", "-B", str(SPARREN), *argument], capture_output=True).returncode == 0:
            raise RuntimeError("Spärren svarade noll utan att ha kört något.")
    print("SVAR " + json.dumps({"program": len(svar), "vagar": len(next(iter(svar.values()))["med"]) - 1}))


main()
