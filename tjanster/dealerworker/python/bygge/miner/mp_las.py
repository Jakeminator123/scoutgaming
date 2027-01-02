# Körs i miljön matning: hittar ansiktets punkter och värden i bilder.
# Speglad ur games (motor/bygge/miner/mp_las.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import json
import sys
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

sys.path.insert(1, str(Path(__file__).resolve().parents[1]))
import lokalt

MODELL = lokalt.modell("face_landmarker.task")


def main(ut: str, bilder: list[str]) -> None:
    bas = mp.tasks.BaseOptions(model_asset_buffer=MODELL.read_bytes())
    val = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=bas, running_mode=mp.tasks.vision.RunningMode.IMAGE, num_faces=1,
        output_face_blendshapes=True, output_facial_transformation_matrixes=True,
        min_face_detection_confidence=0.3, min_face_presence_confidence=0.3)
    svar = {}
    with mp.tasks.vision.FaceLandmarker.create_from_options(val) as lasare:
        for fil in bilder:
            bgr = cv2.imdecode(np.fromfile(fil, dtype=np.uint8), cv2.IMREAD_COLOR)
            if bgr is None:
                svar[fil] = None
                continue
            rgb = np.ascontiguousarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            r = lasare.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
            if not r.face_landmarks:
                svar[fil] = None
                continue
            svar[fil] = {
                "bredd": int(rgb.shape[1]), "hojd": int(rgb.shape[0]),
                "punkter": [[round(p.x, 6), round(p.y, 6), round(p.z, 6)] for p in r.face_landmarks[0]],
                "varden": {c.category_name: round(float(c.score), 5) for c in r.face_blendshapes[0]},
                "matris": np.asarray(r.facial_transformation_matrixes[0]).round(5).tolist(),
            }
    with open(ut, "w", encoding="utf-8", newline="\n") as f:
        json.dump(svar, f, ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
