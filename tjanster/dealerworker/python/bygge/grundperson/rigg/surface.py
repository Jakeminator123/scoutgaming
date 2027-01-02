# Läser ytan och ritar den från en känd vinkel.
# Speglad ur games (motor/bygge/grundperson/rigg/surface.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import io
import json
import struct
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.spatial.transform import Rotation


TYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Surface:
    def __init__(self, path):
        self.path = Path(path)
        raw = self.path.read_bytes()
        magic, version, length, n, kind = struct.unpack_from('<4sIIII', raw)
        if (magic, version, length, kind) != (b'glTF', 2, len(raw), 0x4e4f534a):
            raise ValueError('Unexpected GLB header')
        self.doc = json.loads(raw[20:20+n])
        size, kind = struct.unpack_from('<II', raw, 20+n)
        if kind != 0x004e4942 or size + 28 + n != len(raw):
            raise ValueError('Expected embedded binary chunk')
        self.binary = bytearray(raw[28+n:28+n+self.doc['buffers'][0]['byteLength']])
        self.world = {}
        self.parts = []
        self.images = {}
        for i in self.doc['scenes'][self.doc.get('scene', 0)]['nodes']:
            self.visit(i, np.eye(4))

    def accessor(self, i, *, writable=False):
        a = self.doc['accessors'][i]
        v = self.doc['bufferViews'][a['bufferView']]
        dt = np.dtype(TYPES[a['componentType']])
        w = WIDTH[a['type']]
        view = np.ndarray((a['count'], w), dtype=dt, buffer=self.binary,
                          offset=v.get('byteOffset', 0)+a.get('byteOffset', 0),
                          strides=(v.get('byteStride', w*dt.itemsize), dt.itemsize))
        return view if writable else view.copy()

    def visit(self, index, parent):
        node = self.doc['nodes'][index]
        if 'matrix' in node:
            m = np.array(node['matrix']).reshape(4, 4).T
        else:
            m = np.eye(4)
            m[:3,:3] = Rotation.from_quat(node.get('rotation', [0,0,0,1])).as_matrix() @ np.diag(node.get('scale',[1,1,1]))
            m[:3,3] = node.get('translation', [0,0,0])
        m = parent @ m
        self.world[index] = m
        if 'mesh' in node:
            for prim in self.doc['meshes'][node['mesh']]['primitives']:
                attrs = prim['attributes']
                xyz = self.accessor(attrs['POSITION']) @ m[:3,:3].T + m[:3,3]
                self.parts.append((index, prim, xyz))
        for child in node.get('children', []):
            self.visit(child, m)

    def material_image(self, prim):
        pbr = self.doc['materials'][prim.get('material',0)].get('pbrMetallicRoughness', {})
        idx = pbr.get('baseColorTexture', {}).get('index')
        if idx is None:
            return None
        source = self.doc['textures'][idx]['source']
        if source not in self.images:
            v = self.doc['bufferViews'][self.doc['images'][source]['bufferView']]
            start = v.get('byteOffset', 0)
            self.images[source] = np.asarray(Image.open(io.BytesIO(self.binary[start:start+v['byteLength']])).convert('RGB'))
        return self.images[source]

    def add(self, arr, gltype, kind):
        self.binary.extend(bytes((-len(self.binary))%4))
        arr = np.ascontiguousarray(arr, dtype=TYPES[gltype])
        index = len(self.doc['bufferViews'])
        self.doc['bufferViews'].append(dict(buffer=0, byteOffset=len(self.binary), byteLength=arr.nbytes))
        self.binary.extend(arr.tobytes())
        accessors = self.doc['accessors']
        accessors.append(dict(bufferView=index, componentType=gltype, count=len(arr), type=kind))
        return len(accessors)-1

    def save(self, path):
        self.doc['buffers'][0]['byteLength'] = len(self.binary)
        payload = json.dumps(self.doc, separators=(',',':'),ensure_ascii=False).encode('utf-8')
        payload += b' '*((-len(payload))%4)
        data = self.binary + bytes((-len(self.binary))%4)
        with Path(path).open('wb') as f:
            f.write(struct.pack('<4sIIII', b'glTF',2,28+len(payload)+len(data),len(payload),0x4e4f534a))
            f.write(payload)
            f.write(struct.pack('<II',len(data),0x004e4942))
            f.write(data)


def projection(surface, angle, image_size=1152):
    theta = np.deg2rad(angle)
    axes = np.array([[np.cos(theta),0,-np.sin(theta)], [0,1,0], [np.sin(theta),0,np.cos(theta)]])
    points = np.concatenate([xyz for _,_,xyz in surface.parts]) @ axes.T
    center = (points.min(axis=0)+points.max(axis=0))/2
    scale = image_size*0.89/max(np.ptp(points[:,:2], axis=0))
    canvas = np.full((image_size,image_size,3), 183, dtype=np.uint8)
    all_pixels, all_depth, all_colors = [], [], []
    for _, prim, xyz in surface.parts:
        tri = surface.accessor(prim['indices']).reshape(-1,3)
        view = xyz @ axes.T - center
        uv = surface.accessor(prim['attributes']['TEXCOORD_0'])
        texture = surface.material_image(prim)
        pixels = np.rint(view[:,:2]*[scale,-scale]+image_size/2).astype(np.int32)
        colors = np.tile([140,145,150], (len(tri),1))
        if texture is not None:
            h,w = texture.shape[:2]
            uv_tri = np.clip(uv[tri].mean(1),0,1)
            colors = texture[(uv_tri[:,1]*(h-1)).astype(int), (uv_tri[:,0]*(w-1)).astype(int)]
        all_pixels.append(pixels[tri]); all_depth.append(view[tri,2].mean(1)); all_colors.append(colors)
    polys = np.concatenate(all_pixels); colors=np.concatenate(all_colors)
    for n in np.argsort(np.concatenate(all_depth)):
        cv2.fillConvexPoly(canvas,polys[n],colors[n].tolist())
    return canvas, axes, center, scale
