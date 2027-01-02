# Håller handflatan stilla när ett finger böjs.
# Speglad ur games (motor/bygge/grundperson/avatar_digit_deformation.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np


def avgransa_tumme(positions, joint_names, joint_positions, indices, weights):
    led = {name: i for i, name in enumerate(joint_names)}
    ny_indices, ny_weights = indices.copy(), weights.copy()
    statistik = {"Left": 0, "Right": 0}
    for sida in statistik:
        hand, arm = sida + "Hand", sida + "ForeArm"
        tumme = [j for namn, j in led.items() if namn.startswith(hand + "Thumb")]
        rader = np.flatnonzero((np.isin(indices, tumme) & (weights > 0)).any(axis=1))
        if not len(rader):
            continue

        handled = joint_positions[led[hand]]
        axel = handled - joint_positions[led[arm]]
        langd = np.linalg.norm(axel)
        if not langd:
            raise ValueError(f"{sida}: underarmen saknar längd")
        axel = axel / langd
        delta = positions[rader] - handled
        avstand = delta @ axel
        radie = np.linalg.norm(delta - avstand[:, None] * axel, axis=1)

        bas = joint_positions[led[hand + "Thumb1"]]
        knoge = joint_positions[led[hand + "Thumb2"]]
        bredd = max(((bas + knoge) / 2 - handled) @ axel, np.linalg.norm(knoge - bas) / 2)
        if not bredd:
            raise ValueError(f"{sida}: tummen saknar utsträckning")
        t = np.clip(avstand / bredd, 0, 1)
        tak = t * t * (3 - 2 * t)
        finger = np.isin(indices[rader], tumme)
        vikt = np.where(finger, weights[rader], 0).sum(axis=1, dtype=float)
        zon = (radie < .42 * langd) & (avstand >= -langd) & (avstand < bredd)
        byt = np.flatnonzero(zon & (vikt > tak * (1 + np.finfo(weights.dtype).eps)))
        statistik[sida] = int(len(byt))
        if not len(byt):
            continue

        stod = [led[n] for n in (hand, arm, arm + "Twist1", arm + "Twist2") if n in led]
        val = rader[byt]
        w = ny_weights[val].astype(float)
        andel = np.where(np.isin(ny_indices[val], stod), w, 0)
        w *= np.where(finger[byt], (tak[byt] / vikt[byt])[:, None], 1)
        for k in np.flatnonzero(andel.sum(axis=1) == 0):
            plats = np.argmin(np.where(finger[byt[k]] | (w[k] == 0), w[k], np.inf))
            mal = led[hand] if avstand[byt[k]] > 0 else led.get(arm + "Twist2", led[arm])
            ny_indices[val[k], plats] = mal
            andel[k, plats] = 1
        handplats = ny_indices[val] == led[hand]
        total = andel.sum(axis=1)
        svagt = handplats.any(axis=1) & (total < .25) & (t[byt] > 0)
        styrka = np.minimum(1, 2 * t[byt][svagt])
        styrka *= styrka * (3 - 2 * styrka)
        andel[svagt, handplats[svagt].argmax(axis=1)] += styrka * (.25 - total[svagt])
        overfor = (vikt[byt] - tak[byt]) / andel.sum(axis=1)
        ny_weights[val] = w + overfor[:, None] * andel
    return ny_indices, ny_weights, statistik


def stabilize_palm(positions, joint_names, joint_positions, indices, weights):
    joint_names=list(joint_names)
    next_indices=indices.copy()
    next_weights=weights.copy()
    changes={}
    for side in ('Left','Right'):
        hand=side+'Hand'
        palm=joint_names.index(hand)
        transferred=np.zeros_like(weights)
        for digit in ('Index','Middle','Ring','Pinky'):
            first=joint_names.index(hand+digit+'1')
            second=joint_names.index(hand+digit+'2')
            chain=[first,second,joint_names.index(hand+digit+'3')]
            axis=joint_positions[second]-joint_positions[first]
            fraction=(positions-joint_positions[first])@axis/(axis@axis)
            t=np.clip((fraction+.43)/.86,0,1)
            allowed=t*t*(3-2*t)
            transferred+=np.where(np.isin(indices,chain),weights*(1-allowed[:,None]),0)
        hand_indices=[i for i,n in enumerate(joint_names) if n.startswith(hand)]
        side_weight=np.where(np.isin(indices,hand_indices),weights,0).sum(axis=1)
        changed=np.flatnonzero((side_weight>.5)&(transferred.sum(axis=1)>1e-5))
        for row in changed:
            w=weights[row]-transferred[row]
            existing=np.flatnonzero(indices[row]==palm)
            slot=existing[0] if len(existing) else np.argmin(w)
            next_indices[row,slot]=palm
            w[slot]+=transferred[row].sum()
            next_weights[row]=w/w.sum()
        changes[side] = changed
    final_indices, final_weights, _ = avgransa_tumme(
        positions, joint_names, joint_positions, next_indices, next_weights
    )
    modified = (next_indices != final_indices) | (next_weights != final_weights)
    for side, rows in changes.items():
        thumb = [i for i, name in enumerate(joint_names) if name.startswith(side + 'HandThumb')]
        extra = np.flatnonzero((np.isin(next_indices, thumb) & modified).any(axis=1))
        changes[side] = int(len(np.union1d(rows, extra)))
    return final_indices, final_weights, changes
