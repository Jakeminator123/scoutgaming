# Rensar små handvikter ur armbågens område.
# Speglad ur games (motor/bygge/grundperson/armbagsvikter.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROT = Path(__file__).resolve().parent
if str(ROT) not in sys.path:
    sys.path.insert(0, str(ROT))

HANDENS = 0.5
MARGINAL = 1.03
TRAPPA = 0.15


def _enhet(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def _band(g):
    (skin,) = g.doc["skins"]
    nodes, joints = g.doc["nodes"], skin["joints"]
    slots = {nodes[n]["name"]: i for i, n in enumerate(joints)}
    rest = np.linalg.inv(g.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float))
    (owner,) = [n for n in nodes if n.get("skin") == 0 and "mesh" in n]
    attrs = {p["attributes"]["WEIGHTS_0"]: p["attributes"] for p in g.doc["meshes"][owner["mesh"]]["primitives"]}
    for side in ("Left", "Right"):
        arm, fore, hand = [slots[side + n] for n in ("Arm", "ForeArm", "Hand")]
        a, e, h = rest[[arm, fore, hand], :3, 3]
        short = min(np.linalg.norm(e - a), np.linalg.norm(h - e))
        along = _enhet(_enhet(e - a) + _enhet(h - e))
        stod = [arm, fore] + [s for n, s in slots.items() if n.startswith(side + "SleeveRoll")]
        handens = [s for n, s in slots.items() if n.startswith(side + "Hand")]
        delar, radier = [], []
        for attr in attrs.values():
            idx, wt, xyz = [g.read(attr[k]) for k in ("JOINTS_0", "WEIGHTS_0", "POSITION")]
            rel = xyz - e
            langs = rel @ along
            tvars = np.linalg.norm(rel - langs[:, None] * along, axis=1)
            ring = ((wt * (idx == arm)).sum(1) + (wt * (idx == fore)).sum(1) > 0.85) & (abs(langs) < 0.12 * short) & (tvars < 0.55 * short)
            radier.extend(tvars[ring])
            delar.append((idx, wt, langs, tvars))
        if len(radier) < 8:
            continue
        radie = float(np.percentile(radier, 80))
        from avatar_elbow import bandlangd
        halv = bandlangd(radie,short)
        yield side, short, halv, radie, stod, handens, delar


def samla(idx,wt,langs,tvars,short,radie,stod,handens):
    def mjuk(x):
        x=np.clip(x,0.,1.)
        return x*x*(3-2*x)
    egen=np.isin(idx,stod)
    massa=(egen*wt).sum(1)
    hand=(np.isin(idx,handens)*wt).sum(1)
    delning=mjuk((massa-.48)/.18)*mjuk((.82-abs(langs)/short)/.21)*mjuk((1.85-tvars/radie)/.36)
    rows=np.flatnonzero((delning>0)&(hand==0))
    if not len(rows):return 0
    andel=delning[rows]
    fore=mjuk(.5+langs[rows]/(.34*short))
    for r,a,t in zip(rows,andel,fore):
        if a>=1:
            idx[r,:2]=stod[:2]
            wt[r]=[1-t,t,0,0]
            continue
        bidrag={int(j):float(w)*(1-a) for j,w in zip(idx[r],wt[r]) if w>0}
        for j,f in zip(stod[:2],(1-t,t)):
            bidrag[j]=bidrag.get(j,0)+a*f
        val=sorted(bidrag.items(),key=lambda x:-x[1])[:4]
        wt[r]=0.
        for i,(j,w) in enumerate(val):
            idx[r,i]=j
            wt[r,i]=w
        wt[r]/=wt[r].sum()
    return len(rows)


def rensa(model: Path) -> dict:
    from glb import Glb
    g = Glb(Path(model))
    ut, andrad = {}, False
    for side, short, halv, radie, stod, handens, delar in _band(g):
        rad = dict(horn_med_handvikt_i_bandet=0, storsta_handvikt=0.0, nollade=0, intrappade=0, handens_egna_i_bandet=0)
        for idx, wt, langs, tvars in delar:
            ar_hand = np.isin(idx, handens)
            hand = (wt * ar_hand).sum(1)
            buren = ((wt * np.isin(idx, stod)).sum(1) > 0) & (tvars < 1.8 * radie * MARGINAL)
            i_bandet = buren & (abs(langs) < halv * MARGINAL) & (hand > 0)
            rad["horn_med_handvikt_i_bandet"] += int(i_bandet.sum())
            rad["storsta_handvikt"] = max(rad["storsta_handvikt"], round(float(hand[i_bandet].max()) if i_bandet.any() else 0.0, 4))
            rad["handens_egna_i_bandet"] += int((i_bandet & (hand > HANDENS)).sum())
            if not i_bandet.any():
                continue
            t = np.clip((langs - halv * MARGINAL) / (TRAPPA * short), 0, 1)
            kvar = np.where(abs(langs) < halv * MARGINAL, 0.0, t * t * (3 - 2 * t))
            rader = np.flatnonzero(buren & (hand > 0) & (hand <= HANDENS) & (langs > -halv * MARGINAL) & (kvar < 1))
            for r in rader:
                w = wt[r].astype(float)
                w[ar_hand[r]] *= kvar[r]
                summa = w.sum()
                if summa <= 0:
                    continue
                wt[r] = (w / summa).astype(wt.dtype)
            rad["nollade"] += int((kvar[rader] == 0).sum())
            rad["intrappade"] += int((kvar[rader] > 0).sum())
            andrad = andrad or len(rader) > 0
        rad["samordnade_armhorn"]=sum(samla(idx,wt,langs,tvars,short,radie,stod,handens)
            for idx,wt,langs,tvars in delar)
        andrad=andrad or rad["samordnade_armhorn"]>0
        ut[side] = rad
    if andrad:
        g.save(Path(model))
    return dict(andrad=andrad, sidor=ut)
