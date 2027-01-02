# Steget kropp: skelett, hudvikter, blinkning, mimik och armbågar på personens egen yta.
# Speglad ur games (motor/bygge/grundperson/grundperson.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import argparse
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent
sys.path[:0] = [str(p) for p in (OUT, OUT / "rigg", OUT / "portratt", OUT / "ansikte", OUT.parent)]
os.environ.update(HTTP_PROXY="http://127.0.0.1:9", HTTPS_PROXY="http://127.0.0.1:9", ALL_PROXY="http://127.0.0.1:9",
                  NO_PROXY="localhost,127.0.0.1,::1", HF_HUB_OFFLINE="1")

import avatar_meshy_build as B
from avatar_elbow import fit_export
from filer import digest, read, save_json
from glb import Glb
from bygg import neutral_person
from surface import Surface
import armbagsvikter
import bygg_mimik
import montera
import refine_shoulders
import rackvidd


VARIANTS = {"v1": "kroppsrigg.glb", "v2": "kroppsrigg_v2.glb"}


def timed(log, label, task):
    start = time.time()
    print(label, flush=True)
    result = task()
    log.append({"steg": label, "sekunder": round(time.time() - start, 1)})
    return result


def shoulder_revision(rig):
    body = Glb(rig / VARIANTS["v1"])
    joints, weights = refine_shoulders.new_weights(body, read(rig / "rigg.json"))
    attributes = body.doc["meshes"][0]["primitives"][0]["attributes"]
    body.read(attributes["JOINTS_0"])[:] = joints
    body.read(attributes["WEIGHTS_0"])[:] = weights
    body.save(rig / VARIANTS["v2"])


def assemble(base, rig_file, lids, atlas, target_dir, name, model):
    body, raw = Surface(rig_file), Surface(base)
    node, prim = montera.get_body(body, raw)
    face = Surface(lids / "meshy_blinkprov_v2.glb")
    face_node, face_prim = montera.get_body(face, raw)
    montera.add_face(body, node, prim, face, face_node, face_prim)
    body.doc["nodes"][node]["name"] = name
    from kroppsform import fast_ansiktet
    eye, limits, panna, haka = B.face_landmarks(atlas, lids)
    pos = body.accessor(prim["attributes"]["POSITION"])
    leder = body.accessor(prim["attributes"]["JOINTS_0"])
    vikter = body.accessor(prim["attributes"]["WEIGHTS_0"], writable=True)
    lednamn = [body.doc["nodes"][i]["name"] for i in body.doc["skins"][0]["joints"]]
    avstand = np.linalg.norm(pos[:, :2] - haka, axis=1)
    spets = np.argmax(pos[:, 2] - 3 * avstand)
    fasta = fast_ansiktet(pos, leder, vikter, lednamn, panna, np.r_[haka, pos[spets, 2]])
    merged = target_dir / "rigg-med-blink.glb"
    body.save(merged)
    bygg_mimik.OUT = target_dir
    bygg_mimik.BASE = merged
    bygg_mimik.BASE_SHA = digest(merged)
    bygg_mimik.POSITION_SHA = bygg_mimik.sha(raw.accessor(raw.parts[0][1]["attributes"]["POSITION"]).tobytes())
    bygg_mimik.MODEL = model
    bygg_mimik.TIMELINE = name + " – åtta ansiktsuttryck"
    bygg_mimik.build(name, limits)
    final = Surface(model)
    _, checked = montera.get_body(final, raw)
    if not np.array_equal(final.accessor(checked["attributes"]["WEIGHTS_0"]), vikter):
        raise ValueError("Ansiktets fästen saknas i den sparade riggen.")
    if montera.image_bytes(final, montera.base_image(final, checked)) != montera.image_bytes(
            raw, montera.base_image(raw, raw.parts[0][1])):
        raise ValueError("Det återöppnade materialet saknar personens bild.")
    merged.unlink()
    quality = read(target_dir / "mimik-kvitto.json")
    blink = B.meshy_ansikte.exported_blink_check(model)
    B.meshy_ansikte.require_blink_check(blink)
    if quality["targetCount"] != 16 or quality["bodyVertexRecordsOutsideFaceMoved"] or any(
            not v["movingVertexRecords"] or v["faceOrientationReversals"] for v in quality["targets"].values()):
        raise ValueError("Ansiktskontrollen visar ofullständig eller felvänd deformation.")
    return eye, fasta


def elbows(model, folder, target):
    rensning = armbagsvikter.rensa(model)
    folder.mkdir(exist_ok=True)
    body = Glb(model)
    rackvidd.add_clip(body)
    source, fitted = folder / "rackvidd-fore.glb", folder / "rackvidd.glb"
    body.save(source)
    receipt = fit_export(source, fitted, rackvidd.CLIP)
    trial = read(fitted.with_suffix(".ytprov.json"))
    neutral = Glb(fitted)
    neutral_person(neutral)
    neutral.save(target)
    for path in (source, fitted):
        path.unlink()
    ut = {"matklipp": rackvidd.CLIP, "provtider": len(trial["before"]["seconds"]), "blender": trial["blender"],
          "armbagsband": sorted(receipt["rig"]["bands"]), "behollOriginal": receipt["keptOriginal"],
          "leder": receipt["joints"], "armpassning": receipt["sleeveTrial"],
          "skyddadeHandpunkter": receipt["protectedHandVertices"],
          "korsandeTrianglarSomMest": {side: {"fore": int(max(trial["before"]["regions"][side]["crossingPairs"])),
                                              "efter": int(max(trial["after"]["regions"][side]["crossingPairs"]))}
                                       for side in ("Left", "Right")}}
    ut["handvikterIBandet"] = rensning
    return ut


def build(base, done, name):
    work = done / "arbete"
    rig, lids, atlas = (work / key for key in (B.RIG, B.LIDS, B.ATLAS))
    for directory in (rig, lids, atlas, done):
        directory.mkdir(parents=True, exist_ok=True)
    log = []
    started = time.time()
    timed(log, "Rigg", lambda: B.build_rig(base, rig, subject=name))
    timed(log, "Axelrevisionens vikter", lambda: shoulder_revision(rig))
    shoulders = timed(log, "Axelval över räckvidden", lambda: rackvidd.shoulder_trial(
        {key: rig / file for key, file in VARIANTS.items()}, read(rig / "rigg.json")))
    B.set_cameras(base, rig, atlas, lids)
    timed(log, "Mät ansiktsbredd och bygg ögonlock", lambda: B.build_blink(atlas))
    target = work / f"{B.EXPRESSION}-grund"
    target.mkdir(exist_ok=True)
    plain = work / "grundperson-utan-armbagar.glb"
    eye, fasta = timed(log, "Blinkning och mimik på personens egen yta",
                lambda: assemble(base, rig / VARIANTS[shoulders["vald"]], lids, atlas, target, name, plain))
    save_json(done / "ogonpunkt.json", {"eye_pivot_mesh": eye.tolist(), "kalla": "Personens egen yta"})
    model = done / "grundperson.glb"
    elbow = timed(log, "Armbågar och ärm över räckvidden", lambda: elbows(plain, work / "grund-armbagar", model))
    appearance = {"kalla": "Meshys egen yta", "sha256": digest(base)}
    final = Glb(model)
    receipt = {"namn": name, "grundytaSHA256": digest(base),
               "armkedja":read(rig / "rigg.json")["armkedja"],
               "modell": model.name, "sha256": digest(model), "byte": model.stat().st_size,
               "leder": len(final.doc["skins"][0]["joints"]), "ansiktsformer": len(final.doc["meshes"][0]["extras"]["targetNames"]),
               "klipp": [a["name"] for a in final.doc["animations"]],
               "axelval": shoulders, "utseende": appearance, "armbagar": elbow, "horn_fasta_i_huvudet": fasta,
               "steg": log, "sekunderDennaKorning": round(time.time() - started, 1)}
    save_json(done / "grundperson.json", receipt)
    print(json.dumps({k: receipt[k] for k in ("modell", "sha256", "leder", "ansiktsformer", "klipp", "utseende", "armbagar",
                                              "steg", "sekunderDennaKorning")} | {"axelval": shoulders["vald"]},
                     ensure_ascii=False, indent=2))



if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("yta", type=Path)
    parser.add_argument("ut", type=Path)
    parser.add_argument("person")
    args = parser.parse_args()
    build(args.yta.resolve(strict=True), args.ut.resolve(), args.person)
