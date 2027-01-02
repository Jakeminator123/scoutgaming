# Körs i miljön matning: hittar ansiktets punkter i bilden.
# Speglad ur games (motor/bygge/grundperson/portratt/mesh_landmark.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import hashlib
import json
import sys
import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions,vision

sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
import lokalt
model=lokalt.modell('face_landmarker.task')
folder=Path(sys.argv[1])
with vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=str(model)),num_faces=1)) as landmarker:
    source=folder/'meshy-front-diagnos.jpg'
    image=cv2.imread(str(source))
    result=landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(image,cv2.COLOR_BGR2RGB)))
    assert len(result.face_landmarks)==1, 'No face detected in the rendered Meshy head'
    points=[dict(x=p.x,y=p.y,z=p.z) for p in result.face_landmarks[0]]
    metadata={'points':points,'size':[image.shape[1],image.shape[0]],'source':source.name,
              'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'model_sha256':hashlib.sha256(model.read_bytes()).hexdigest()}
    (folder/'meshy-frontpunkter.json').write_text(json.dumps(metadata,indent=1),'utf8')
    print(len(points),'face points')
