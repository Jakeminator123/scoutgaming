# Anpassar skelettet till mätningarna och binder huden vid det.
# Speglad ur games (motor/bygge/grundperson/rigg/bind_mesh.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import itertools
import json
import numpy as np
import armkedja
from surface import Surface
from render_source import sha256, tracking_source

OUT = Path(__file__).resolve().parent
RAW = None
BINARY = None


def intersect(observations):
    rows, values, weights = [], [], []
    for v, uv, confidence in observations:
        axis, center = np.array(v["axes"]), np.array(v["center"])
        loc = (np.array(uv[:2])-576)*[1,-1]/v["scale"] + center[:2]
        rows.extend(axis[:2])
        values.extend(loc)
        weights.extend([confidence]*2)
    a,b,base = np.array(rows),np.array(values),np.array(weights)
    if len(a)<4 or np.linalg.matrix_rank(a)<3:
        raise ValueError("Two independent views required")
    wt = base
    for _ in range(4):
        sol = np.linalg.lstsq(a*wt[:,None],b*wt,rcond=None)[0]
        diff=np.abs(a@sol-b)
        wt=base*np.minimum(1,.012/np.maximum(diff,1e-8))
    return sol


def fit(views, xyz):
    pts, parents, evidence = {}, {}, {}
    def add(name, point, parent, source):
        pts[name] = np.array(point)
        parents[name] = parent
        evidence[name] = source
    def active(v, side):
        if side is None: return 1.
        facing = v["angle"]*(1 if side=="Left" else -1)
        return 1. if facing>=0 else max(.12,1-abs(facing)/70)
    def pose(i, side=None):
        obs=[(v,v["pose"][i],active(v,side)*v["pose"][i][2]) for v in views if "pose" in v and v["pose"][i][2]>.35]
        return intersect(obs)
    def hand(side, j):
        obs=[(v,v["hands"][side][j],active(v,side)) for v in views if side in v.get("hands",{})]
        if len(obs)<2:
            raise ValueError(f"{side} hand matched in only {len(obs)} views")
        return intersect(obs)
    lh,rh = pose(23,"Left"),pose(24,"Right")
    ls,rs = pose(11,"Left"),pose(12,"Right")
    hips=(lh+rh)/2
    shoulders=(ls+rs)/2
    neck=shoulders+np.array([0,.05,0])
    ears=(pose(7,"Left")+pose(8,"Right"))/2
    add("Hips",hips,None,"mid hip joints")
    add("Spine",hips+.34*(shoulders-hips),"Hips","interpolated torso centre")
    add("Chest",hips+.70*(shoulders-hips),"Spine","interpolated torso centre")
    add("Neck",neck,"Chest","shoulder midline with neck offset")
    add("Head",ears+[0,-.07,0],"Neck","ear midpoint to skull base")
    add("HeadTop_End",[ears[0],xyz[:,1].max(),ears[2]],"Head","model crown")
    for side, index, shoulder, hip in (("Left",0,ls,lh),("Right",1,rs,rh)):
        add(side+"Shoulder",shoulders*.82+shoulder*.18,"Chest","clavicle root")
        add(side+"Arm",shoulder,side+"Shoulder","pose shoulder")
        add(side+"ForeArm",pose(13+index,side),side+"Arm","pose elbow")
        wrist=hand(side,armkedja.HAND["handled"])
        add(side+"Hand",wrist,side+"ForeArm","hand wrist")
        for i,n in enumerate(armkedja.FINGRAR):
            start=1+i*len(armkedja.PUNKTER)
            parent=side+"Hand"
            for d,suffix in enumerate(armkedja.PUNKTER):
                name=side+"Hand"+n+suffix
                add(name,hand(side,start+d),parent,"hand landmark from mesh renders")
                parent=name
        add(side+"UpLeg",hip,"Hips","pose hip")
        add(side+"Leg",pose(25+index,side),side+"UpLeg","pose knee")
        add(side+"Foot",pose(27+index,side),side+"Leg","pose ankle")
        toe=pose(31+index,side)
        heel=pose(29+index,side)
        add(side+"ToeBase",toe*.70+heel*.30,side+"Foot","heel to foot index")
        add(side+"Toe_End",toe,side+"ToeBase","foot index")
    return pts, parents, evidence


def consistent_hand_views(views, limit=.05):
    views=[dict(v,hands=dict(v["hands"])) if "hands" in v else v for v in views]
    dropped={}
    for side in ("Left","Right"):
        seen=[v for v in views if side in v.get("hands",{})]
        best=None
        for count in range(len(seen),2,-1):
            for chosen in itertools.combinations(seen,count):
                try:
                    hand=np.array([intersect([(v,v["hands"][side][j],1.) for v in chosen]) for j in range(21)])
                except ValueError:
                    continue
                worst=0.
                for v in chosen:
                    axis,center=np.array(v["axes"]),np.array(v["center"])
                    seen_at=(np.array(v["hands"][side])[:,:2]-576)*[1,-1]/v["scale"]+center[:2]
                    worst=max(worst,float(np.median(np.linalg.norm(hand@axis[:2].T-seen_at,axis=1))))
                if worst<=limit*np.linalg.norm(hand[12]-hand[0]) and (best is None or worst<best[0]):
                    best=(worst,chosen)
            if best is not None:break
        if best is None:
            raise ValueError(f"{side}: inga tre vyer är överens om handens läge.")
        for v in seen:
            if not any(v is kept for kept in best[1]):
                dropped.setdefault(side,[]).append(v["angle"])
                del v["hands"][side]
    return views,dropped


def weights(xyz, pts, parents):
    names=list(pts)
    children={name:[c for c in names if parents[c]==name] for name in names}
    dists=np.full((len(xyz),len(names)), 1e5,np.float32)
    for j,name in enumerate(names):
        ends=children[name]
        if not ends:continue
        if name=="Hips":ends=["Spine"]
        if name=="Chest":ends=["Neck"]
        if name.endswith("Hand"):ends=[name+"Middle1"]
        a=pts[name]
        for end in ends:
            v=pts[end]-a
            t=np.clip(((xyz-a)*v).sum(1)/max(v@v,1e-12),0,1)
            displacement=xyz-(a+t[:,None]*v)
            if name in ("Hips","Spine","Chest"):displacement*= [.74,1,.9]
            gap=(displacement**2).sum(1)
            dists[:,j]=np.minimum(dists[:,j],gap)
        if name in ("Hips","Spine","Chest","Neck","Head"):
            dists[:,j]+=.024**2
        elif "Hand" not in name:
            dists[:,j]+=.014**2
        else:
            dists[:,j]+=.0045**2
    nearest=np.argpartition(dists,4,axis=1)[:,:4]
    distances=np.take_along_axis(dists,nearest,axis=1)
    order=np.argsort(distances,axis=1)
    indices=np.take_along_axis(nearest,order,axis=1)
    selected=np.take_along_axis(distances,order,axis=1)
    coefficients=1/np.maximum(selected,1e-10)**2.5
    coefficients/=coefficients.sum(1)[:,None]
    return indices.astype(np.uint16),coefficients.astype(np.float32)


def run(refine_digits, refine_palm_weights, *, subject):
    consistent_hands=False
    raw=Surface(RAW)
    assert len(raw.parts)==1 and not raw.doc.get("skins")
    node_id,prim,xyz=raw.parts[0]
    assert np.allclose(raw.world[node_id],np.eye(4))
    vs=json.loads((OUT/"tracked.json").read_text("utf-8"))
    model_sha = sha256(RAW)
    tracking = tracking_source(OUT, model_sha, vs, require_bound=True)
    used,dropped_hand_views=vs,{}
    pts,parents,evidence=fit(used,xyz)
    try:
        fitted=refine_digits(pts)
    except ValueError as error:
        if "fingertopparna avviker" not in str(error):raise
        print(f"Reservväg för händerna: {error} Passar om med de handvyer som är överens.",flush=True)
        consistent_hands=True
        used,dropped_hand_views=consistent_hand_views(vs)
        pts,parents,evidence=fit(used,xyz)
        for side,angles in dropped_hand_views.items():
            for name in pts:
                if name.startswith(side+"Hand"):
                    evidence[name]+="; views "+", ".join(f"{a:+g}" for a in angles)+" dropped, they contradict the other views"
        fitted=refine_digits(pts)
    for prefix in fitted:
        for suffix in ("1","2","3","4_End"):
            evidence[prefix+suffix]="own separated finger surface, seeded from multiview measurements"
    tri=raw.accessor(prim["indices"]).reshape(-1,3)
    kalibrering,bas,armar=armkedja.kalibrera(xyz,tri,pts)
    for key in kalibrering["leder"]:
        evidence[key]+=" + calibrated on the person's arm surface"
    jnts,w=weights(xyz,pts,parents)
    names=list(pts)
    jnts,w,palm_counts=refine_palm_weights(xyz,names,np.array(list(pts.values())),jnts,w)
    kalibrering["hud"]=armkedja.avgransa(names,jnts,w,bas,armar)
    nodes=raw.doc["nodes"]
    first=len(nodes)
    for name in names:
        par=parents[name]
        local=pts[name]-(pts[par] if par else 0)
        children=[first+names.index(c) for c in names if parents[c]==name]
        n=dict(name=name,translation=local.tolist())
        if children:n["children"]=children
        nodes.append(n)
    inv=np.tile(np.eye(4,dtype=np.float32),(len(names),1,1))
    inv[:,:3,3]=-np.array(list(pts.values()))
    ibm=raw.add(inv.transpose(0,2,1).copy().reshape(-1,16),5126,"MAT4")
    prim["attributes"]["JOINTS_0"]=raw.add(jnts,5123,"VEC4")
    prim["attributes"]["WEIGHTS_0"]=raw.add(w,5126,"VEC4")
    raw.doc["skins"]=[dict(name=f"{subject or 'Person'}_eget_skelett",joints=list(range(first,first+len(names))),
        skeleton=first,inverseBindMatrices=ibm)]
    nodes[node_id]["skin"]=0
    raw.doc["scenes"][raw.doc.get("scene",0)]["nodes"].append(first)
    raw.save(BINARY)
    got=Surface(BINARY)
    old=Surface(RAW)
    gprim=got.parts[0][1]
    base_prim=old.parts[0][1]
    for attr,acc in base_prim["attributes"].items():
        assert np.array_equal(old.accessor(acc),got.accessor(gprim["attributes"][attr]))
    assert np.array_equal(old.accessor(base_prim["indices"]),got.accessor(gprim["indices"]))
    assert got.binary[:len(old.binary)]==old.binary
    skin=got.doc["skins"][0]
    inv2=got.accessor(skin["inverseBindMatrices"]).reshape(-1,4,4).transpose(0,2,1)
    joint_mats=np.array([got.world[n] for n in skin["joints"]])@inv2
    coords=np.c_[xyz,np.ones(len(xyz))]
    js=got.accessor(gprim["attributes"]["JOINTS_0"])
    ws=got.accessor(gprim["attributes"]["WEIGHTS_0"])
    result=sum(np.einsum("nij,nj->ni",joint_mats[js[:,k]],coords)*ws[:,k,None] for k in range(4))
    bind_err=float(np.max(np.linalg.norm(xyz-result[:,:3],axis=1)))
    assert bind_err<1e-5 and np.max(np.abs(ws.sum(1)-1))<2e-6
    for n in names:
        if n.endswith("_End"):continue
        if not np.any((js==names.index(n))&(ws>.001)):
            raise ValueError("No assigned surface for "+n)
    table=[]
    for i,(n,p) in enumerate(pts.items()):
        pr=parents[n]
        table.append(dict(name=n,parent=pr,node=first+i,joint_index=i,world=p.tolist(),
            rest_length_from_parent=float(np.linalg.norm(p-pts[pr])) if pr else 0,
            vertices_over_10pct=int(np.count_nonzero(((js==i)&(ws>.1)).any(1))),placement=evidence[n]))
    report=dict(raw_sha256=model_sha, glb_sha256=sha256(BINARY), landmarkSource=tracking,
        convention="Scene +Y up, +Z chest forward, +X subject left. Identity node rest rotations, local translations only.",
        joint_count=len(names),vertices=len(xyz),original_buffer_prefix_unchanged=True,bind_max_error=bind_err,
        unit_scale="Mesh scene units, uncalibrated. Height of raw surface "+str(float(np.ptp(xyz[:,1]))),
        tracked_hand_views={s:[v["angle"] for v in vs if s in v.get("hands",{})] for s in ["Left","Right"]},
        fittedFingerSurfaces=fitted,joints=table)
    report["palmWeightVertices"]=palm_counts
    report["armkedja"]=kalibrering
    if consistent_hands:
        report["hand_views_used"]={s:[v["angle"] for v in used if s in v.get("hands",{})] for s in ["Left","Right"]}
        report["hand_views_dropped"]=dropped_hand_views
    (OUT/"rigg.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf-8")
    print(BINARY, len(names), bind_err, flush=True)
