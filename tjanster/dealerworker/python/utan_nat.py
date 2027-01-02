# Stänger nätet för ett program och allt det startar, och kör sedan programmet på samma plats:
#   python -I -B utan_nat.py <program> [argument ...]
#
# Mätningens paket skickar annars mätvärden till sin leverantör, och ingen inställning i paketet stänger av det. Här nekar
# Linux själv: efter prctl får varken processen eller ett barn skapa en socket av något slag, och spärren går inte att ta
# bort. Rättigheter som root behövs inte. Går spärren inte att sätta startar inget.
import ctypes
import os
import platform
import struct
import sys

PR_SET_NO_NEW_PRIVS, PR_SET_SECCOMP, SECCOMP_MODE_FILTER = 38, 22, 2
LAS, LIKA, MINST, SVARA = 0x20, 0x15, 0x35, 0x06
SLAPP, NEKA, DODA = 0x7FFF0000, 0x00050000 | 13, 0x80000000  # NEKA ger felet EACCES
X86_64, X32 = 0xC000003E, 0x40000000
# socket skapar en socket. io_uring_setup öppnar en kö där kärnan kan skapa en utan anropet socket.
SOCKET, IO_URING_SETUP = 41, 425

# (kod, hopp vid ja, hopp vid nej, tal). Anropets nummer står på plats 0 i kärnans uppgifter och arkitekturen på plats 4.
FILTRET = (
    (LAS, 0, 0, 4),
    (LIKA, 1, 0, X86_64),
    (SVARA, 0, 0, DODA),
    (LAS, 0, 0, 0),
    (MINST, 3, 0, X32),
    (LIKA, 2, 0, SOCKET),
    (LIKA, 1, 0, IO_URING_SETUP),
    (SVARA, 0, 0, SLAPP),
    (SVARA, 0, 0, NEKA),
)


class Filter(ctypes.Structure):
    _fields_ = [("langd", ctypes.c_ushort), ("rader", ctypes.c_char_p)]


def stang():
    if sys.platform != "linux" or platform.machine() != "x86_64":
        sys.exit("Nätet går bara att stänga på Linux x86-64. Programmet startas inte.")
    prctl = ctypes.CDLL(None, use_errno=True).prctl
    prctl.argtypes = [ctypes.c_int] + [ctypes.c_ulong] * 4
    rader = b"".join(struct.pack("=HBBI", *rad) for rad in FILTRET)
    filtret = Filter(len(FILTRET), rader)
    if prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) or prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.addressof(filtret), 0, 0):
        sys.exit(f"Nätet gick inte att stänga (fel {ctypes.get_errno()}). Programmet startas inte.")


def ar_stangt():
    import socket

    for slag in (socket.AF_INET, socket.AF_INET6, socket.AF_UNIX):
        try:
            socket.socket(slag, socket.SOCK_DGRAM).close()
        except PermissionError:
            continue
        return False
    return True


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Skriv vilket program som ska köras.")
    # Inget som dealerworkern har öppet får följa med: en öppen anslutning hade gått förbi spärren.
    os.closerange(3, 65536)
    stang()
    if not ar_stangt():
        sys.exit("Nätet är inte stängt. Programmet startas inte.")
    os.execv(sys.argv[1], sys.argv[1:])
