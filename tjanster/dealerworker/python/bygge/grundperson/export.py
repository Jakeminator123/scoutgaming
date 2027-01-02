# Steget slut: underarmens vridleder, axlar, hals och höft, och slutprovet mot standardskelettet.
# Speglad ur games (motor/bygge/grundperson/export.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import argparse
from pathlib import Path
import sys

import numpy as np

HAR = Path(__file__).resolve().parent
sys.path.insert(0, str(HAR))
from glb import Glb, hierarchy, trs
from filer import digest, read, save_json
import hals as halsrigg

SIDOR = ("Left", "Right")
LEDSTANDARD = read(HAR.parents[4] / "innehall/rigg/leder.json")
STANDARD = read(HAR.parents[4] / "innehall/rigg/standard.json")
BACKEN = read(HAR.parent / "referenskropp.json")["backenMm"]
FINGRAR = tuple(LEDSTANDARD["hand"]["fingrar"])


def krav(ok, text):
    if not ok:
        raise ValueError(text)


def viktfordelning(index, vikt, arm, ett, tva, t, skydda):
    total = np.where(index == arm, vikt, 0).sum(axis=1)
    delning = np.stack((np.maximum(1 - 2 * t, 0), 1 - abs(1 - 2 * t), np.maximum(2 * t - 1, 0)), axis=1)
    v = np.column_stack((np.where(index == arm, 0, vikt), total[:, None] * delning))
    i = np.column_stack((index, np.tile([arm, ett, tva], (len(index), 1))))
    fast = np.isin(i, skydda) & (v > 0)
    ordning = np.argsort(-(v + fast), axis=1, kind="stable")[:, :4]
    fria = ~np.take_along_axis(fast, ordning, axis=1)
    vv = np.take_along_axis(v, ordning, axis=1)
    rest = v.sum(1) - vv.sum(1)
    summa = (fria * vv).sum(1)
    vv += fria * vv * np.divide(rest, summa, out=np.zeros_like(rest), where=summa > 0)[:, None]
    return np.take_along_axis(i, ordning, axis=1), vv


def rigg(g):
    (skin,) = g.doc["skins"]
    (mesh,) = g.doc["meshes"]
    noder = g.doc["nodes"]
    parent, berakna = hierarchy(noder)
    world = berakna([trs(n) for n in noder])
    led = {noder[i]["name"]: j for j, i in enumerate(skin["joints"])}
    krav(len(led) == len(skin["joints"]), "Tvetydiga leder")
    return skin, mesh, noder, led, world, parent


def axelovergang(g):

    def mjuk(t):
        t = np.clip(t, 0.0, 1.0)
        return t * t * (3 - 2 * t)

    skin, mesh, _, led, world, _ = rigg(g)
    band = skin.get("extras", {}).get("avatarElbows", {}).get("bands", {})
    p = np.array([world[n][:3, 3] for n in skin["joints"]])
    a = mesh["primitives"][0]["attributes"]
    x, y, _ = g.read(a["POSITION"]).astype(float).T
    js = g.read(a["JOINTS_0"])
    w = g.read(a["WEIGHTS_0"])
    mitt = (p[led["LeftArm"], 0] + p[led["RightArm"], 0]) / 2
    resultat = {}
    for sida, tecken in (("Left", 1), ("Right", -1)):
        if sida not in band:
            continue
        arm = led[sida + "Arm"]
        axel, e = p[arm], p[led[sida + "ForeArm"]]
        langd = np.linalg.norm(e - axel)
        halvbredd = abs(axel[0] - mitt)
        krav(min(langd, halvbredd) > 1.0e-5, "Ogiltig axelgeometri")
        skydd = np.array([n.startswith(("LeftHand", "RightHand", "Neck", "Head")) for n in led])
        agare = np.array([n.startswith((sida + "ForeArm", sida + "ElbowBend")) for n in led])
        agare[arm] = True
        genom = tecken * (x - mitt)
        ix = np.flatnonzero(
            (genom > 0)
            & (y > e[1] - 0.62 * langd)
            & (y < axel[1] + 0.23 * langd)
            & ((skydd[js] * w).sum(1) == 0)
        )
        j = js[ix].copy()
        vikter = w[ix].astype(float)
        grupp = agare[j]
        fore = (grupp * vikter).sum(1)
        h = (y[ix] - e[1]) / langd
        ytter = halvbredd + 0.16 * langd
        inner = np.maximum(0, halvbredd - langd * (0.30 + 0.12 * mjuk((h - 0.15) / 0.56)))
        mal = mjuk((genom[ix] - inner) / (ytter - inner))
        styrka = mjuk((h + 0.62) / 0.54) * mjuk((1.17 - h) / 0.5)
        styrka *= np.where(fore > 0, 1.0, mjuk((h + 0.1) / 0.44))
        ny = np.clip(fore * (1 - styrka) + mal * styrka, 0, 1)
        utsida = mjuk(((genom[ix] - halvbredd) / langd + 0.03) / 0.10)
        bandandel = mjuk((0.72 - h) / 0.32) * utsida * (fore > 0)
        tabell = np.zeros((len(ix), len(led)))
        rad = np.arange(len(ix))[:, None]
        armvikt = vikter / np.maximum(fore, 1.0e-8)[:, None] * ny[:, None]
        balvikt = vikter / np.maximum(1 - fore, 1.0e-8)[:, None] * (1 - ny)[:, None]
        np.add.at(tabell, (rad, j), np.where(grupp, armvikt * bandandel[:, None], balvikt))
        tabell[:, arm] += ny * (1 - bandandel)
        tabell[:, led["Chest"]] += np.maximum(0.0, 1.0 - tabell.sum(1))
        ids = np.argpartition(tabell, -4, axis=1)[:, -4:]
        val = np.take_along_axis(tabell, ids, axis=1)
        val /= np.maximum(val.sum(1)[:, None], 1.0e-9)
        byt = ((fore > 0) | (ny > 0)) & (styrka > 1.0e-6)
        js[ix[byt]] = ids[byt]
        w[ix[byt]] = val[byt]
        resultat[sida] = int(byt.sum())
    return resultat


def backenpunkt(vanster, hoger, ryggrad):
    mitt = (vanster + hoger) / 2
    bredd = float(vanster[0] - hoger[0])
    upp = float(ryggrad[1] - mitt[1])
    krav(bredd > 0 and upp > 0, "Kontrollera höftleders och ryggens orientering")
    andel = BACKEN["rotOverHoft"] / BACKEN["hoftbredd"]
    return mitt + np.array([0, min(andel * bredd, .35 * upp), 0])


def kalibrera_backen(g):
    skin, _, noder, led, world, parent = rigg(g)
    rot = skin["joints"][led["Hips"]]
    def punkt(n):
        return world[skin["joints"][led[n]]][:3, 3]
    v, h = punkt("LeftUpLeg"), punkt("RightUpLeg")
    fore = punkt("Hips")
    if not np.allclose(fore, (v+h)/2, atol=1e-6, rtol=0):
        return None
    barn = noder[rot]["children"]
    krav(rot not in parent and np.allclose(world[rot][:3,:3], np.eye(3))
         and all("matrix" not in noder[i] for i in [rot, *barn]), "Okänd bäckenbindning")
    krav(all(kanal["target"].get("node") not in [rot, *barn]
             for klipp in g.doc.get("animations", []) for kanal in klipp["channels"]),
         "Kalibrera bäckenet före rörelseexport")
    efter = backenpunkt(v, h, punkt("Spine"))
    noder[rot]["translation"] = efter.tolist()
    for i in barn:
        noder[i]["translation"] = (world[i][:3, 3] - efter).tolist()
    _, nytt = hierarchy(noder)
    nu = nytt([trs(n) for n in noder])
    krav(all(np.allclose(world[i], nu[i], atol=1e-8, rtol=0)
             for i in skin["joints"] if i != rot), "En led flyttades med bäckenet")
    g.read(skin["inverseBindMatrices"])[led["Hips"]] = np.linalg.inv(nu[rot]).T.ravel()
    return dict(fore=fore.tolist(), efter=efter.tolist(), lyft_m=float(efter[1]-fore[1]))


def halslage(g):
    skin, mesh, noder, led, world, parent = rigg(g)
    n = {namn: skin["joints"][led[namn]] for namn in ("Chest", "Neck", "Head", "HeadTop_End", "LeftArm", "RightArm")}
    krav(all(parent.get(n[b]) == n[a] for a, b in (
        ("Chest", "Neck"), ("Neck", "Head"), ("Head", "HeadTop_End")
    )), "Fel halskedja")
    prim = mesh["primitives"][0]
    hals, huvud, kvitto = halsrigg.placera(
        g.read(prim["attributes"]["POSITION"]), g.read(prim["indices"]).reshape(-1, 3),
        world[n["LeftArm"]][:3, 3], world[n["RightArm"]][:3, 3])
    return {n["Neck"]: hals, n["Head"]: huvud}, kvitto


def kalibrera_hals(g):
    mal, kvitto = halslage(g)
    skin, _, noder, led, world, parent = rigg(g)
    berorda = set(mal) | {c for i in mal for c in noder[i].get("children", [])}
    krav(all("matrix" not in noder[i] for i in berorda), "Väntade lokala halsleder")
    krav(all(kanal["target"].get("node") not in berorda
             for a in g.doc.get("animations", []) for kanal in a["channels"]),
         "Kalibrera halsen innan rörelser bakas")
    nya = {i: m.copy() for i, m in enumerate(world) if i in berorda}
    for i, punkt in mal.items():
        nya[i][:3, 3] = punkt
    for i in berorda:
        p = parent[i]
        lokal = np.linalg.solve(nya.get(p, world[p]), nya[i])
        noder[i]["translation"] = lokal[:3, 3].tolist()
    _, berakna = hierarchy(noder)
    nu = berakna([trs(n) for n in noder])
    krav(all(np.allclose(nu[i], nya.get(i, world[i]), rtol=0, atol=1e-8)
             for i in skin["joints"]), "En annan led flyttade sig med halsen")
    bind = g.read(skin["inverseBindMatrices"])
    for i in mal:
        bind[led[noder[i]["name"]]] = np.linalg.inv(nu[i]).T.ravel()
    skin["extras"]["personLeder"]["hals"] = kvitto
    return kvitto


def blickprov(g, mesh):
    plan = read(HAR.parents[4] / "innehall/rigg/mimik.json")["blickprov"]
    tider = np.array(plan["tider"])
    namn = mesh["extras"]["targetNames"]
    vikter = np.zeros((len(tider), len(namn)))
    ogon = g.doc["asset"]["extras"]["munBlick"]["drivning"]["ogon"]
    for sida in SIDOR:
        vikter[:, namn.index("eyeLookDown" + sida)] = plan["ner"]
        vikter[:, namn.index("eyeLookUp" + sida)] = plan["upp"]
        vikter[:, namn.index("eyeBlink" + sida)] = np.array(plan["blink"]) * ogon[sida]["stangt_vid"]
    vikter[:, namn.index("jawOpen")] = plan["mun"]
    krav(tider[0] == 0 and np.all(np.diff(tider) > 0) and np.all((vikter >= 0) & (vikter <= 1))
         and not vikter[[0, -1]].any(), "Felaktigt blickprov")
    klipp = g.doc.setdefault("animations", [])
    krav(all(a.get("name") != plan["namn"] for a in klipp), "Dubbelt blickprov")
    nod = next(i for i, n in enumerate(g.doc["nodes"]) if "mesh" in n)
    klipp.append(dict(
        name=plan["namn"], extras={"syntetiskt": True},
        samplers=[{"input": g.accessor(tider, "SCALAR", with_bounds=True),
                   "output": g.accessor(vikter.ravel(), "SCALAR"), "interpolation": "LINEAR"}],
        channels=[{"sampler": 0, "target": {"node": nod, "path": "weights"}}],
    ))


def vrid(kalla, ut, *, invanta_hud=False):
    g = Glb(kalla)
    skin, mesh, noder, led, world, _ = rigg(g)
    a = mesh["primitives"][0]["attributes"]
    pos = g.read(a["POSITION"]).astype(float)
    index, vikt = g.read(a["JOINTS_0"]), g.read(a["WEIGHTS_0"])
    inv = g.read(skin["inverseBindMatrices"]).copy().tolist()
    for sida in SIDOR:
        arm, hand = sida + "ForeArm", sida + "Hand"
        rot = skin["joints"][led[arm]]
        bas = world[rot]
        krav(np.allclose(bas[:3, :3], np.eye(3)), "Väntade oroterad underarm")
        axel = world[skin["joints"][led[hand]]][:3, 3] - bas[:3, 3]
        krav(np.linalg.norm(axel) > 1e-4, "Saknar underarmslängd")
        for nr in (1, 2):
            namn = arm + "Twist" + str(nr)
            krav(namn not in led, "Ytan har redan vridleder")
            led[namn] = len(skin["joints"])
            noder[rot].setdefault("children", []).append(len(noder))
            skin["joints"].append(len(noder))
            delta = axel * nr / 3
            noder.append(dict(name=namn, translation=delta.tolist()))
            bind = bas.copy()
            bind[:3, 3] += delta
            inv.append(np.linalg.inv(bind).T.ravel().tolist())
        u = (pos - bas[:3, 3]) @ axel / (axel @ axel)
        dist = np.linalg.norm(pos - bas[:3, 3] - u[:, None] * axel, axis=1)
        mask = (
            (dist < 0.42 * np.linalg.norm(axel)) & (u > 0.30) & ((index == led[arm]) & (vikt > 0)).any(1)
        )
        t = np.clip((u[mask] - 0.30) / 0.67, 0, 1)
        skydda = [j for n, j in led.items() if n.startswith(hand)]
        index[mask], vikt[mask] = viktfordelning(
            index[mask], vikt[mask], led[arm], led[arm + "Twist1"], led[arm + "Twist2"], t, skydda
        )
    del index, vikt
    skin["inverseBindMatrices"] = g.accessor(inv, "MAT4")
    overgang = axelovergang(g)
    skin.setdefault("extras", {})["personLeder"] = dict(
        version=3, metod="kalibrerad-armkedja", axelovergang=overgang,
        backen=kalibrera_backen(g)
    )
    if not invanta_hud:
        kalibrera_hals(g)
    g.doc["asset"].setdefault("extras", {})["gamesGrundperson"] = 1
    mesh.setdefault("name", "Kropp")
    blickprov(g, mesh)
    for nr, material in enumerate(g.doc.get("materials", [])):
        material.setdefault("name", "Material-" + str(nr))
    g.save(ut)


def formdata(g, index, antal):
    a = g.doc["accessors"][index]
    krav(a["type"] == "VEC3" and a["componentType"] == 5126 and a["count"] == antal,
         "Ogiltig förskjutning i ansiktsform")
    delta = g.read(index) if "bufferView" in a else None
    spar = a.get("sparse")
    if not spar:
        return delta if delta is not None else np.empty((0, 3))

    def las(del_, typ, bredd):
        vy = g.doc["bufferViews"][del_["bufferView"]]
        start = del_.get("byteOffset", 0)
        krav(0 < spar["count"] <= antal and 0 <= start <= vy["byteLength"] - spar["count"] * bredd * np.dtype(typ).itemsize,
             "Fel storlek på gles ansiktsform")
        return np.frombuffer(g.bin, typ, count=spar["count"] * bredd, offset=vy.get("byteOffset", 0) + start)

    idx = spar["indices"]
    pos = las(idx, {5121:"u1", 5123:"<u2", 5125:"<u4"}[idx["componentType"]], 1)
    krav(pos[-1] < antal and np.all(pos[1:] > pos[:-1]), "Fel hörnindex för ansiktsform")
    varden = las(spar["values"], "<f4", 3).reshape(-1, 3)
    if delta is None:
        return varden
    resultat = delta.copy()
    resultat[pos] = varden
    return resultat


def kontrollera(fil):
    g = Glb(fil)
    skin, mesh, noder, led, world, parent = rigg(g)
    krav(not any("uri" in d for d in g.doc.get("images", []) + g.doc["buffers"]), "Extern GLB-resurs")
    krav(
        all(
            c["target"]["path"] == "weights" for a in g.doc.get("animations", []) for c in a["channels"]
        ),
        "En grundperson får inte ha rollklipp",
    )
    krav(sum("mesh" in n for n in noder) == 1, "Främmande objekt i modellen")
    former = mesh["extras"]["targetNames"]
    mimik = read(HAR.parents[4] / "innehall/rigg/mimik.json")
    kravformer = set(mimik["gemensam"] + mimik["personextra"])
    krav(len(former) == len(kravformer) and set(former) == kravformer,
         "Fel ansiktsformer. Saknas " + ", ".join(sorted(kravformer - set(former))))
    krav(former == STANDARD["mimik"], "Mimikens ordning avviker från Games-standarden")
    hierarki = [[noder[i]["name"], noder[parent[i]]["name"] if i in parent else None]
                for i in skin["joints"]]
    krav(hierarki == STANDARD["leder"], "Riggens lednamn, ordning eller föräldrar avviker från Games-standarden")
    aktiva = set()
    for prim in mesh["primitives"]:
        krav(len(prim.get("targets", [])) == len(former), "Fel antal ansiktsformer på ytan")
        for namn, mal in zip(former, prim["targets"]):
            if "POSITION" not in mal:
                continue
            delta = formdata(g, mal["POSITION"], g.doc["accessors"][prim["attributes"]["POSITION"]]["count"])
            krav(np.isfinite(delta).all(), "Ogiltig ansiktsform " + namn)
            if np.any(np.abs(delta) > 1e-7):
                aktiva.add(namn)
    krav(aktiva == kravformer, "Tomma ansiktsformer " + ", ".join(sorted(kravformer - aktiva)))
    leder = LEDSTANDARD
    krav(set(leder["leder"]) <= led.keys() and led.keys() & set(leder["hals"]), "Ofullständig rigg")
    bind = g.read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    krav(len(bind) == len(led), "Fel antal bindmatriser")
    fel = max(float(np.max(abs(world[n] @ bind[j] - np.eye(4)))) for j, n in enumerate(skin["joints"]))
    krav(np.isfinite(bind).all() and fel < 1e-5, "Fel i bindpose")

    def punkt(n):
        return world[skin["joints"][led[n]]][:3, 3]

    def kedja(namn):
        for start, slut in zip(namn, namn[1:]):
            n = skin["joints"][led[slut]]
            while n in parent and n != skin["joints"][led[start]]:
                n = parent[n]
            krav(n == skin["joints"][led[start]], "Fel förälder till " + slut)
        return np.array([punkt(n) for n in namn])

    hals = next(n for n in leder["hals"] if n in led)
    kedja(["Hips", "Spine", hals, "Head"])
    halskvitto = skin.get("extras", {}).get("personLeder", {}).get("hals")
    if halskvitto is not None:
        mal, _ = halslage(g)
        krav(halskvitto["version"] == halsrigg.VERSION and all(
            np.allclose(world[i][:3, 3], p, rtol=0, atol=1e-5)
            and np.allclose(halskvitto[noder[i]["name"]], p, rtol=0, atol=1e-5)
            for i, p in mal.items()), "Halsens vridpunkter avviker från modellens yta")
    viktfel = 0.0
    stod = np.zeros(len(led), dtype=int)
    for prim in mesh["primitives"]:
        p = prim["attributes"]
        xyz = g.read(p["POSITION"])
        i, v = g.read(p["JOINTS_0"]), g.read(p["WEIGHTS_0"])
        krav(len(i) == len(v) == len(xyz) and int(i.max()) < len(led), "Fel ledindex")
        krav(np.isfinite(xyz).all() and np.isfinite(v).all() and v.min() >= 0, "Ogiltig hud")
        viktfel = max(viktfel, float(abs(v.sum(1) - 1).max()))
        stod += np.bincount(i[v > 0.001], minlength=len(led))
    krav(viktfel < 2e-6, "Hudvikterna summerar inte till ett")
    krav(punkt("LeftArm")[0] > punkt("RightArm")[0], "Fel höger/vänster")
    hander = {}
    for sida in SIDOR:
        kedja([sida + n for n in ("UpLeg", "Leg", "Foot")])
        arm = kedja([sida + n for n in ("Arm", "ForeArm", "Hand")])
        armben = np.linalg.norm(np.diff(arm, axis=0), axis=1)
        krav(armben.min() > 0, "Saknar armben")
        fingrar = {}
        for finger in FINGRAR:
            rot = sida + "Hand" + finger
            ben = [rot + str(n) for n in leder["hand"]["styrleder"]] + [rot + leder["hand"]["spets"]]
            krav(set(ben) <= led.keys(), "Ofullständig fingerkedja för " + rot)
            punkter = kedja([sida + "Hand", *ben])
            segment = np.diff(punkter[1:], axis=0)
            langd = np.linalg.norm(segment, axis=1)
            krav(langd.min() > 0 and langd.sum() < armben.sum(), "Orimlig längd på " + rot)
            norm = segment / langd[:, None]
            vinklar = np.degrees(np.arccos(np.clip((norm[:-1] * norm[1:]).sum(1), -1, 1)))
            krav(max(vinklar) < 120, "Omvänt finger i vila, kontrollera " + rot)
            krav(all(stod[led[n]] > 0 for n in ben[:-1]), "Saknar fäste för " + rot)
            krav(stod[led[ben[-1]]] == 0, "Fingertoppen ska sakna egen hudvikt för " + rot)
            fingrar[finger] = dict(
                langd=langd.tolist(), bojning=vinklar.tolist(), hud=[int(stod[led[n]]) for n in ben[:-1]]
            )
        for nr in ("1", "2"):
            vrid = sida + "ForeArmTwist" + nr
            krav(vrid in led and stod[led[vrid]] > 0, "Saknad vridled eller vikter för " + vrid)
        hander[sida] = dict(arm=armben.tolist(), fingrar=fingrar)
    return dict(
        sha256=digest(fil),
        leder=len(led),
        former=len(former),
        bindfel=fel,
        viktfel=viktfel,
        axelbredd=float(np.linalg.norm(punkt("LeftArm") - punkt("RightArm"))),
        hals=halskvitto,
        hander=hander,
        enhet="modellens scenenheter och grader",
        visuell="ej godkänd",
    )


if __name__ == "__main__":
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("fil", type=Path)
    arg.add_argument("ut", type=Path)
    arg.add_argument("--kontroll", action="store_true")
    args = arg.parse_args()
    args.ut.mkdir(parents=True, exist_ok=True)
    modell = args.fil if args.kontroll else args.ut / "grundperson.glb"
    if not args.kontroll:
        krav(not modell.exists(), "Befintlig modell")
        vrid(args.fil, modell)
    resultat = kontrollera(modell)
    save_json(args.ut / "anatomi.json", resultat)
    print(resultat["sha256"], resultat["leder"], resultat["former"])
