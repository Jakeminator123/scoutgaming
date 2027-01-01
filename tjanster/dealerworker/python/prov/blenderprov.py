# Prövar Blender i dealerworkerns avbild, utan skärm och utan nät. Körs av prov/avbild.ts, inne i Blender:
#   blender --background <flaggor> --python blenderprov.py [-- <docka.glb>]
#
# Utan fil: en egen figur skrivs som GLB, läses tillbaka och ritas. Med fil: dockan läses, och trädet över dess ytor byggs.
# Svaret är raden "SVAR " och JSON. Blender skriver egna rader både före och efter.
import json
import os
import sys
import tempfile
import time

import bpy
import numpy
from mathutils.bvhtree import BVHTree

START = time.monotonic()
BILD = (64, 48)
# En klotform av tjugo trianglar, delade i fyra två gånger.
TRIANGLAR = 320


def krav(villkor, text):
    if not villkor:
        raise RuntimeError(text)


def las_dockan(fil):
    """Läser filen i en tom scen och bygger ett träd per nät. Ger antalet trianglar."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Utan valet gör Blender ett eget litet nät som visar lederna.
    bpy.ops.import_scene.gltf(filepath=fil, disable_bone_shape=True)
    fardig = bpy.context.evaluated_depsgraph_get()
    antal = 0
    for nat in [ett for ett in bpy.context.scene.objects if ett.type == "MESH"]:
        trad = BVHTree.FromObject(nat, fardig)
        yta = nat.data
        yta.calc_loop_triangles()
        horn = numpy.empty(len(yta.vertices) * 3, dtype=numpy.float32)
        yta.vertices.foreach_get("co", horn)
        # Från en punkt utanför ska trädet hitta ytan.
        utanfor = horn.reshape(-1, 3).max(axis=0) + 1
        krav(trad.find_nearest(utanfor.tolist())[0] is not None, "Trädet hittar ingen yta.")
        antal += len(yta.loop_triangles)
    krav(antal > 0, "Filen har inga trianglar.")
    return antal


def rita(fil):
    """Ritar scenen med Cycles på processorn, med brusreducering. Ger bildens mått."""
    scen = bpy.context.scene
    kamera = bpy.data.objects.new("kamera", bpy.data.cameras.new("kamera"))
    kamera.location = (0, 0, 4)
    ljus = bpy.data.objects.new("ljus", bpy.data.lights.new("ljus", "SUN"))
    for sak in (kamera, ljus):
        scen.collection.objects.link(sak)
    scen.camera = kamera
    scen.render.engine = "CYCLES"
    scen.cycles.device = "CPU"
    scen.cycles.samples = 8
    scen.cycles.use_denoising = True
    scen.cycles.denoiser = "OPENIMAGEDENOISE"
    scen.render.resolution_x, scen.render.resolution_y = BILD
    scen.render.resolution_percentage = 100
    scen.render.image_settings.file_format = "PNG"
    scen.render.filepath = fil
    bpy.ops.render.render(write_still=True)
    bild = bpy.data.images.load(fil)
    punkter = numpy.empty(len(bild.pixels), dtype=numpy.float32)
    bild.pixels.foreach_get(punkter)
    ljushet = punkter.reshape(BILD[1], BILD[0], -1)[:, :, :3].mean(axis=2)
    krav(ljushet[BILD[1] // 2, BILD[0] // 2] > ljushet[0, 0] + 0.1, "Figuren syns inte i bilden.")
    return list(bild.size)


def egen_figur(mapp):
    fil = os.path.join(mapp, "figur.glb")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1)
    bpy.ops.export_scene.gltf(filepath=fil, export_format="GLB")
    trianglar = las_dockan(fil)
    krav(trianglar == TRIANGLAR, f"Figuren skulle ha {TRIANGLAR} trianglar och kom tillbaka med {trianglar}.")
    return trianglar, rita(os.path.join(mapp, "figur.png"))


def hogsta_minnet():
    """Processens högsta minne i byte. Talet finns bara på Linux, annars None."""
    try:
        with open("/proc/self/status", encoding="utf8") as fil:
            return next(int(rad.split()[1]) * 1024 for rad in fil if rad.startswith("VmHWM:"))
    except OSError:
        return None


def containerns_hogsta():
    """Talet som containerns gräns räknas på, med filerna som kärnan har i minnet. None utanför en container."""
    try:
        with open("/sys/fs/cgroup/memory.peak", encoding="utf8") as fil:
            return int(fil.read())
    except OSError:
        return None


egna = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if egna:
    trianglar, bild = las_dockan(egna[0]), None
else:
    with tempfile.TemporaryDirectory() as mapp:
        trianglar, bild = egen_figur(mapp)
svar = {
    "version": ".".join(map(str, bpy.app.version)),
    "trianglar": trianglar,
    "bild": bild,
    "processen": hogsta_minnet(),
    "containern": containerns_hogsta(),
    "ms": round((time.monotonic() - START) * 1000),
}
# Radbrytningen först: Blender kan ha skrivit en halv rad.
print("\nSVAR " + json.dumps(svar), flush=True)
