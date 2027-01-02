# Hittar ansikte och kropp i en bild, och räknar vinkel, ljus och skärpa.
# Speglad ur games (motor/mediapipe_matt.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from contextlib import contextmanager
import math

import cv2
import numpy as np

from . import kvalitet

NASION, CHIN = 168, 152


def angles(m) -> tuple[float, float, float]:
    m = np.asarray(m)
    yaw = -math.degrees(math.atan2(m[0, 2], m[2, 2]))
    pitch = math.degrees(math.atan2(m[1, 2], math.hypot(m[0, 2], m[2, 2])))
    roll = math.degrees(math.atan2(m[1, 0], m[0, 0]))
    return yaw, pitch, roll


def sharpness(gray: np.ndarray, pts: np.ndarray) -> float:
    scale = 200.0 / max(1.0, float(np.linalg.norm(pts[NASION] - pts[CHIN])))
    x0, y0 = np.maximum(pts.min(0) - 5, 0).astype(int)
    x1, y1 = np.minimum(pts.max(0) + 5, [gray.shape[1] - 1, gray.shape[0] - 1]).astype(int)
    crop = gray[y0:y1, x0:x1]
    if crop.size < 400:
        return 0.0
    crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    return float(cv2.Laplacian(crop.astype(np.float32), cv2.CV_32F, ksize=3).var())


def _ljus(gra, punkter, hojd):

    h, w = gra.shape
    x0, y0 = np.maximum(0, np.floor(punkter.min(0) - 5)).astype(int)
    x1, y1 = np.minimum([w-1, h-1], np.ceil(punkter.max(0) + 5)).astype(int)
    if x1 <= x0 or y1 <= y0 or (x1-x0)*(y1-y0) < 400:
        return None
    k = min(200 / max(hojd, 1), 640 / max(x1-x0, y1-y0), 4)
    s = (max(3, round((x1-x0)*k)), max(3, round((y1-y0)*k)))
    g = cv2.resize(gra[y0:y1, x0:x1], s, interpolation=cv2.INTER_AREA)
    mitt = (s[0]+1)//2
    v, h = float(g[:, :mitt].mean()), float(g[:, mitt:].mean())
    return dict(medel=round(float(g.mean()), 1), andel_utfratt=round(float((g > 245).mean()), 4),
                sidoskillnad=round((v-h) / max(v+h, 1), 3))


def _maskplan(mask):
    if mask is not None and mask.ndim == 3 and mask.shape[2] == 1:
        return mask[:, :, 0]
    return mask


def _bakgrund(rgb, mask, *, kontrollpunkter=()):

    mask = _maskplan(mask)
    if (mask is None or mask.shape != rgb.shape[:2] or not np.isfinite(mask).all()
            or mask.min() < 0 or mask.max() > 1 or not (mask > .8).any()):
        return None
    yta = cv2.erode((mask < .05).astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool)
    if yta.mean() < .1:
        return None
    if len(kontrollpunkter):
        xy = np.asarray(kontrollpunkter)
        if not np.isfinite(xy).all() or xy.min() < 0 or xy.max() >= 1:
            return None
        h, w = yta.shape
        horn = cv2.convexHull((xy * (w, h)).astype(np.int32))
        ansikte = np.zeros((h, w), np.uint8)
        cv2.fillConvexPoly(ansikte, horn, 1)
        if (yta & ansikte).any():
            return None
    gra = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    kanter = cv2.Canny(cv2.GaussianBlur(gra, (5, 5), 1), 60, 120)
    return dict(andel=round(float(yta.mean()), 4), medel=round(float(gra[yta].mean()), 1),
                spridning=round(float(gra[yta].std()), 1), kantandel=round(float((kanter[yta] > 0).mean()), 5))


def konturprov(rgb, mask):

    mask = _maskplan(mask)
    utsida = mask < .05
    yta = cv2.erode(utsida.astype(np.uint8), np.ones((13, 13), np.uint8))
    radie = max(1, round(max(mask.shape)/16))
    sida = 2*radie+1
    inre = cv2.erode((~utsida).astype(np.uint8), np.ones((sida, sida), np.uint8))
    band = (yta == 0) & (inre == 0)
    if not band.any():
        return None
    gra = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    return dict(spridning=round(float(gra[band].std()), 1), inat_px=radie,
                osaker_andel=round(float(((mask >= .05) & (mask <= .8)).mean()), 4),
                tackning="obekräftad")


def _maskmatt(rgb, pose, kontrollpunkter):
    masker = pose.segmentation_masks
    if len(pose.pose_landmarks) != 1 or not masker or len(masker) != 1:
        return {"bakgrund": None}
    mask = masker[0].numpy_view()
    bg = _bakgrund(rgb, mask, kontrollpunkter=kontrollpunkter)
    if bg is None:
        return {"bakgrund": None}
    return {"bakgrund": bg, "kontur": konturprov(rgb, mask)}


def axelprov(pose, yaw):
    if len(pose.pose_landmarks) != 1 or len(pose.pose_world_landmarks) != 1:
        return {"skal": "En tydlig kropp behövs."}
    punkter = pose.pose_landmarks[0]

    def synliga(*index):
        return all((punkter[i].visibility or 0) >= .7 and .02 <= punkter[i].x <= .98
                   and .02 <= punkter[i].y <= .98 for i in index)

    svar = dict(hofter=synliga(23, 24), armbagar=synliga(13, 14), handleder=synliga(15, 16))
    if not synliga(11, 12):
        return dict(svar, skal="Axelpunkter osäkra eller för nära kanten.")
    v, h = pose.pose_world_landmarks[0][11:13]
    dx, dz = v.x-h.x, h.z-v.z
    if not all(math.isfinite(x) for x in (dx, dz, yaw)) or dx <= 0:
        return dict(svar, skal="Axelriktningen kan inte bestämmas.")
    vinkel = math.degrees(math.atan2(dz, dx))
    return dict(svar, axlar_grad=round(vinkel, 2), skillnad_grad=round(yaw-vinkel, 2))


@contextmanager
def matare(modeller):
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    cv2.setNumThreads(3)
    ansikte = vision.FaceLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(modeller / "face_landmarker.task")),
        num_faces=2, output_facial_transformation_matrixes=True, output_face_blendshapes=True,
        min_face_detection_confidence=.3, min_face_presence_confidence=.3)
    kropp = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(modeller / "pose_landmarker_heavy.task")),
        output_segmentation_masks=True, num_poses=2)

    def mat(bgr):
        h, w = bgr.shape[:2]
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        ans = fdet.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
        rad = dict(bredd=w, hojd=h, ansikten=len(ans.face_landmarks))
        if rad["ansikten"] != 1:
            return rad
        relativa = np.array([(p.x, p.y) for p in ans.face_landmarks[0]])
        punkter = (relativa * (w, h)).astype(np.float32)
        yaw, pitch, roll = angles(ans.facial_transformation_matrixes[0])
        bs = {c.category_name: c.score for c in ans.face_blendshapes[0]}
        hojd = float(np.linalg.norm(punkter[NASION] - punkter[CHIN]))
        if not np.isfinite(punkter).all() or not hojd > 0:
            return rad
        kant = punkter / np.array([w, h], np.float32)
        gra = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        rad.update(yaw=round(yaw, 2), pitch=round(pitch, 2), roll=round(roll, 2), ansiktshojd_px=round(hojd, 1),
                   skarpa=round(sharpness(gra, punkter), 1), ljus=_ljus(gra, punkter, hojd),
                   kantavstand=round(float(min(kant.min(), 1-kant.max())), 4),
                   blink=max(bs["eyeBlinkLeft"], bs["eyeBlinkRight"]),
                   ogon_skillnad=round(abs(bs["eyeBlinkLeft"]-bs["eyeBlinkRight"]), 4),
                   kak=bs["jawOpen"],
                   leende=max(bs["mouthSmileLeft"], bs["mouthSmileRight"]),
                   lappglipa=float(np.linalg.norm(punkter[13] - punkter[14])) / hojd)
        rad.update(kvalitet.signaler(bs, rad["lappglipa"]))
        k = min(1, 384 / max(w, h))
        liten = cv2.resize(rgb, (max(1, round(w*k)), max(1, round(h*k))), interpolation=cv2.INTER_AREA)
        pose = pdet.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=liten))
        rad["kroppar"] = len(pose.pose_landmarks)
        rad["axelprov"] = axelprov(pose, rad["yaw"])
        rad.update(_maskmatt(liten, pose, relativa))
        return rad

    with vision.FaceLandmarker.create_from_options(ansikte) as fdet, vision.PoseLandmarker.create_from_options(kropp) as pdet:
        yield mat
