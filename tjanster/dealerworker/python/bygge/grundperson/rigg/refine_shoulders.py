# Jämnar ut armens vikter genom armhålan.
# Speglad ur games (motor/bygge/grundperson/rigg/refine_shoulders.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve

def ramp(x):
    x=np.clip(x,0,1)
    return x*x*(3-2*x)

def surface_selection(xyz,triangles,arm_pivot):
    _,vmap,reindex=np.unique(np.round(xyz,5),axis=0,return_index=True,return_inverse=True)
    pos=xyz[vmap]; x,y=abs(pos[:,0]),pos[:,1]
    tri=reindex[triangles]
    edges=np.unique(np.sort(np.concatenate([tri[:,[0,1]],tri[:,[0,2]],tri[:,[1,2]]]),axis=1),axis=0)
    a,b=edges.T
    length=np.maximum(np.linalg.norm(pos[a]-pos[b],axis=1),.0005)
    adj=sp.csr_matrix((1/length,(a,b)),shape=(len(pos),len(pos)))
    adj=adj+adj.T
    total=np.asarray(adj.sum(1)).ravel()
    lap=sp.diags(total)-adj
    shoulder_x,shoulder_y=arm_pivot[:2]
    split=np.interp(y,[-.16,.10,.22,.30,.34],[.32,.256,.224,.201,.192])
    torso=(x<split)&(y<.321)
    sleeve=(x>split)&(y<.321)
    inside=(x<(shoulder_x-.077)) | (y>shoulder_y+.103) | (y<-.16)
    outside=(x>(shoulder_x+.053))&(y<shoulder_y+.018)
    anchor=torso|sleeve|inside|outside
    fixed=(sleeve|outside).astype(float)
    fixed[inside]=0.
    boundary=~anchor
    sol=fixed.copy()
    sol[boundary]=spsolve(lap[boundary][:,boundary].tocsc(), -(lap[boundary][:,anchor]@fixed[anchor]))
    return np.clip(sol[reindex],0,1)

def shoulder_coordinates(points, rig):
    joints = {row["name"]:np.asarray(row["world"]) for row in rig["joints"]}
    middle = (joints["LeftArm"] + joints["RightArm"]) * .5
    width = joints["LeftArm"][0] - joints["RightArm"][0]
    height = middle[1] - joints["Hips"][1]
    if min(width,height) <= 0:
        raise ValueError("Shoulder orientation or torso height invalid in fitted rig")
    return (points - middle) * [.403/width, .545/height, .403/width] + [0,.560,0]


def new_weights(g,rig):
    prim=g.doc["meshes"][0]["primitives"][0]; attr=prim["attributes"]
    xyz=g.read(attr["POSITION"]).copy()
    tri=g.read(prim["indices"]).reshape(-1,3)
    js=g.read(attr["JOINTS_0"]).copy(); w=g.read(attr["WEIGHTS_0"]).copy()
    jrows=rig["joints"]; n=len(jrows)
    orig=np.zeros((len(xyz),n),float); row=np.arange(len(xyz))[:,None]
    np.add.at(orig,(row,js),w)
    d=orig.copy()
    names={j["name"]:j["joint_index"] for j in jrows}
    pos={j["name"]:np.array(j["world"]) for j in jrows}
    reference = shoulder_coordinates(xyz,rig)
    pivot = shoulder_coordinates(pos["LeftArm"],rig)
    arm_frac=surface_selection(reference,tri,pivot)
    if not np.isfinite(arm_frac).all():
        raise ValueError("Axelns yta saknar en sammanhängande väg till riggens stöd.")
    hands = np.array(["Hand" in row["name"] for row in jrows])
    preserve_hand = (hands[js]*w).sum(axis=1) > .5
    for side,sign in [("Left",1),("Right",-1)]:
        x,y=reference[:,0]*sign,reference[:,1]
        region=(x>0)&(y>-.155)&(y<.72)&((y>.08)|(x<.255))&~preserve_hand
        arm,fore=names[side+"Arm"],names[side+"ForeArm"]
        group=d[:,arm]+d[:,fore]
        chest=names["Chest"]
        a=pos[side+"Arm"]; e=pos[side+"ForeArm"]; axis=e-a; axis/=np.linalg.norm(axis)
        t=(xyz-e)@axis
        near=ramp((t+.052)/.105)
        fore_share=np.where(group>.48,d[:,fore]/np.maximum(group,1e-8),near)
        target=arm_frac.copy()
        blend=ramp((y-.065)/.055)
        inner_trunk=1-ramp((x-.22)/.06)
        blend=np.maximum(blend,inner_trunk)
        target=blend*target+(1-blend)*group
        influence=np.where(region,target,group)
        obs=d.copy(); obs[:,[arm,fore]]=0
        spare=obs.sum(1)
        denom=np.maximum(spare,1e-8)
        after=obs*((1-influence)/denom)[:,None]
        after[spare<1e-8,chest]=1-influence[spare<1e-8]
        after[:,arm]=influence*(1-fore_share);after[:,fore]=influence*fore_share
        d[region]=after[region]
    ids=np.argsort(d,axis=1)[:,-4:][:,::-1].astype(js.dtype)
    val=np.take_along_axis(d,ids,axis=1)
    val=(val/val.sum(1)[:,None]).astype(w.dtype)
    x,y=reference[:,:2].T
    changed=(abs(x)>.00001)&(y>-.155)&(y<.72)&((y>.08)|(abs(x)<.255))&~preserve_hand
    ids[~changed]=js[~changed];val[~changed]=w[~changed]
    import armkedja
    bas,armar,_=armkedja.dela(xyz,tri,pos)
    armkedja.avgransa([j["name"] for j in jrows],ids,val,bas,armar)
    return ids,val
