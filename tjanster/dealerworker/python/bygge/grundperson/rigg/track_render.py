# Körs i miljön matning: hittar kropp och händer i bilderna.
# Speglad ur games (motor/bygge/grundperson/rigg/track_render.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from pathlib import Path
import hashlib
import json
import sys
import cv2
import numpy as np
import mediapipe as mp
from render_source import sha256
from mediapipe.tasks.python import BaseOptions, vision

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import lokalt
models = lokalt.modell("pose_landmarker_heavy.task").parent
lokalt.modell("hand_landmarker.task")
out = Path(sys.argv[1])
base = lambda name: BaseOptions(model_asset_path=str(models/name))
pose_opt = vision.PoseLandmarkerOptions(base_options=base("pose_landmarker_heavy.task"))
hand_opt = vision.HandLandmarkerOptions(base_options=base("hand_landmarker.task"),
    num_hands=1, min_hand_presence_confidence=.35, min_hand_detection_confidence=.35)
data = json.loads((out/"views.json").read_text("utf-8"))
detectors = {"mediapipeVersion": mp.__version__, "poseSHA256": sha256(models/"pose_landmarker_heavy.task"),
             "handSHA256": sha256(models/"hand_landmarker.task")}


def rotated_hand(detector, image, wrist, direction, *, wide=False):
    h,w=image.shape[:2]
    center=wrist+direction*(39. if wide else 29.)
    theta=np.rad2deg(np.arctan2(direction[1],direction[0]))+90.
    crops = ([(theta,225,False),(0,215,False),(180,196,False),(theta,165,False),
              (0,270,False),(theta,280,False)] if wide else
             [(theta,156,False),(theta,210,False),(theta,156,True),
              (theta-26,176,False),(theta+26,176,False),(theta+90,156,True)])
    for angle,span,flip in crops:
        size=448 if wide else 340
        scale=size/span
        matrix=cv2.getRotationMatrix2D(tuple(center),angle,scale)
        matrix[:,2]+=size/2-center
        crop=cv2.warpAffine(image,matrix,(size,size),flags=cv2.INTER_CUBIC,
                            borderMode=cv2.BORDER_CONSTANT,borderValue=(183,183,183))
        if flip:crop=np.ascontiguousarray(crop[:,::-1])
        result=detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=crop))
        if not result.hand_landmarks:continue
        pts=np.array([[p.x*size,p.y*size] for p in result.hand_landmarks[0]])
        if flip:pts[:,0]=(size-1)-pts[:,0]
        pts=cv2.transform(pts[None,:,:],cv2.invertAffineTransform(matrix))[0]
        long=pts[12]-pts[0]
        if (np.linalg.norm(pts[0]-wrist)<45 and np.dot(long,direction)>22
                and 28<np.linalg.norm(long)<150 and np.all(pts>=0) and np.all(pts<[w,h])):
            return pts.tolist()
    return None


with vision.PoseLandmarker.create_from_options(pose_opt) as pose, vision.HandLandmarker.create_from_options(hand_opt) as hand:
    rendered = {}
    for v in data:
        path = out / v["name"]
        encoded = path.read_bytes()
        if "renderSHA256" in v:
            if hashlib.sha256(encoded).hexdigest() != v["renderSHA256"]:
                raise ValueError(f"{path.name} har bytts sedan riggvyn renderades.")
        v["detectors"] = detectors
        image = cv2.cvtColor(cv2.imdecode(np.frombuffer(encoded, dtype=np.uint8), cv2.IMREAD_COLOR),cv2.COLOR_BGR2RGB)
        h,w = image.shape[:2]
        full = mp.Image(image_format=mp.ImageFormat.SRGB, data=image)
        result = pose.detect(full)
        if not result.pose_landmarks:
            continue
        v["pose"] = p = [[lm.x*w, lm.y*h, lm.visibility] for lm in result.pose_landmarks[0]]
        rendered[v["name"]] = image
        v["hands"] = {}
        for side, i, mid, el in (("Left",15,19,13),("Right",16,20,14)):
            wrist = np.array(p[i][:2])
            ray = wrist - p[el][:2]
            ray /= max(1,np.linalg.norm(ray))
            center = (wrist+ray*32).astype(int)
            x,y = center-95
            x,y = max(x,0),max(y,0)
            crop = image[y:y+190,x:x+190]
            crop = cv2.resize(crop,(380,380),interpolation=cv2.INTER_LINEAR)
            detection = hand.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=crop))
            if detection.hand_landmarks:
                lm = detection.hand_landmarks[0]
                pts = [[x+j.x*190,y+j.y*190] for j in lm]
                if np.linalg.norm(np.array(pts[0])-wrist)<52:
                    v["hands"][side] = pts
            if side not in v["hands"]:
                extra=rotated_hand(hand,image,wrist,ray)
                if extra is not None:v["hands"][side]=extra
        print(v["angle"], list(v["hands"]), flush=True)
    for side, i, el in (("Left",15,13),("Right",16,14)):
        if sum(side in v.get("hands",{}) for v in data) >= 2:
            continue
        for v in data:
            if "pose" not in v or side in v["hands"] or abs(v["angle"]) > 60:
                continue
            p = v["pose"]
            if min(p[i][2],p[el][2]) < .5:
                continue
            wrist = np.array(p[i][:2])
            ray = wrist - p[el][:2]
            ray /= max(1,np.linalg.norm(ray))
            samples = cv2.GaussianBlur(rendered[v["name"]],(0,0),.95)
            extra = rotated_hand(hand,samples,wrist,ray,wide=True)
            if extra is not None:
                v["hands"][side] = extra
                v.setdefault("extraHandvyer",[]).append(side)
                print("Bredare handvy",v["angle"],side,flush=True)
(out/"tracked.json").write_text(json.dumps(data), "utf-8")
