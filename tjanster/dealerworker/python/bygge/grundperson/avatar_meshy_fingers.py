# Flyttar en fingerled som hamnat fel in i sitt eget finger.
# Speglad ur games (motor/bygge/grundperson/avatar_meshy_fingers.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree


DIGITS=("Pinky","Ring","Middle","Index","Thumb")


def refine(positions, triangles, joints):
    tree=cKDTree(positions)
    evidence={}
    for side in ("Left","Right"):
        hand=side+"Hand"
        wrist=joints[hand]
        tips=np.array([joints[hand+d+"4_End"] for d in DIGITS])
        errors=tree.query(tips)[0]
        forward=tips[2]-wrist
        length=np.linalg.norm(forward)
        forward=forward/length
        axis=joints[hand+"Index1"]-joints[hand+"Pinky1"]
        axis-=forward*(axis@forward)
        axis/=np.linalg.norm(axis)
        replace=errors>.06*length
        if not np.any(replace):continue
        region=tree.query_ball_point(wrist,1.30*length)
        local=positions[region]-wrist
        ahead=local@forward
        radius=np.linalg.norm(local-ahead[:,None]*forward,axis=1)
        remap=np.full(len(positions),-1)
        remap[region]=np.arange(len(region))
        tri=remap[triangles]
        tri=tri[(tri>=0).all(axis=1)]
        edges=np.concatenate((tri[:,:2],tri[:,1:],tri[:,[0,2]]))
        groups=[]
        for plane in np.arange(.52,.78,.015)*length:
            eligible=(ahead>plane)&(radius<.52*length)
            ids=np.flatnonzero(eligible)
            links=edges[eligible[edges].all(axis=1)]
            short=np.full(len(region),-1)
            short[ids]=np.arange(len(ids))
            pairs=short[links]
            graph=coo_matrix((np.ones(len(pairs)),tuple(pairs.T)),shape=(len(ids),len(ids))).tocsr()
            _,labels=connected_components(graph,directed=False)
            groups=[ids[labels==k] for k in np.flatnonzero(np.bincount(labels)>14)]
            groups=[g for g in groups if np.ptp(ahead[g])>.035*length]
            if len(groups)==5:break
        if len(groups)!=5:
            raise ValueError(f"{side}: fingertopparna avviker från modellen och fem separata fingrar kunde inte lokaliseras.")
        tip=lambda g:np.mean(local[g[ahead[g]>ahead[g].max()-.009*length]],axis=0)
        groups.sort(key=lambda g:tip(g)@axis)
        for i in np.flatnonzero(replace):
            name=hand+DIGITS[i]
            group=groups[i]
            end=tip(group)
            delta=end@forward-(tips[i]-wrist)@forward
            start=local[group[ahead[group]<plane+.028*length]].mean(axis=0)
            mid=local[group[abs(ahead[group]-(plane+.065*length))<.021*length]]
            if not len(mid):raise ValueError("Ingen mätbar riktning på "+name)
            slope=mid.mean(axis=0)-start
            slope/=max(slope@forward,.002*length)
            for suffix in ("1","2","3"):
                key=name+suffix
                level=(joints[key]-wrist)@forward+delta
                section=local[group[np.abs(ahead[group]-level)<.018*length]]
                fitted=section.mean(axis=0) if len(section) else start+slope*(level-start@forward)
                joints[key]=wrist+fitted
            joints[name+"4_End"]=wrist+end
            evidence[name]={"priorTipSurfaceDistance":float(errors[i]),
                            "fittedTipSurfaceDistance":float(tree.query(wrist+end)[0]),"surfaceVertices":len(group)}
    return evidence
