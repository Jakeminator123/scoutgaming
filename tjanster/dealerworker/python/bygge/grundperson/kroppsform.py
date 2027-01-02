# Fäster ansiktet i huvudet.
# Speglad ur games (motor/bygge/grundperson/kroppsform.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np


def fast_ansiktet(pos, leder, vikter, lednamn, panna, haka):
    hojd = float(panna[1] - haka[1])
    if not np.isfinite(hojd) or hojd <= 0 or not np.isfinite(haka).all():
        raise ValueError("Kan inte avgränsa ansiktet mellan panna och haka.")
    huvud = leder == lednamn.index("Head")
    hals = leder == lednamn.index("Neck")
    stod = ((huvud | hals) * vikter).sum(1)
    hand = np.array(["Hand" in n for n in lednamn])[leder]
    avstand = pos[:, 1] - haka[1] + .4 * np.minimum(0., pos[:, 2] - haka[2])
    def ton(x):
        t = np.clip(x, 0., 1.)
        return t*t*(3-2*t)
    andel = ton((avstand / hojd + .21) / .16) * ton((stod - .35) / .45)
    val = (andel > 0) & huvud.any(1) & ~np.any(hand & (vikter > 0), axis=1)
    rad = np.flatnonzero(val)
    if not np.any(andel[rad] == 1.):
        raise ValueError("Huvudet saknar fäste i ansiktet.")
    vikter[rad] *= (1 - andel[rad, None])
    vikter[rad, huvud[rad].argmax(1)] += andel[rad]
    return int(np.count_nonzero(andel[rad] == 1.))
