# Ansiktets uttryck som former på personens egen yta.
# Speglad ur games (motor/bygge/grundperson/ansikte/bygg_mimik.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import hashlib
import json
from pathlib import Path
import sys

import numpy as np

OUT = Path(__file__).resolve().parent
sys.path.insert(0, str(OUT.parent / "ansikte"))
from meshy_ansikte import W, XMIN, YMAX, SPAN, add_accessor, front_xy, pack, read_glb, registered_eye_points, vector

BASE = None
BASE_SHA = None
POSITION_SHA = None
MODEL = None
TIMELINE = None
PRESETS = {
    "neutral": ("Vila", {}),
    "mjukt_leende": ("Mjukt leende", {"mouthSmileLeft": .72, "mouthSmileRight": .66,
                                      "cheekSquintLeft": .38, "cheekSquintRight": .30}),
    "snedleende": ("Snedleende", {"mouthSmileLeft": .90, "mouthSmileRight": .10,
                                 "cheekSquintLeft": .33, "browOuterUpRight": .30}),
    "koncentrerad": ("Koncentrerad", {"browDownLeft": .62, "browDownRight": .72,
                                     "cheekSquintLeft": .25, "cheekSquintRight": .30,
                                     "mouthPressLeft": .28, "mouthPressRight": .32}),
    "orolig": ("Orolig", {"browInnerUp": .77, "mouthFrownLeft": .54, "mouthFrownRight": .46,
                         "browOuterUpLeft": .07, "cheekSquintRight": .07}),
    "latt_kisning": ("Lätt kisning", {"cheekSquintLeft": .80, "cheekSquintRight": .72,
                                    "browDownLeft": .14, "browDownRight": .12}),
    "spanda_lappar": ("Spända läppar", {"mouthPressLeft": .92, "mouthPressRight": .85,
                                       "mouthFrownRight": .12}),
    "putning": ("Putning", {"mouthPucker": .86, "browInnerUp": .10}),
}


def sha(b):
    return hashlib.sha256(b).hexdigest()


def ease(v):
    x=np.clip(v,0,1)
    return x*x*(3-2*x)


def deformations(pos, face_limits):
    pixels,alignment=registered_eye_points()
    landmarks=np.column_stack((XMIN+pixels[:,0]*SPAN/W,YMAX-pixels[:,1]*SPAN/W))
    depth=np.load(OUT.parent / "ogonlock/meshy_front_z.npz")["z"]
    xy=front_xy(pos)
    xi,yi=np.rint(xy).astype(int).T
    valid=(xi>=0)&(xi<W)&(yi>=0)&(yi<W)
    front=depth[np.clip(yi,0,W-1),np.clip(xi,0,W-1)]
    visible=valid & np.isfinite(front)
    seen=np.zeros(len(pos))
    seen[visible]=ease((.030-np.abs(pos[visible,2]-front[visible]))/.014)
    low, high = face_limits
    seen*=ease((pos[:,1]-low)/.011)*ease((high-pos[:,1])/.022)
    x,y=pos[:,:2].T
    mid_x=landmarks[168,0]
    lip_y=(landmarks[13,1]+landmarks[14,1])/2
    def bell(center,rx,ry):
        cx,cy=center
        r2=((x-cx)/rx)**2+((y-cy)/ry)**2
        return np.exp(-.5*r2)*ease((9-r2)/3)
    def shift(a,dx=0.,dy=0.,dz=0.):
        return np.stack(np.broadcast_arrays(a*dx,a*dy,a*dz),axis=1)
    out={}
    lips=bell([mid_x,lip_y],.031,.016)
    lx=x-mid_x
    bredd=max(abs(landmarks[291,0]-mid_x),abs(landmarks[61,0]-mid_x))
    mitt=bell([mid_x,lip_y],max(.012,.67*bredd),.018)
    under=mitt*np.clip(lip_y-y,0,.012)*.09
    flank={}
    for label,sign,corner,cheek,outereye,innereye,lowerlid,outerbrow,innerbrow in [
        ("Left",1,291,425,263,362,374,293,336),
        ("Right",-1,61,205,33,133,145,63,107)
    ]:
        side=ease(sign*(x-mid_x)/.015)
        half=.5+.5*sign*np.tanh((x-mid_x)/.008)
        corner_face=bell(landmarks[corner],.017,.018)*half
        cheek_face=bell(landmarks[cheek],.024,.021)*side
        out["mouthSmile"+label]=(shift(corner_face,.0056*sign,.0068,-.0008)+
                                  shift(half,dy=.00075*mitt+under)+
                                  shift(cheek_face,.0013*sign,.0030,.0019))
        yttre=landmarks[corner]+[sign*.16*bredd,0.]
        sorg=bell(yttre,.018,.021)*half
        out["mouthFrown"+label]=(shift(sorg,.0007*sign,-.0049,0.)+
                                  shift(half,dy=-.0019*mitt+under))
        out["mouthPress"+label]=shift(lips*half,-.018*lx,-.49*(y-lip_y),-.0018)
        lo=landmarks[lowerlid];oc=landmarks[outereye];ic=landmarks[innereye]
        lower_line=lo[1]+(x-lo[0])*(oc[1]-ic[1])/(oc[0]-ic[0])
        guard=ease((lower_line+.0083-y)/.009)
        lower_pad=bell([lo[0],lo[1]-.0025],.0185,.0085)*guard
        malar=bell([lo[0]+.006*sign,lo[1]-.015],.024,.014)*guard
        out["cheekSquint"+label]=(shift(lower_pad,.0006*sign,.00475,.0010)+
                                  shift(malar,.0006*sign,.00270,.0017))
        inner=landmarks[innerbrow];outer=landmarks[outerbrow]
        brow_y=(inner[1]+outer[1])/2
        brow_guard=ease((y-(lo[1]+.0125))/.011)
        brow_guard*=ease((max(inner[1],outer[1])+.032-y)/.025)
        brow_guard*=ease((.022-sign*(x-outer[0]))/.015)
        medial=bell([inner[0]+.008*sign,brow_y-.0028],.021,.014)*brow_guard
        lateral=bell([outer[0]-.002*sign,outer[1]-.001],.018,.014)*brow_guard
        out["browDown"+label]=shift(medial,-.0031*sign,-.0072,.0007)+shift(lateral,-.0007*sign,-.0019,0.)
        out["browOuterUp"+label]=shift(lateral,.0013*sign,.0065,.0006)
        flank[label]=shift(bell([inner[0],inner[1]-.002],.016,.016)*brow_guard,
                           -.00045*sign,.0070,.0009)
    out["browInnerUp"]=flank["Left"]+flank["Right"]
    cushion=bell([mid_x,lip_y],bredd*.92,.014)
    out["mouthPucker"]=shift(cushion,-.27*lx,.13*(y-lip_y),.0092)+shift(
        bell([mid_x,landmarks[17,1]-.006],.020,.010),0.,.0018,.0014)
    for key in out:
        out[key]=(out[key]*seen[:,None]).astype("<f4")
        out[key][np.linalg.norm(out[key],axis=1)<.000007]=0
    return out,landmarks,seen,alignment


def glb_sparse(j,b,array):
    array=np.asarray(array,dtype="<f4")
    idx=np.flatnonzero(np.any(array!=0,axis=1)).astype("<u2" if len(array)<65536 else "<u4")
    assert len(idx)>0
    def view(blob):
        b.extend(bytes((-len(b))%4));i=len(j["bufferViews"])
        j["bufferViews"].append({"buffer":0,"byteOffset":len(b),"byteLength":len(blob)})
        b.extend(blob);return i
    ref={"componentType":5126,"count":len(array),"type":"VEC3",
         "min":array.min(0).tolist(),"max":array.max(0).tolist(),
         "sparse":{"count":len(idx),"indices":{"bufferView":view(idx.tobytes()),"componentType":5123 if idx.itemsize==2 else 5125},
                   "values":{"bufferView":view(array[idx].tobytes())}}}
    j["accessors"].append(ref);return len(j["accessors"])-1


def normalized(rows):
    return rows/np.maximum(np.linalg.norm(rows,axis=1,keepdims=True),1e-14)


def surface_normals(pos,tri,groups,count):
    face=np.cross(pos[tri[:,1]]-pos[tri[:,0]],pos[tri[:,2]]-pos[tri[:,0]])
    result=np.zeros((count,3),float)
    for col in range(3):np.add.at(result,groups[tri[:,col]],face)
    return normalized(result)[groups],face


def normal_delta(before,after,source):
    v=np.cross(before,after);cos=np.sum(before*after,axis=1)
    cross=np.cross(v,source)
    result=normalized(source+cross+np.cross(v,cross)/np.maximum(1+cos[:,None],1e-7))-source
    result[np.linalg.norm(result,axis=1)<.00003]=0
    return result.astype("<f4")


def stabilize_thin_faces(pos,tri,base_cross,delta,groups,seen):
    protected=np.zeros(int(groups.max())+1,dtype=bool)
    protected[groups[seen==0]]=True
    for _ in range(32):
        deformed=(pos+delta)[tri]
        changed=np.cross(deformed[:,1]-deformed[:,0],deformed[:,2]-deformed[:,0])
        invalid=np.where((base_cross*changed).sum(1)<-1e-13)[0]
        if not len(invalid):return 0
        for i in invalid:
            ids=tri[i]
            pts=pos[ids]
            lengths=np.sum((pts-np.roll(pts,-1,axis=0))**2,axis=1)
            edge=int(np.argmax(lengths))
            a,b,c=ids[edge],ids[(edge+1)%3],ids[(edge+2)%3]
            alpha=np.clip((pos[c]-pos[a])@(pos[b]-pos[a])/lengths[edge],0,1)
            if protected[groups[c]]:
                for group in np.unique(groups[[a,b]]):
                    if not protected[group]:
                        delta[groups==group]*=.5
            else:
                delta[groups==groups[c]]=delta[a]+alpha*(delta[b]-delta[a])
    damped=set()
    for _ in range(40):
        deformed=(pos+delta)[tri]
        changed=np.cross(deformed[:,1]-deformed[:,0],deformed[:,2]-deformed[:,0])
        invalid=np.where((base_cross*changed).sum(1)<-1e-13)[0]
        if not len(invalid):break
        for group in np.unique(groups[tri[invalid].ravel()]):
            delta[groups==group]*=.5
            damped.add(int(group))
    return int(np.isin(groups,list(damped)).sum()) if damped else 0


def append_expression_animation(j,b,names):
    keys,weight_rows,review=[],[],{}
    rows={key:np.array([values.get(name,0) for name in names]) for key,(_,values) in PRESETS.items()}
    start=0.;prior=rows["neutral"]
    for key,row in rows.items():
        if key=="neutral":
            keys.extend([0.,.58]);weight_rows.extend([row,row]);review[key]=.26;start=.58
        else:
            for f in (.2,.4,.6,.8,1.):
                keys.append(start+.53*f);weight_rows.append(prior+(row-prior)*ease(f))
            keys.append(start+1.23);weight_rows.append(row);review[key]=round(start+.81,3);start+=1.23
        prior=row
    for f in (.2,.4,.6,.8,1.):
        keys.append(start+.60*f);weight_rows.append(prior*(1-ease(f)))
    keys.append(start+.90);weight_rows.append(rows["neutral"])
    inp=add_accessor(j,b,keys,"SCALAR");out=add_accessor(j,b,np.array(weight_rows).ravel(),"SCALAR")
    j["animations"].append({"name":TIMELINE,"samplers":[{"input":inp,"output":out,"interpolation":"LINEAR"}],
                            "channels":[{"sampler":0,"target":{"node":0,"path":"weights"}}]})
    return review,keys[-1]


def build(subject, face_limits):
    assert sha(BASE.read_bytes())==BASE_SHA
    j,b=read_glb(BASE);base_bin=bytes(b)
    mesh=j["meshes"][0];prim=mesh["primitives"][0]
    pos=vector(j,b,prim["attributes"]["POSITION"])
    source_norm=normalized(vector(j,b,prim["attributes"]["NORMAL"]))
    tri=vector(j,b,prim["indices"]).reshape(-1,3)
    assert sha(pos.tobytes())==POSITION_SHA and len(mesh["primitives"])==1
    base_names=list(mesh["extras"]["targetNames"]);assert base_names==["eyeBlinkLeft","eyeBlinkRight"]
    out,landmarks,seen,alignment=deformations(pos, face_limits)
    names=base_names+list(out)
    groups=np.unique(pos,axis=0,return_inverse=True)[1]
    geo_norm,face_before=surface_normals(pos,tri,groups,groups.max()+1)
    measurements={}
    zero_normal=len(j["accessors"])
    j["accessors"].append({"componentType":5126,"count":len(pos),"type":"VEC3",
                           "min":[0,0,0],"max":[0,0,0]})
    for target in prim["targets"]:
        target.setdefault("NORMAL",zero_normal)
    for name,delta in out.items():
        damped=stabilize_thin_faces(pos,tri,face_before,delta,groups,seen)
        after,face_after=surface_normals(pos+delta,tri,groups,groups.max()+1)
        nd=normal_delta(geo_norm,after,source_norm)
        p_idx=glb_sparse(j,b,delta);n_idx=glb_sparse(j,b,nd)
        prim["targets"].append({"POSITION":p_idx,"NORMAL":n_idx})
        length=np.linalg.norm(delta,axis=1)
        measurements[name]={"movingVertexRecords":int(np.count_nonzero(length)),
                            "changedNormalRecords":int(np.count_nonzero(np.linalg.norm(nd,axis=1))),
                            "maxDisplacementModelUnits":round(float(length.max()),7),
                            "faceOrientationReversals":int(np.sum((face_before*face_after).sum(1)<-1e-13)),
                            **({"dampedVertexRecords":damped} if damped else {})}
    mesh["weights"]=[0.]*len(names);mesh["extras"]["targetNames"]=names
    padded={}
    preserved=[]
    for clip in j["animations"]:
        old_count=len(clip["channels"])
        for ch in clip["channels"]:
            if ch["target"]!={"node":0,"path":"weights"}:continue
            sm=clip["samplers"][ch["sampler"]];old=sm["output"]
            original=vector(j,b,old).reshape(-1,len(base_names))
            if old not in padded:
                w=np.zeros((len(original),len(names)),"<f4");w[:,:len(base_names)]=original
                padded[old]=add_accessor(j,b,w.ravel(),"SCALAR")
            sm["output"]=padded[old]
            reread=vector(j,b,sm["output"]).reshape(-1,len(names))
            assert np.array_equal(reread[:,:2],original) and not reread[:,2:].any()
        preserved.append({"name":clip["name"],"channels":old_count})
    review,duration=append_expression_animation(j,b,names)
    MODEL.write_bytes(pack(j,b))
    reopened,payload=read_glb(MODEL)
    assert payload[:len(base_bin)]==base_bin
    data={"subject":subject,"model":MODEL.name,"modelSHA256":sha(MODEL.read_bytes()),
          "input":BASE.name,"inputSHA256":BASE_SHA,"basePositionSHA256":POSITION_SHA,
          "alignmentSHA256":alignment,"oldBinaryPreserved":True,
          "newTargetCount":len(out),"targetCount":len(names),"targets":measurements,
          "preservedAnimations":preserved,"expressionClip":TIMELINE,"clipDurationS":round(duration,3),
          "timesS":review,"bodyVertexRecordsOutsideFaceMoved":int(sum(np.count_nonzero(d[seen==0]) for d in out.values())),
          "method":"View/depth-gated deformations in the paid mesh's own local space. Landmark-specific lip corners, closed seam, cheek pad, orbit and brow positions; compact smooth fields. Shape-normal deltas preserve existing custom normals. Expression magnitudes and timing are designed, not sampled from video."}
    (OUT/"mimik-kvitto.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    presets={"subject":subject,"modelSHA256":data["modelSHA256"],"mesh":0,"node":0,
             "targetNames":names,"clip":TIMELINE,"presets":{key:{"label":label,"weights":weights,"timeS":review[key]}
                 for key,(label,weights) in PRESETS.items()}}
    (OUT/"mimik-presets.json").write_text(json.dumps(presets,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps({k:data[k] for k in ("modelSHA256","targetCount","clipDurationS","timesS")},ensure_ascii=False))
