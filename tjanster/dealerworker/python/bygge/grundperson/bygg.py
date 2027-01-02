# Den neutrala modellen, utan mätklippet.
# Speglad ur games (motor/bygge/grundperson/bygg.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import copy

import numpy as np

from glb import hierarchy


def neutral_person(source):
    src = source.doc
    body, = [i for i,n in enumerate(src["nodes"]) if "skin" in n and "mesh" in n]
    skin = copy.deepcopy(src["skins"][src["nodes"][body]["skin"]])
    joints = skin["joints"]
    old_ids = [body, *joints]
    new_id = {old:i for i,old in enumerate(old_ids)}
    inverse = source.read(skin["inverseBindMatrices"]).reshape(-1,4,4).transpose(0,2,1)
    bind = dict(zip(joints, np.linalg.inv(inverse)))
    parents, _ = hierarchy(src["nodes"])
    nodes = [{"name":src["nodes"][body]["name"], "mesh":0, "skin":0}]
    for old in joints:
        original = src["nodes"][old]
        parent = parents.get(old)
        mat = np.linalg.solve(bind[parent], bind[old]) if parent in joints else bind[old]
        node = {"name":original["name"]}
        if np.allclose(mat[:3,:3], np.eye(3), atol=1e-7):
            node["translation"] = mat[:3,3].tolist()
        else:
            node["matrix"] = mat.T.ravel().tolist()
        if "children" in original:
            node["children"] = [new_id[i] for i in original["children"]]
        nodes.append(node)
    skin["joints"] = [new_id[i] for i in joints]
    skin["skeleton"] = new_id[skin["skeleton"]]
    mesh = copy.deepcopy(src["meshes"][src["nodes"][body]["mesh"]])
    if any(p.get("extensions") for p in mesh["primitives"]) or src.get("extensionsUsed"):
        raise ValueError("Granska extensionens resursberoenden före export av den neutrala modellen.")
    scene = {"nodes":[0, skin["skeleton"]]}
    doc = {"asset":src["asset"], "scene":0, "scenes":[scene], "nodes":nodes, "meshes":[mesh], "skins":[skin]}
    kept_materials = sorted({p["material"] for p in mesh["primitives"]})
    for p in mesh["primitives"]:
        p["material"] = kept_materials.index(p["material"])
    doc["materials"] = [copy.deepcopy(src["materials"][i]) for i in kept_materials]
    def texture_ids(values):
        for k, v in values.items():
            if isinstance(v, dict):
                if k.endswith("Texture") and "index" in v:
                    yield v["index"]
                yield from texture_ids(v)
    used = {i for m in doc["materials"] for i in texture_ids(m)}
    if used != set(range(len(src["textures"]))) or {t["source"] for t in src["textures"]} != set(range(len(src["images"]))):
        raise ValueError("Oväntad separat materialbild utanför personen.")
    doc.update({k:copy.deepcopy(src[k]) for k in ("textures","images","samplers") if k in src})
    doc["animations"] = []
    for clip in src.get("animations", []):
        if clip["channels"] and all(c["target"] == {"node":body, "path":"weights"} for c in clip["channels"]):
            addition = copy.deepcopy(clip)
            for c in addition["channels"]:
                c["target"]["node"] = 0
            doc["animations"].append(addition)
    data = bytearray()
    views, accessors = {}, {}
    doc["accessors"], doc["bufferViews"] = [], []
    def add_view(old):
        if old not in views:
            item = src["bufferViews"][old].copy()
            start = item.get("byteOffset", 0)
            data.extend(bytes(-len(data)%4))
            item["byteOffset"] = len(data)
            data.extend(source.bin[start:start+item["byteLength"]])
            views[old] = len(doc["bufferViews"])
            doc["bufferViews"].append(item)
        return views[old]
    def add_accessor(old):
        if old not in accessors:
            item = copy.deepcopy(src["accessors"][old])
            for part in (item, *[v for v in item.get("sparse", {}).values() if isinstance(v,dict)]):
                if "bufferView" in part:
                    part["bufferView"] = add_view(part["bufferView"])
            accessors[old] = len(doc["accessors"])
            doc["accessors"].append(item)
        return accessors[old]
    skin["inverseBindMatrices"] = add_accessor(skin["inverseBindMatrices"])
    for p in mesh["primitives"]:
        p["indices"] = add_accessor(p["indices"])
        for group in [p["attributes"], *p.get("targets", [])]:
            for key, acc in group.items():
                group[key] = add_accessor(acc)
    for img in doc["images"]:
        img["bufferView"] = add_view(img["bufferView"])
    for a in doc["animations"]:
        for s in a["samplers"]:
            for key in ("input", "output"):
                s[key] = add_accessor(s[key])
    doc["buffers"] = [{"byteLength":len(data)}]
    source.doc, source.bin = doc, data
