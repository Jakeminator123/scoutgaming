# Ritar ansiktet framifrån med känd kamera.
# Speglad ur games (motor/bygge/grundperson/portratt/mesh_atlas.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import hashlib, io, json, struct
import numpy as np
from PIL import Image

OUT=Path(__file__).resolve().parent
MODEL=None
W,H=720,820
X_CENTER,Y_CENTER,SPAN=None,None,None


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(data):
    n=struct.unpack_from('<I',data,12)[0]
    return json.loads(data[20:20+n]),data[28+n:]


def readmesh(file):
    g,b=parse(file.read_bytes())
    prim=g['meshes'][0]['primitives'][0]
    def accessor(index):
        ac=g['accessors'][index];v=g['bufferViews'][ac['bufferView']]
        dtype={5126:'<f4',5123:'<u2',5125:'<u4'}[ac['componentType']]
        comp={'VEC2':2,'VEC3':3,'SCALAR':1}[ac['type']]
        itemsize=np.dtype(dtype).itemsize
        return np.ndarray((ac['count'],comp),dtype=dtype,buffer=b,offset=v.get('byteOffset',0)+ac.get('byteOffset',0),
                          strides=(v.get('byteStride',comp*itemsize),itemsize))
    pos=accessor(prim['attributes']['POSITION'])
    norm=accessor(prim['attributes']['NORMAL'])
    uv=accessor(prim['attributes']['TEXCOORD_0'])
    faces=accessor(prim['indices']).reshape(-1,3)
    mat=g['materials'][prim['material']]
    texture=mat['pbrMetallicRoughness']['baseColorTexture']['index']
    image=g['images'][g['textures'][texture]['source']]
    view=g['bufferViews'][image['bufferView']]
    off=view.get('byteOffset',0)
    atlas=np.array(Image.open(io.BytesIO(b[off:off+view['byteLength']])).convert('RGB'))
    return pos,norm,uv,faces,atlas


def barycentrics(tri, width, height):
    x0,y0=np.maximum(np.ceil(tri.min(0)).astype(int),0)
    x1,y1=np.minimum(np.floor(tri.max(0)).astype(int),[width-1,height-1])
    if x1<x0 or y1<y0: return None
    a,b,c=tri
    u,v=b-a,c-a
    det=u[0]*v[1]-u[1]*v[0]
    if abs(det)<1e-7: return None
    ys,xs=np.ogrid[y0:y1+1,x0:x1+1]
    dx,dy=xs-a[0],ys-a[1]
    wb=(dx*v[1]-dy*v[0])/det; wc=(u[0]*dy-u[1]*dx)/det
    wa=1-wb-wc
    jj,ii=np.where((wa>=-1e-6)&(wb>=-1e-6)&(wc>=-1e-6))
    if not len(jj): return None
    return (jj+y0,ii+x0),np.stack((wa[jj,ii],wb[jj,ii],wc[jj,ii]),axis=1)


def camera(vertices,angle):
    theta=np.radians(angle)
    rot=np.array([[np.cos(theta),0,-np.sin(theta)],[0,1,0],[np.sin(theta),0,np.cos(theta)]])
    cam=(vertices-[X_CENTER,Y_CENTER,0])@rot.T
    xy=cam[:,:2]*[W/SPAN,-W/SPAN]+[(W-1)*.5,(H-1)*.5]
    return xy,cam[:,2],rot


def linear_sample(image,xy):
    p=np.clip(xy,0,[image.shape[1]-1.000001,image.shape[0]-1.000001])
    x,y=p.astype(int).T
    fx=(p[:,0]-x)[:,None];fy=(p[:,1]-y)[:,None]
    return (1-fx)*((1-fy)*image[y,x]+fy*image[y+1,x])+fx*((1-fy)*image[y,x+1]+fy*image[y+1,x+1])


def render(mesh,angle):
    pos,norm,uv,faces,atlas=mesh
    xy,depth,rot=camera(pos,angle)
    zbuf=np.full((H,W),-np.inf,dtype=np.float32)
    colors=np.full((H,W,3),[76,80,84],dtype=np.uint8)
    ids=np.flatnonzero((pos[faces,1].max(1)>Y_CENTER-H/W*SPAN/2))
    size=[atlas.shape[1],atlas.shape[0]]
    for idx in ids:
        tri=faces[idx]
        res=barycentrics(xy[tri],W,H)
        if res is None: continue
        ij,bary=res
        z=bary@depth[tri]
        use=z>zbuf[ij]
        if not use.any():continue
        ij=tuple(t[use] for t in ij)
        zbuf[ij]=z[use]
        q=bary[use]@uv[tri] * size -.5
        colors[ij]=linear_sample(atlas,q).round().astype('uint8')
    return colors,zbuf


def prepare():
    mesh=readmesh(MODEL)
    for label,angle in [('front',0),('bak',180)]:
        color,z=render(mesh,angle)
        Image.fromarray(color).save(OUT/('meshy-'+label+'-diagnos.jpg'),quality=95)
    (OUT/'frontkamera.json').write_text(json.dumps(dict(model=MODEL.name,sha256=digest(MODEL.read_bytes()),width=W,height=H,x_center=X_CENTER,y_center=Y_CENTER,horizontal_span=SPAN,front_angle=0,projection='Orthographic +Z facing -Z. Pixel center x=(X-x_center)*W/span+(W-1)/2; y=-(Y-y_center)*W/span+(H-1)/2. Positive world Z near camera.'),indent=2),'utf8')
