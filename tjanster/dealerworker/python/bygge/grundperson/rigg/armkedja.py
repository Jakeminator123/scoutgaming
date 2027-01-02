# Ledernas lägen i armar och fingrar, lika på båda sidor.
# Speglad ur games (motor/bygge/grundperson/rigg/armkedja.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

SIDOR = ("Left", "Right")
HAND = json.loads((Path(__file__).resolve().parents[6] / "innehall/rigg/leder.json").read_text("utf-8"))["hand"]
FINGRAR = tuple(HAND["fingrar"])
PUNKTER = (*map(str, HAND["styrleder"]), HAND["spets"])
LEDER = ("Shoulder", "Arm", "ForeArm", "Hand") + tuple(
    "Hand" + finger + nr for finger in FINGRAR for nr in PUNKTER
)


def enhet(v):
    d = np.linalg.norm(v)
    if d < 1.0e-9:
        raise ValueError("Saknar användbar riktning på arm eller finger.")
    return v / d


def kurva(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def dela(xyz, tri, p):
    h = np.ptp(xyz[:, 1])
    pos, inv = np.unique(np.round((xyz - xyz.min(0)) / h, 6), axis=0, return_inverse=True)
    pos = pos * h + xyz.min(0)
    faces = inv[tri]
    a, b = np.vstack((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]])).T
    mids = (p["LeftArm"] + p["RightArm"]) / 2
    low = max(p[s + "Hand"][1] for s in SIDOR) + 0.035 * h
    high = mids[1] - 0.02 * h
    if low >= high:
        raise ValueError("För hög hand i förhållande till axeln. Granska A-posen.")
    tr = cKDTree(pos)
    seeds = tr.query([p["Hips"]] + [p[s + "Hand"] for s in SIDOR])[1]
    low = max(low, pos[seeds, 1].max() + 0.005 * h)

    def islands(y):
        below = pos[:, 1] < y
        m = below[a] & below[b]
        graph = coo_matrix(
            (np.ones(int(m.sum()), dtype=np.uint8), (a[m], b[m])), shape=(len(pos),) * 2
        ).tocsr()
        _, label = connected_components(graph, directed=False)
        ids = label[seeds]
        if len(set(ids)) != 3 or not below[seeds].all():
            return None
        return label[inv], ids

    val = islands(low)
    if val is None:
        raise ValueError("Kunde inte särskilja bålen och båda ärmarna. Kontrollera A-posen.")
    for _ in range(7):
        y = (low + high) * 0.5
        prov = islands(y)
        if prov is None:
            high = y
        else:
            low = y
            val = prov
    labels, ids = val
    bas = labels == ids[0]
    armar = [labels == i for i in ids[1:]]
    if any((xyz[m, 1].max() - xyz[m, 1].min()) < 0.105 * h for m in armar):
        raise ValueError("För kort sammanhängande ärm för säker armkalibrering.")
    return bas, armar, float(low)


class Kulsnitt:

    def __init__(self, x, t):
        self.x = x
        self.f = x[t]
        self.lo = self.f.min(1)
        self.hi = self.f.max(1)

    def lokalt(self, p, r):
        return self.f[((self.hi >= p - r) & (self.lo <= p + r)).all(1)]

    @staticmethod
    def intervall(face, pos, rikt, *, ensamt=False):
        a = face[:, 0]
        e = face[:, 1] - a
        f = face[:, 2] - a
        norm = np.cross(e, f)
        d = norm @ rikt
        valid = np.abs(d) > 1e-13
        d = np.where(valid, d, 1.0)
        s = pos - a
        u = np.einsum("ij,ij->i", s, np.cross(rikt, f)) / (-d)
        v = np.cross(s, e) @ rikt / (-d)
        ok = valid & (u >= -1.0e-7) & (v >= -1.0e-7) & (u + v <= 1.0000001)
        hits = np.sort((-np.einsum("ij,ij->i", s, norm) / d)[ok])
        if len(hits) < 2:
            return None
        hits = hits[np.r_[True, np.diff(hits) > 1.0e-6]]
        if len(hits) % 2 or (ensamt and len(hits) != 2):
            return None
        pairs = hits.reshape(-1, 2)
        return min(pairs, key=lambda q: max(q[0], -q[1], 0))

    def centrum(self, p, axis, r, styrka):
        axis = enhet(axis)
        t = enhet(np.cross(axis, np.eye(3)[np.argmin(abs(axis))]))
        b = np.cross(axis, t)
        face = self.lokalt(p, 2.4 * r)
        c = p.copy()
        for _ in range(2):
            rows = []
            for angle in np.linspace(0, np.pi, 10, endpoint=False):
                d = t * np.cos(angle) + b * np.sin(angle)
                q = self.intervall(face, c, d)
                if q is None or not 0.28 * r < q[1] - q[0] < 3.8 * r or max(q[0], -q[1]) > 0.35 * r:
                    continue
                rows.append((d, q.mean(), q[1] - q[0]))
            if len(rows) < 5:
                break
            directions, m, length = map(np.asarray, zip(*rows))
            w = np.minimum(1, np.median(length) / length) ** 2
            diff = np.linalg.lstsq(directions * w[:, None], m * w, rcond=None)[0]
            c += diff * min(1.0, 0.6 * r / max(np.linalg.norm(diff), 1.0e-9))
        return p + (c - p) * styrka

    def djup(self, p, r, andel):
        face = self.lokalt(p, 2 * r)
        k = self.intervall(face, p, np.array([0.0, 0.0, 1.0]))
        if k is None or k[1] - k[0] < 0.2 * r:
            return p
        return p + [0, 0, (1 - andel) * k[0] + andel * k[1]]

    def fingerdjup(self, p, r):
        mask = ((self.lo[:, :2] <= p[:2]) & (self.hi[:, :2] >= p[:2])).all(1)
        z = np.array([0., 0., 1.])
        q = self.intervall(self.f[mask], p, z, ensamt=True)
        if q is None or not 0.4 * r < q[1] - q[0] < 2.5 * r:
            return None
        if max(q[0], -q[1]) > r or abs(q.mean()) > 2 * r:
            return None
        mitt = p + q.mean() * z
        return mitt if self.inuti(mitt, r) else None

    def inuti(self, p, r):
        valid = 0
        for i, d in enumerate(np.eye(3)):
            a, b = (i + 1) % 3, (i + 2) % 3
            face = self.f[
                (self.hi[:, a] >= p[a])
                & (self.lo[:, a] <= p[a])
                & (self.hi[:, b] >= p[b])
                & (self.lo[:, b] <= p[b])
            ]
            q = self.intervall(face, p, d)
            if q is not None and q[0] < 0 < q[1]:
                valid += 1
        return valid >= 2


def mittplan(xyz, bas, p):
    bot = p["Hips"][1]
    topp = np.percentile(xyz[bas, 1], 99)
    mitt = []
    for y in np.linspace(bot + 0.1 * (topp - bot), bot + 0.9 * (topp - bot), 19):
        x = xyz[bas & (abs(xyz[:, 1] - y) < 0.024 * (topp - bot)), 0]
        if len(x) > 10:
            mitt.append(np.mean(np.percentile(x, [1, 99])))
    if len(mitt) < 6:
        raise ValueError("För få säkra bålsnitt för att bestämma mittplanet.")
    return float(np.median(mitt))


def likhet(tree, mitt, p, q, r, h):

    def spegla(x):
        y = x.copy()
        y[..., 0] = 2 * mitt - y[..., 0]
        return y

    diff = []
    gap = []
    for sign, point in [(1, p), (-1, q)]:
        ids = tree.query_ball_point(point, r)
        if len(ids) < 14:
            return 0.0, np.zeros(3)
        surf = tree.data[ids[:: max(1, len(ids) // 700)]]
        other = spegla(surf)
        dist, idx = tree.query(other)
        delta = surf - spegla(tree.data[idx])
        if sign < 0:
            delta[:, 1:] *= -1
        diff.append(np.median(delta, axis=0))
        gap.append(np.percentile(dist, 80))
    support = 1.0 - kurva((max(gap) / h - 0.0017) / 0.0038)
    if support < 0.45:
        return 0.0, np.zeros(3)
    return float(support), np.mean(diff, axis=0)


def gemensam(mal, stod, skillnad):
    n = len(LEDER)
    rows = list(np.eye(n * 2))
    b = list(mal.reshape(n * 2, 3))
    for k, key in enumerate(LEDER):
        a = np.zeros(n * 2)
        a[k] = 1
        a[k + n] = -1
        weight = 2.15 * stod[k]
        rows.append(weight * a)
        b.append(weight * skillnad[k])
        if k == 0:
            continue
        parent = 3 if key.endswith("1") else k - 1
        v = a.copy()
        v[parent] -= 1
        v[parent + n] += 1
        weight = 1.8 * min(stod[k], stod[parent])
        rows.append(weight * v)
        b.append(weight * (skillnad[k] - skillnad[parent]))
    return np.linalg.lstsq(rows, b, rcond=None)[0].reshape(2, n, 3)


def nyckelben(xyz, mitt, axel, hals, h):
    bredd = abs(axel[0] - mitt)
    if bredd < 0.045 * h or hals[1] <= axel[1]:
        return None
    u = (xyz[:, 0] - mitt) / (axel[0] - mitt)
    y = xyz[:, 1]
    zon = (y > axel[1]) & (y < axel[1] + 0.072 * h)
    profil = []
    for t in np.linspace(0.60, 1.0, 9):
        band = y[zon & (abs(u - t) < 0.032)]
        if len(band) >= 5:
            profil.append((t, np.percentile(band, 97)))
    if len(profil) < 6:
        return None
    fall = np.median([(a - b) / (j - i) for i, a in profil for j, b in profil if j - i > 0.18])
    if not np.isfinite(fall) or fall <= 0:
        return None
    andel = 0.34
    lyft = min((1 - andel) * fall, 0.90 * (hals[1] - axel[1]), h * 0.035)
    return mitt + andel * (axel[0] - mitt), axel[1] + lyft


def kalibrera(xyz, tri, p):
    x = xyz.astype(float)
    bas, armar, cut = dela(x, tri, p)
    h = float(np.ptp(x[:, 1]))
    mitt = mittplan(x, bas, p)
    snitt = Kulsnitt(x, tri)
    tree = cKDTree(x)
    initial = np.asarray([[p[s + n] for n in LEDER] for s in SIDOR])
    mal = initial.copy()
    radier = np.array([0.073, 0.063, 0.043, 0.027] + [0.014, 0.009, 0.008, 0.006] * 5) * h
    fasten = [nyckelben(x, mitt, axel, p["Neck"], h) for axel in initial[:, 1]]
    for i, side in enumerate(SIDOR):
        clav, axel, arm, hand = initial[i, :4]
        mal[i, 0, 0] = mitt + 0.18 * (axel[0] - mitt)
        if all(faste is not None for faste in fasten):
            mal[i, 0, :2] = fasten[i]
        mal[i, 0] = snitt.djup(mal[i, 0], radier[0], 0.70)
        mal[i, 1] = snitt.djup(axel, radier[1], 0.5)
        mal[i, 2] = snitt.centrum(arm, hand - axel, radier[2], 0.80)
        mal[i, 3] = snitt.centrum(hand, hand - arm, radier[3], 0.90)
        for k, namn in enumerate(LEDER[4:], 4):
            if namn.endswith("_End"):
                continue
            led = initial[i, k]
            ax = initial[i, k + 1] - (led if namn.endswith("1") else initial[i, k - 1])
            mal[i, k] = snitt.centrum(led, ax, radier[k], 0.50 if namn.endswith("1") else 0.68)
    stod = []
    delta = []
    for k, r in enumerate(radier):
        vikt, d = likhet(tree, mitt, *mal[:, k], max(0.019 * h, 1.35 * r), h)
        stod.append(vikt)
        delta.append(d)
    mal[1, :, 0] = 2 * mitt - mal[1, :, 0]
    resultat = gemensam(mal, stod, np.array(delta))
    resultat[1, :, 0] = 2 * mitt - resultat[1, :, 0]
    info = {}
    for i, s in enumerate(SIDOR):
        for k, n in enumerate(LEDER):
            target = resultat[i, k]
            djupjusterad = False
            if not snitt.inuti(target, radier[k]):
                fallback = mal[i, k].copy()
                if i:
                    fallback[0] = 2 * mitt - fallback[0]
                target = next((v for v in [fallback, initial[i, k]] if snitt.inuti(v, radier[k])), None)
                if target is None and k >= 4:
                    target = snitt.fingerdjup(initial[i, k], radier[k])
                    djupjusterad = target is not None
                if target is None:
                    raise ValueError(f"{s + n} saknar verifierad placering i kroppen.")
            p[s + n] = target.copy()
            info[s + n] = dict(fore=initial[i, k].tolist(), efter=target.tolist(), stod=stod[k])
            if djupjusterad:
                info[s + n]['djupjusterad'] = True
    return dict(mitt=mitt, armhala=cut, leder=info, hojd=h), bas, armar


def avgransa(namn, js, w, bas, armar):
    data = {}
    arm = np.array(
        [[n.startswith(s + "Hand") or n in (s + "Arm", s + "ForeArm") for n in namn] for s in SIDOR]
    )
    for zon, mask, tillat, reserv in (
        ("bal", bas, ~arm.any(0), "Chest"),
        ("vanster", armar[0], arm[0], "LeftArm"),
        ("hoger", armar[1], arm[1], "RightArm"),
    ):
        rows = np.flatnonzero(mask & ((~tillat[js]) & (w > 0)).any(1))
        if not len(rows):
            data[zon] = 0
            continue
        val = np.where(tillat[js[rows]], w[rows], 0.0)
        tom = val.sum(1) < 1e-8
        if tom.any():
            js[rows[tom], 0] = namn.index(reserv)
            val[tom, 0] = 1.0
        w[rows] = val / val.sum(1)[:, None]
        data[zon] = int(len(rows))
    return data
