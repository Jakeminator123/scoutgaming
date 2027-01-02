# Ögonlocken, och provet av att de sluter.
# Speglad ur games (motor/bygge/grundperson/ansikte/meshy_ansikte.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from io import BytesIO
import hashlib
import json
from pathlib import Path
import struct

import cv2
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator

OUT=Path(__file__).resolve().parent
BASE=None
EXPECTED=None
LIDS={"eyeBlinkLeft":([263,466,388,387,386,385,384,398,362],[263,249,390,373,374,380,381,382,362]),
      "eyeBlinkRight":([33,246,161,160,159,158,157,173,133],[33,7,163,144,145,153,154,155,133])}
LOWER_BROWS={"eyeBlinkLeft":[276,283,282,295,285],"eyeBlinkRight":[46,53,52,65,55]}
UPPER_BROWS={"eyeBlinkLeft":[300,293,334,296,336],"eyeBlinkRight":[70,63,105,66,107]}
W=800
XMIN=None
YMAX=None
SPAN=None


def read_glb(path):
    raw=path.read_bytes()
    jsize=struct.unpack_from("<I",raw,12)[0]
    j=json.loads(raw[20:20+jsize])
    b=raw[28+jsize:]
    return j,bytearray(b[:j["buffers"][0]["byteLength"]])


def vector(j,b,index):
    acc=j["accessors"][index]
    view=j["bufferViews"][acc["bufferView"]]
    dtype={5126:"<f4",5125:"<u4",5123:"<u2",5121:"u1"}[acc["componentType"]]
    dim={"VEC3":3,"VEC2":2,"SCALAR":1}[acc["type"]]
    return np.ndarray((acc["count"],dim),buffer=b,offset=view.get("byteOffset",0)+acc.get("byteOffset",0),
                      dtype=dtype,strides=(view.get("byteStride",dim*np.dtype(dtype).itemsize),np.dtype(dtype).itemsize)).copy()


def front_xy(pos):
    return np.column_stack(((pos[:,0]-XMIN)*W/SPAN,(YMAX-pos[:,1])*W/SPAN))


def render(j,b,filename,weights=(0,0)):
    prim=j["meshes"][0]["primitives"][0]
    pos=vector(j,b,prim["attributes"]["POSITION"])
    for weight,target in zip(weights,prim.get("targets",[])):
        pos+=weight*vector(j,b,target["POSITION"])
    uv=vector(j,b,prim["attributes"]["TEXCOORD_0"])
    tris=vector(j,b,prim["indices"]).reshape(-1,3)
    idx=j["materials"][prim["material"]]["pbrMetallicRoughness"]["baseColorTexture"]["index"]
    img=j["images"][j["textures"][idx]["source"]];v=j["bufferViews"][img["bufferView"]]
    tex=np.asarray(Image.open(BytesIO(b[v.get("byteOffset",0):v.get("byteOffset",0)+v["byteLength"]])).convert("RGB"))
    xy=front_xy(pos)
    pix=np.zeros((W,W,2),np.float32)
    zbuf=np.full((W,W),-np.inf)
    cut=xy[tris]
    select=(cut.max(1)[:,0]>0)&(cut.min(1)[:,0]<W)&(cut.max(1)[:,1]>0)&(cut.min(1)[:,1]<W)
    for ids in tris[select]:
        coords=xy[ids]
        lo=np.maximum(0,np.ceil(coords.min(0)).astype(int))
        hi=np.minimum(W-1,np.floor(coords.max(0)).astype(int))
        if np.any(lo>hi): continue
        dx,dy=coords[1]-coords[0],coords[2]-coords[0]
        det=dx[0]*dy[1]-dx[1]*dy[0]
        if abs(det)<1e-8:continue
        xv=np.arange(lo[0],hi[0]+1)[None,:]-coords[0,0]
        yv=np.arange(lo[1],hi[1]+1)[:,None]-coords[0,1]
        b1=(xv*dy[1]-yv*dy[0])/det
        b2=(dx[0]*yv-dx[1]*xv)/det
        b0=1-b1-b2
        y=slice(lo[1],hi[1]+1); x=slice(lo[0],hi[0]+1)
        depth=b0*pos[ids[0],2]+b1*pos[ids[1],2]+b2*pos[ids[2],2]
        passed=(b0>=0)&(b1>=0)&(b2>=0)&(depth>zbuf[y,x])
        if not passed.any():continue
        zbuf[y,x][passed]=depth[passed]
        for k in (0,1):
            pix[y,x,k][passed]=(b0*uv[ids[0],k]+b1*uv[ids[1],k]+b2*uv[ids[2],k])[passed]
    pixels=cv2.remap(tex,pix[:,:,0]*tex.shape[1]-.5,pix[:,:,1]*tex.shape[0]-.5,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
    pixels[~np.isfinite(zbuf)]=[36,48,53]
    Image.fromarray(pixels).save(OUT/filename)
    return zbuf


def front():
    assert hashlib.sha256(BASE.read_bytes()).hexdigest()==EXPECTED
    j,b=read_glb(BASE)
    z=render(j,b,"meshy_front.png")
    np.savez_compressed(OUT/"meshy_front_z.npz",z=z.astype("<f4"))

def registered_eye_points():
    folder=OUT.parent/"portratt"
    camera=json.loads((folder/"frontkamera.json").read_text("utf-8"))
    landmark_file=folder/"meshy-frontpunkter.json"
    measured=json.loads(landmark_file.read_text("utf-8"))["points"]
    assert camera["sha256"]==EXPECTED and camera["front_angle"]==0
    w,h=camera["width"],camera["height"]; span=camera["horizontal_span"]
    xy=np.array([[camera["x_center"]+(p["x"]*w-(w-1)/2)*span/w,
                  camera["y_center"]-(p["y"]*h-(h-1)/2)*span/w]
                 if isinstance(p,dict) and p.get("x") is not None and p.get("y") is not None
                 else [np.nan,np.nan] for p in measured]).reshape(-1,2)
    return front_xy(np.column_stack((xy,np.zeros(len(xy))))),hashlib.sha256(landmark_file.read_bytes()).hexdigest()


def visible_surface_hits(positions, triangles, points):
    valid_points=points[np.isfinite(points).all(axis=1)]
    if not len(valid_points):
        return [None]*len(points)
    xy=front_xy(positions)[triangles]
    top_left=xy.min(axis=1)
    bottom_right=xy.max(axis=1)
    region=((top_left<=valid_points.max(axis=0))&(bottom_right>=valid_points.min(axis=0))).all(axis=1)
    triangles,xy,top_left,bottom_right=triangles[region],xy[region],top_left[region],bottom_right[region]
    def hit(point):
        if not np.isfinite(point).all():
            return None
        selected=np.flatnonzero(((top_left<=point)&(point<=bottom_right)).all(axis=1))
        if not len(selected):
            return None
        a,b,c=xy[selected].transpose(1,0,2)
        ab,ac,ap=b-a,c-a,point-a
        area=ab[:,0]*ac[:,1]-ab[:,1]*ac[:,0]
        valid=np.abs(area)>1.e-10
        denominator=np.where(valid,area,1.)
        w1=(ap[:,0]*ac[:,1]-ap[:,1]*ac[:,0])/denominator
        w2=(ab[:,0]*ap[:,1]-ab[:,1]*ap[:,0])/denominator
        weights=np.column_stack([1-w1-w2,w1,w2])
        covered=np.flatnonzero(valid&(weights>=-1.e-7).all(axis=1))
        if not len(covered):
            return None
        candidate_vertices=triangles[selected[covered]]
        front=np.sum(weights[covered]*positions[candidate_vertices,2],axis=1).argmax()
        return candidate_vertices[front],weights[covered[front]]
    return [hit(point) for point in points]


def check_blink_surface(positions, triangles, points, deltas):
    indices=sorted({i for name,(upper,lower) in LIDS.items()
                    for i in LOWER_BROWS[name]+UPPER_BROWS[name]+upper[3:6]+lower[3:6]})
    projected=np.array([points[i] if i<len(points) else [np.nan,np.nan] for i in indices])
    samples={}
    for i,hit in zip(indices,visible_surface_hits(positions,triangles,projected)):
        if hit is None:
            samples[i]=None
        else:
            verts,weights=hit
            samples[i]={name:weights@d[verts] for name,d in deltas.items()}

    def region(indices):
        rows={i:samples[i] for i in indices}
        mm={str(i):float(np.linalg.norm(sum(v.values()))*1000) if v is not None and len(v)==2 else None
            for i,v in rows.items()}
        valid=[x for x in mm.values() if x is not None]
        single={target:max((float(np.linalg.norm(v[target])*1000) for v in rows.values()
                             if v is not None and target in v),default=None) for target in LIDS}
        return {"requested":len(indices),"measured":len(valid),"missing":[int(i) for i,x in mm.items() if x is None],
                "bilateralMm":mm,"bilateralMedianMm":float(np.median(valid)) if valid else None,
                "bilateralMaxMm":max(valid,default=None),"isolatedMaxMm":single}

    limit=.05
    min_closure=.75
    eyes={}
    for name,(upper,lower) in LIDS.items():
        brow=[region(LOWER_BROWS[name]),region(UPPER_BROWS[name])]
        lids_up=region(upper[3:6])
        lids_down=region(lower[3:6])
        rows=brow+[lids_up,lids_down]
        lid=lids_up["bilateralMedianMm"]
        worst=max((x for row in brow for x in [row["bilateralMaxMm"],*row["isolatedMaxMm"].values()]
                   if x is not None),default=None)
        ratio=worst/lid if worst is not None and lid and lid>1.e-6 else None
        closure=[]
        for u,l in zip(upper[3:6],lower[3:6]):
            if not samples[u] or not samples[l] or name not in samples[u] or name not in samples[l]:
                continue
            opening=(points[l,1]-points[u,1])*SPAN/W
            if opening>1.e-6:
                travel=samples[l][name][1]-samples[u][name][1]
                closure.append({"upper":u,"lower":l,"openGapMm":float(opening*1000),
                                "fullWeightGapMm":float((opening-travel)*1000),"reduction":float(travel/opening)})
        median_closure=float(np.median([pair["reduction"] for pair in closure])) if len(closure)==3 else None
        if any(row["measured"]!=row["requested"] for row in rows):
            status="incomplete"
        elif ratio is None:
            status="stationaryLid"
        elif ratio>limit:
            status="browMoves"
        elif median_closure is None or median_closure<min_closure:
            status="insufficientClosure"
        else:
            status="pass"
        eyes[name]={"lowerBrow":brow[0],"upperBrow":brow[1],"upperLidCentre":lids_up,"lowerLidCentre":lids_down,
                    "worstBrowMm":worst,"browToUpperLidRatio":ratio,"centreApertures":closure,
                    "medianApertureReduction":median_closure,"status":status}
    return {"method":"Frontmost triangle at each registered point. Isolated left/right and bilateral full closure in model space; nominal mm.",
            "maxBrowToUpperLidRatio":limit,"minMedianApertureReduction":min_closure,
            "eyes":eyes,"passed":all(x["status"]=="pass" for x in eyes.values())}


def exported_blink_check(model):
    j,b=read_glb(model)
    mesh=j["meshes"][0];p=mesh["primitives"][0]
    positions=vector(j,b,p["attributes"]["POSITION"])
    triangles=vector(j,b,p["indices"]).reshape(-1,3)
    names=mesh.get("extras",{}).get("targetNames",[])
    deltas={n:vector(j,b,p["targets"][names.index(n)]["POSITION"]) for n in LIDS if n in names}
    problem=None
    try:
        points,registration=registered_eye_points()
    except (OSError,ValueError,TypeError,KeyError,AssertionError) as err:
        points=np.empty((0,2));registration=None
        problem=f"{type(err).__name__}: {err}"
    report=check_blink_surface(positions,triangles,points,deltas)
    targets=[i for i,n in enumerate(j.get("nodes",[])) if n.get("mesh")==0]
    weights=[];tangents=[]
    for animation in j.get("animations",[]):
        if "blinkprov" not in animation.get("name","").casefold():
            continue
        for channel in animation["channels"]:
            target=channel["target"]
            if target.get("node") in targets and target["path"]=="weights":
                sampler=animation["samplers"][channel["sampler"]]
                track=vector(j,b,sampler["output"]).reshape(-1,len(names))
                if sampler.get("interpolation")=="CUBICSPLINE":
                    tangents.extend([track[::3],track[2::3]])
                    track=track[1::3]
                weights.append(track)
    values=np.concatenate(weights) if weights else np.empty((0,len(names)))
    peaks=dict(zip(names,values.max(axis=0).tolist())) if len(values) else {}
    all_controls=np.concatenate(weights+tangents) if weights else values
    extras=[n for i,n in enumerate(names) if n not in LIDS and len(all_controls) and np.abs(all_controls[:,i]).max()>1.e-5]
    closes_both=all(n in names for n in LIDS) and bool(np.any((values[:,[names.index(n) for n in LIDS]]>=.99).all(axis=1)))
    report["blinkClip"]={"maxWeights":peaks,"otherActiveShapes":extras,"fullClosureKey":closes_both}
    clip_ok=closes_both and not extras
    report["blinkClip"]["passed"]=clip_ok
    report["passed"]&=clip_ok
    report.update(modelSHA256=hashlib.sha256(model.read_bytes()).hexdigest(),registrationSHA256=registration)
    if problem is not None:
        report["registrationError"]=problem
    return report


def require_blink_check(report):
    if not report["passed"]:
        metrics=[]
        for name,eye in report["eyes"].items():
            measured=sum(eye[row]["measured"] for row in ("lowerBrow","upperBrow"))
            metrics.append(f"{name}: {eye['status']}, {measured}/10 brynpunkter")
        if "blinkClip" in report and not report["blinkClip"]["passed"]:
            metrics.append(f"Blinkklippet har ofullständig stängning eller extra aktiva former {report['blinkClip']['otherActiveShapes']}")
        raise ValueError("Blinkgranskningen behöver korrigering. "+", ".join(metrics))


def brow_guard(pts, name, x, y, upper_lid):
    indices=LOWER_BROWS[name]
    if max(indices)>=len(pts) or not np.isfinite(pts[indices]).all():
        return np.ones_like(y)
    eyebrow=pts[indices]
    eyebrow=eyebrow[np.argsort(eyebrow[:,0])]
    if np.any(np.diff(eyebrow[:,0])<=0):
        return np.ones_like(y)
    boundary=PchipInterpolator(eyebrow[:,0],eyebrow[:,1])(np.clip(x,eyebrow[0,0],eyebrow[-1,0]))
    still=boundary+.35*np.maximum(upper_lid-boundary,0)
    span=upper_lid-still
    gate=np.clip((y-still)/np.maximum(span,1),0,1)
    return np.where(span>1,gate*gate*(3-2*gate),1.0)


def brow_surface_vertices(pos, triangles, points, name):
    row=LOWER_BROWS[name]+UPPER_BROWS[name][::-1]
    if max(row)>=len(points):
        return np.empty(0,dtype=int)
    contour=points[row]
    if not np.isfinite(contour).all():
        return np.empty(0,dtype=int)
    mask=np.zeros((W,W),np.uint8)
    cv2.fillPoly(mask,[np.rint(contour).astype(np.int32)],1)
    ys,xs=np.where(mask)
    samples=np.vstack([contour,np.column_stack([xs,ys])])
    hits=visible_surface_hits(pos,triangles,samples)
    vertices=[hit[0] for hit in hits if hit is not None]
    return np.unique(np.concatenate(vertices)) if vertices else np.empty(0,dtype=int)


def measure_on_mesh(pos, depth, face_floor, triangles):
    pts,hashcode=registered_eye_points()
    mesh=front_xy(pos)
    xi,yi=np.rint(mesh).astype(int).T
    visible=(xi>=0)&(xi<W)&(yi>=0)&(yi<W)
    zref=depth[yi.clip(0,W-1),xi.clip(0,W-1)]
    visible&=np.isfinite(zref)&(np.abs(pos[:,2]-zref)<.012)
    result={}
    counts={}
    seam_groups=np.unique(pos,axis=0,return_inverse=True)[1]
    covers={name:brow_surface_vertices(pos,triangles,pts,name) for name in LIDS}
    frozen=np.isin(seam_groups,seam_groups[np.concatenate(list(covers.values()))])
    for name,(upper,lower) in LIDS.items():
        up=pts[upper];low=pts[lower]
        up=up[np.argsort(up[:,0])];low=low[np.argsort(low[:,0])]
        center=(up[-1,0]+up[0,0])/2
        xx=center+(mesh[:,0]-center)/1.15
        xx=xx.clip(up[0,0],up[-1,0])
        top=PchipInterpolator(up[:,0],up[:,1])(xx)
        bot=PchipInterpolator(low[:,0],low[:,1])(xx)
        height=np.maximum(0,bot-top)
        mid=(top+bot)/2
        margin=.75
        top=mid-margin*height
        bot=mid+margin*height
        gap=bot-top
        seam=top+.74*gap
        y=mesh[:,1]
        closest=np.clip(y,top,bot)
        band=np.maximum(2,.94*gap)
        fade=np.clip(1-np.abs(y-closest)/band,0,1)
        fade=fade*fade*(3-2*fade)
        fade*=brow_guard(pts,name,mesh[:,0],y,top)
        distance=(seam-closest)*1.045*fade
        affected=visible&(gap>1)&(fade>0)
        delta=np.zeros_like(pos)
        delta[affected,1]=-distance[affected]*SPAN/W
        eta=(y-top)/np.maximum(gap,1)
        roll=.0016*np.exp(-((eta+.10)/.27)**2)-.001*np.exp(-((eta-.5)/.29)**2)
        delta[affected,2]=roll[affected]*fade[affected]*np.minimum(1,gap[affected]/20)
        frozen_movers=np.any(delta[frozen]!=0,axis=1).sum()
        delta[frozen]=0
        result[name]=delta
        body_moved=np.linalg.norm(delta[pos[:,1]<face_floor],axis=1).max(initial=0)
        assert body_moved==0
        lengths=np.linalg.norm(delta,axis=1)
        counts[name]={"vertexRecordsMoved":int(np.sum(lengths>1e-6)),"maxMotionModelUnits":float(lengths.max()),
                      "maxDisplacementBelowY070":float(body_moved),"eyeApertureVertexRecords":int(np.sum(affected&(y>top)&(y<bot)))}
        brow_indices=LOWER_BROWS[name]+UPPER_BROWS[name][::-1]
        if max(brow_indices)<len(pts) and np.isfinite(pts[brow_indices]).all():
            counts[name]["browSurfaceVertexRecords"]=int(len(covers[name]))
            counts[name]["movingRecordsPinnedOnBrows"]=int(frozen_movers)
            polygon=pts[brow_indices]
            brow=np.zeros((W,W),np.uint8)
            cv2.fillPoly(brow,[np.rint(polygon).astype(np.int32)],1)
            on_brow=visible&(brow[yi.clip(0,W-1),xi.clip(0,W-1)]>0)
            counts[name]["browVertexRecords"]=int(on_brow.sum())
            counts[name]["maxBrowMotionModelUnits"]=float(lengths[on_brow].max()) if on_brow.any() else None
    return result,counts,hashcode


def add_accessor(j,b,array,kind):
    array=np.ascontiguousarray(array,dtype="<f4")
    b.extend(bytes((-len(b))%4))
    bviews=j["bufferViews"];acc=j["accessors"]
    bviews.append(dict(buffer=0,byteOffset=len(b),byteLength=array.nbytes))
    b.extend(array.tobytes());shaped=array.reshape(len(array),-1)
    acc.append(dict(bufferView=len(bviews)-1,componentType=5126,count=len(array),type=kind,
                    min=shaped.min(0).tolist(),max=shaped.max(0).tolist()))
    return len(acc)-1


def pack(j,b):
    j["buffers"][0]["byteLength"]=len(b);b.extend(bytes((-len(b))%4))
    js=json.dumps(j,separators=(",",":"),ensure_ascii=False).encode("utf-8")
    js+=b" "*((-len(js))%4)
    return struct.pack("<4sIIII",b"glTF",2,28+len(js)+len(b),len(js),0x4e4f534a)+js+struct.pack("<I4s",len(b),b"BIN\0")+b


def eyelids(face_floor):
    assert hashlib.sha256(BASE.read_bytes()).hexdigest()==EXPECTED
    destination=OUT
    source=BASE
    j,b=read_glb(source)
    prim=j["meshes"][0]["primitives"][0]
    original=vector(j,b,prim["attributes"]["POSITION"])
    depth=np.load(OUT/"meshy_front_z.npz")["z"]
    triangles=vector(j,b,prim["indices"]).reshape(-1,3)
    morph,stats,alignment=measure_on_mesh(original,depth,face_floor,triangles)
    pos_hash=hashlib.sha256(original.tobytes()).hexdigest()
    suffix="_v2"
    np.savez_compressed(destination/f"meshy_blink_deltas{suffix}.npz",base_sha256=EXPECTED,position_sha256=pos_hash,
                        mesh=0,primitive=0,**morph)
    prim["targets"]=[{"POSITION":add_accessor(j,b,v,"VEC3")} for v in morph.values()]
    j["meshes"][0]["weights"]=[0,0]
    j["meshes"][0].setdefault("extras",{})["targetNames"]=list(morph)
    j["animations"]=[{"name":"Person_blinkprov","channels":[{"sampler":0,"target":{"node":0,"path":"weights"}}],
                      "samplers":[{"input":add_accessor(j,b,[0,.75,.85,.91,1.09,2],"SCALAR"),
                                  "output":add_accessor(j,b,[0,0,0,0,1,1,1,1,0,0,0,0],"SCALAR"),"interpolation":"LINEAR"}]}]
    dst=destination/f"meshy_blinkprov{suffix}.glb"
    dst.write_bytes(pack(j,b))
    reopened,payload=read_glb(dst)
    re_prim=reopened["meshes"][0]["primitives"][0]
    assert np.array_equal(vector(reopened,payload,re_prim["attributes"]["POSITION"]),original)
    for i,delta in enumerate(morph.values()):
        assert np.array_equal(vector(reopened,payload,re_prim["targets"][i]["POSITION"]),delta)
    render(reopened,payload,destination/"meshy_front_v2.png")
    render(reopened,payload,destination/f"meshy_blink{suffix}.png",(1,1))
    report={"model":dst.name,"base":BASE.name,"originSHA256":EXPECTED,"outputSHA256":hashlib.sha256(dst.read_bytes()).hexdigest(),
            "positionSHA256":pos_hash,"sourceMaterialGLB":source.name,"sourceMaterialSHA256":hashlib.sha256(source.read_bytes()).hexdigest(),
            "neutralPositionsByteIdentical":True,"registrationSHA256":alignment,
            "frontDepthSHA256":hashlib.sha256((OUT/"meshy_front_z.npz").read_bytes()).hexdigest(),"targets":stats,
            "durationS":2,"fullClosureTimeS":.85,"note":"Analytic lid-compression morph on original surface. No distinct globes, mouth controls or actor-captured motion.",
            "review":{"renderer":"Local CPU textured triangle rasterizer with z-buffer and bilinear base-color lookup",
                      "view":f"Orthographic +Z; {W}x{W}, x_min={XMIN}, y_max={YMAX}, span={SPAN}; uses raw base color",
                      "neutral":f"meshy_front{suffix}.png","closed":f"meshy_blink{suffix}.png"}}
    report["browIsolation"]=exported_blink_check(dst)
    (destination/f"meshy_blink_kontroll{suffix}.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
    require_blink_check(report["browIsolation"])
    print(json.dumps(stats))
