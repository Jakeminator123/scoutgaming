# Läser och skriver 3D-filen för mun och munformer.
# Speglad ur games (motor/bygge/miner/glbfil.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

DTYP = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
BREDD = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


class Glb:
    def __init__(self, fil: Path):
        ra = Path(fil).read_bytes()
        magi, version, _ = struct.unpack_from("<4sII", ra, 0)
        if magi != b"glTF" or version != 2:
            raise ValueError(f"{fil} är inte en glTF 2.0-binärfil")
        n = struct.unpack_from("<I", ra, 12)[0]
        self.j = json.loads(ra[20:20 + n].decode("utf-8"))
        m = struct.unpack_from("<I", ra, 20 + n)[0]
        self.b = ra[28 + n:28 + n + m]
        self.nya: dict[int, bytes] = {}

    def _vybytes(self, index: int) -> bytes:
        if index in self.nya:
            return self.nya[index]
        v = self.j["bufferViews"][index]
        start = v.get("byteOffset", 0)
        return self.b[start:start + v["byteLength"]]

    def las(self, index: int) -> np.ndarray:
        a = self.j["accessors"][index]
        dt = np.dtype(DTYP[a["componentType"]])
        k, n = BREDD[a["type"]], a["count"]
        if "bufferView" in a:
            v = self.j["bufferViews"][a["bufferView"]]
            ra = self._vybytes(a["bufferView"])
            steg = v.get("byteStride", k * dt.itemsize)
            ut = np.ndarray((n, k), dtype=dt, buffer=ra, offset=a.get("byteOffset", 0), strides=(steg, dt.itemsize)).copy()
        else:
            ut = np.zeros((n, k), dtype=dt)
        g = a.get("sparse")
        if g:
            idt = np.dtype(DTYP[g["indices"]["componentType"]])
            ra = self._vybytes(g["indices"]["bufferView"])
            idx = np.frombuffer(ra, dtype=idt, count=g["count"], offset=g["indices"].get("byteOffset", 0))
            ra = self._vybytes(g["values"]["bufferView"])
            ut[idx] = np.frombuffer(ra, dtype=dt, count=g["count"] * k, offset=g["values"].get("byteOffset", 0)).reshape(-1, k)
        return ut

    def bild(self, index: int) -> bytes:
        return self._vybytes(self.j["images"][index]["bufferView"])

    def _vy(self, data: bytes, mal: int | None = None) -> int:
        i = len(self.j["bufferViews"])
        v = {"buffer": 0, "byteLength": len(data)}
        if mal:
            v["target"] = mal
        self.j["bufferViews"].append(v)
        self.nya[i] = bytes(data)
        return i

    def ny(self, tabell: np.ndarray, typ: str, komponent: int = 5126, minmax: bool = False, mal: int | None = None) -> int:
        t = np.ascontiguousarray(tabell, dtype=DTYP[komponent]).reshape(-1, BREDD[typ])
        a = {"bufferView": self._vy(t.tobytes(), mal), "componentType": komponent, "count": len(t), "type": typ}
        if minmax:
            a["min"], a["max"] = t.min(0).tolist(), t.max(0).tolist()
        self.j["accessors"].append(a)
        return len(self.j["accessors"]) - 1

    def ny_gles(self, tabell: np.ndarray) -> int:
        t = np.ascontiguousarray(tabell, dtype="<f4").reshape(-1, 3)
        idx = np.flatnonzero(np.any(t != 0, axis=1))
        a = {"componentType": 5126, "count": len(t), "type": "VEC3", "min": t.min(0).tolist(), "max": t.max(0).tolist()}
        if len(idx):
            liten = len(t) < 65536
            a["sparse"] = {
                "count": len(idx),
                "indices": {"bufferView": self._vy(idx.astype("<u2" if liten else "<u4").tobytes()), "componentType": 5123 if liten else 5125},
                "values": {"bufferView": self._vy(t[idx].tobytes())},
            }
        self.j["accessors"].append(a)
        return len(self.j["accessors"]) - 1

    def ny_bild(self, data: bytes, namn: str, mime: str = "image/png") -> int:
        self.j.setdefault("images", []).append({"bufferView": self._vy(data), "mimeType": mime, "name": namn})
        return len(self.j["images"]) - 1

    def _accessorplatser(self):
        j = self.j
        for nat in j.get("meshes", []):
            for p in nat["primitives"]:
                for k in p["attributes"]:
                    yield p["attributes"], k
                if "indices" in p:
                    yield p, "indices"
                for m in p.get("targets", []):
                    for k in m:
                        yield m, k
        for s in j.get("skins", []):
            if "inverseBindMatrices" in s:
                yield s, "inverseBindMatrices"
        for a in j.get("animations", []):
            for s in a["samplers"]:
                yield s, "input"
                yield s, "output"

    def packa(self) -> bytes:
        j = self.j
        ordning: dict[int, int] = {}
        for beh, k in self._accessorplatser():
            ordning.setdefault(beh[k], len(ordning))
        for beh, k in self._accessorplatser():
            beh[k] = ordning[beh[k]]
        acc = [None] * len(ordning)
        for gammal, ny in ordning.items():
            acc[ny] = j["accessors"][gammal]
        j["accessors"] = acc
        vyer: dict[int, int] = {}
        for a in acc:
            if "bufferView" in a:
                vyer.setdefault(a["bufferView"], len(vyer))
            if "sparse" in a:
                vyer.setdefault(a["sparse"]["indices"]["bufferView"], len(vyer))
                vyer.setdefault(a["sparse"]["values"]["bufferView"], len(vyer))
        for b in j.get("images", []):
            if "bufferView" in b:
                vyer.setdefault(b["bufferView"], len(vyer))
        ut = bytearray()
        nya_vyer = [None] * len(vyer)
        for gammal, ny in vyer.items():
            data = self._vybytes(gammal)
            ut.extend(bytes((-len(ut)) % 4))
            v = dict(j["bufferViews"][gammal])
            v["byteOffset"] = len(ut)
            v["byteLength"] = len(data)
            nya_vyer[ny] = v
            ut.extend(data)
        for a in acc:
            if "bufferView" in a:
                a["bufferView"] = vyer[a["bufferView"]]
            if "sparse" in a:
                for del_ in ("indices", "values"):
                    a["sparse"][del_]["bufferView"] = vyer[a["sparse"][del_]["bufferView"]]
        for b in j.get("images", []):
            if "bufferView" in b:
                b["bufferView"] = vyer[b["bufferView"]]
        j["bufferViews"] = nya_vyer
        ut.extend(bytes((-len(ut)) % 4))
        j["buffers"] = [{"byteLength": len(ut)}]
        self.b, self.nya = bytes(ut), {}
        js = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        js += b" " * ((-len(js)) % 4)
        return (struct.pack("<4sIIII", b"glTF", 2, 28 + len(js) + len(ut), len(js), 0x4E4F534A) + js
                + struct.pack("<I4s", len(ut), b"BIN\0") + bytes(ut))

    def spara(self, fil: Path) -> None:
        Path(fil).write_bytes(self.packa())
