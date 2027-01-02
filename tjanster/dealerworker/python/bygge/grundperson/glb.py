# Läser och skriver dockans 3D-fil, och räknar ledernas matriser.
# Speglad ur games (motor/bygge/grundperson/glb.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
import math
import struct

import numpy as np
from scipy.spatial.transform import Rotation


DTYPE = {5121:"u1", 5123:"<u2", 5125:"<u4", 5126:"<f4"}
COMPONENTS = {"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4,"MAT4":16}
IDENTITY_Q = [0,0,0,1]


def unit(v):
    return v / np.linalg.norm(v)


def align(a,b):
    a,b=unit(a),unit(b)
    cross=np.cross(a,b)
    dot=np.clip(a@b,-1,1)
    if np.linalg.norm(cross) < 1e-8:
        if dot>0: return np.eye(3)
        axis=unit(np.cross(a,np.eye(3)[np.argmin(abs(a))]))
        return Rotation.from_rotvec(math.pi * axis).as_matrix()
    return Rotation.from_rotvec(unit(cross)*math.acos(dot)).as_matrix()


def proper_rotation(m):
    u,_,vt=np.linalg.svd(m[:3,:3])
    return u @ np.diag([1,1,np.linalg.det(u@vt)])@vt


def trs(node):
    if "matrix" in node: return np.array(node["matrix"]).reshape((4,4),order="F")
    m=np.eye(4)
    m[:3,:3]=Rotation.from_quat(node.get("rotation",IDENTITY_Q)).as_matrix() @ np.diag(node.get("scale",[1]*3))
    m[:3,3]=node.get("translation",[0]*3)
    return m


class Glb:
    def __init__(self,path):
        data=path.read_bytes()
        assert struct.unpack_from("<4sII",data)==(b"glTF",2,len(data))
        json_len,kind=struct.unpack_from("<I4s",data,12)
        assert kind==b"JSON"
        self.doc=json.loads(data[20:20+json_len])
        blen,kind=struct.unpack_from("<I4s",data,20+json_len)
        assert kind==b"BIN\0" and len(self.doc["buffers"])==1
        self.bin=bytearray(data[28+json_len:28+json_len+blen])
        self.bin=self.bin[:self.doc["buffers"][0]["byteLength"]]

    def read(self,idx):
        a=self.doc["accessors"][idx]
        view=self.doc["bufferViews"][a["bufferView"]]
        dtype=np.dtype(DTYPE[a["componentType"]])
        dim=COMPONENTS[a["type"]]
        offset=view.get("byteOffset",0)+a.get("byteOffset",0)
        data=np.ndarray((a["count"],dim),dtype=dtype,buffer=self.bin,offset=offset,
                        strides=(view.get("byteStride",dim*dtype.itemsize),dtype.itemsize))
        return data

    def accessor(self,data,kind,component=5126,with_bounds=False):
        a=np.array(data,dtype=DTYPE[component]).reshape(-1,COMPONENTS[kind])
        self.bin.extend(b"\0"*(-len(self.bin)%4))
        views=self.doc["bufferViews"]
        views.append({"buffer":0,"byteOffset":len(self.bin),"byteLength":a.nbytes})
        self.bin.extend(a.tobytes())
        accessor={"bufferView":len(views)-1,"componentType":component,"count":len(a),"type":kind}
        if with_bounds: accessor.update(min=a.min(axis=0).tolist(),max=a.max(axis=0).tolist())
        self.doc["accessors"].append(accessor)
        return len(self.doc["accessors"])-1

    def save(self,path):
        self.doc["buffers"][0]["byteLength"]=len(self.bin)
        text=json.dumps(self.doc,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode()
        text+=b" "*(-len(text)%4)
        binary=self.bin+b"\0"*(-len(self.bin)%4)
        path.write_bytes(struct.pack("<4sIII4s",b"glTF",2,len(text)+len(binary)+28,len(text),b"JSON")+text+
                         struct.pack("<I4s",len(binary),b"BIN\0")+binary)


def hierarchy(nodes):
    parents={child:i for i,n in enumerate(nodes) for child in n.get("children",[])}
    def evaluate(local):
        world=[None]*len(nodes)
        def at(i):
            if world[i] is None:
                world[i]=at(parents[i]) @ local[i] if i in parents else local[i]
            return world[i]
        for i in range(len(nodes)): at(i)
        return world
    return parents,evaluate
