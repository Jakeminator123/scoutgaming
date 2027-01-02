# Halsbasens och nackens vridpunkter ur den egna ytan.
# Speglad ur games (motor/bygge/grundperson/hals.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import numpy as np

VERSION = 1


def _krav(villkor, meddelande):
    if not villkor:
        raise ValueError("Halskalibrering: " + meddelande)


def _snitt(x, tri, y):
    hojder = x[tri, 1]
    tri = tri[(hojder.max(1) >= y[0]) & (hojder.min(1) <= y[-1])]
    i, j = np.stack((tri, np.roll(tri, -1, axis=1))).reshape(2, -1)
    upp = x[i, 1] < x[j, 1]
    a, b = x[np.where(upp, i, j)], x[np.where(upp, j, i)]
    resultat = []
    for plan in y:
        val = (a[:, 1] <= plan) & (b[:, 1] > plan)
        _krav(val.any(), "saknar sammanhängande yta mellan axlar och huvud")
        start = a[val]
        d = b[val] - start
        q = start + d * ((plan - start[:, 1]) / d[:, 1])[:, None]
        resultat.append([q[:, 0].min(), q[:, 0].max(), q[:, 2].min(), q[:, 2].max()])
    return np.median(np.lib.stride_tricks.sliding_window_view(
        np.pad(resultat, ((1, 1), (0, 0)), mode="edge"), 3, axis=0), axis=-1)


def placera(x, tri, vanster, hoger):
    x = np.asarray(x, dtype=float)
    mitt = (vanster + hoger) / 2
    spann = vanster[0] - hoger[0]
    h = x[:, 1].max() - mitt[1]
    _krav(np.isfinite(mitt).all() and spann > 0 and .55 * spann < h < 1.8 * spann,
          "kontrollera axlar, hjässa och stående grundpose")
    y = mitt[1] + np.linspace(.08, .60, 105) * h
    kant = _snitt(x, tri, y)
    bredd = kant[:, 1] - kant[:, 0]
    smal = np.quantile(bredd[(y > mitt[1]+.24*h) & (y < mitt[1]+.44*h)], .15)
    _krav(.14*spann < smal < .65*spann, "ingen tydlig halskontur")
    grans = smal + .25 * (spann - smal)
    kors = np.flatnonzero((bredd[:-1] > grans) & (bredd[1:] <= grans))
    _krav(len(kors) > 0, "halsbasen kan inte avgränsas från axlarna")
    i = kors[0]
    bas = y[i] + (y[i+1]-y[i]) * (bredd[i]-grans) / (bredd[i]-bredd[i+1])
    _krav(.09*h < bas-mitt[1] < .40*h, "avvikande övergång från axel till hals")

    fram = np.interp(bas, y, kant[:, 3])
    mal = fram + .28*smal
    hakor = np.flatnonzero((y[1:] > bas + .10*smal) & (y[1:] < mitt[1] + .50*h)
                           & (kant[:-1, 3] <= mal) & (kant[1:, 3] > mal))
    haka = None
    if len(hakor):
        j = hakor[0]
        haka = float(np.interp(mal, kant[j:j+2, 3], y[j:j+2]))
    ovre = haka + .34*smal if haka is not None else bas + .69*smal
    _krav(bas + .28*smal < ovre < y[-1], "kontrollera avståndet till skallbasen")

    def punkt(hojd, djup):
        lo, hi, bak, framkant = [np.interp(hojd, y, k) for k in kant.T]
        _krav(lo < mitt[0] < hi and .48*smal < framkant-bak < 3*smal,
              "kontrollera mittlinje och halsdjup")
        return np.array([(lo+hi)/2, hojd, bak + djup*(framkant-bak)])

    hals = punkt(bas, .45)
    huvud = punkt(max(bas, ovre - .46*smal), .50)
    huvud[1] = ovre
    lo, hi, bak, framkant = [np.interp(ovre, y, k) for k in kant.T]
    _krav(lo < huvud[0] < hi and bak < huvud[2] < framkant, "skallbas utanför huvudets kontur")
    _krav(np.linalg.norm((huvud-hals)[[0, 2]]) < .65*smal,
          "kontrollera håret och halsens riktning")
    return hals, huvud, dict(version=VERSION, metod="halskontur", axelmitt=mitt.tolist(),
                             halsbredd=float(smal), haka_y=haka, Neck=hals.tolist(), Head=huvud.tolist())
