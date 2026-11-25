import json, os, sys
import numpy as np
from planar_track import load, track, planar, classes, cv2
PUB = "/Users/kevinnegash/Desktop/croupier/kevin/croupier-scoutgg/public"
DID = "skorpion"
manifest = json.load(open(os.path.join(PUB, 'media/manifest.json')))
CENTRE = {d['id'].replace('deal_pos', '').replace('deal_', ''): (d['kort']['cx'], d['kort']['cy']) for d in manifest['deal']}
tracks, land = {}, {}
# Skorpionens vita-kort-takes (inga v-varianter, ingen flip)
for k in ['1', '2', '3', '4', '5', '6', '7', 'dealer']:
    take = 'posdealer' if k == 'dealer' else 'pos' + k
    cx, cy = CENTRE[k]
    path = os.path.join(PUB, f'media/dealers/{DID}/v2/{take}.mp4')
    fr = load(path); n = len(fr)
    det = {f: v[0] for f, v in track(fr, cx, cy)[0].items()}
    pl = planar(fr, det, det[n - 1]); first = min(pl)
    def paper(f, q):
        m = np.zeros(fr[f].shape[:2], np.uint8); cv2.fillPoly(m, [np.round(q).astype(np.int32)], 1); m = m.astype(bool) & classes(fr[f])
        return np.median(fr[f][m][:, ::-1], axis=0).round().astype(int).tolist() if m.sum() > 50 else [235, 235, 235]
    rel = lambda q: [[round(float(x) - cx, 2), round(float(y) - cy, 2)] for x, y in q]
    tracks[k] = {'firstFrame': first, 'frames': [{'q': rel(pl[f]), 'p': rel(pl[f]), 'body': rel(pl[f]), 'paper': paper(f, pl[f])} for f in range(first, n)]}
    gl = n - 1
    while gl - 1 in pl and np.linalg.norm(pl[gl - 1] - pl[n - 1], axis=1).mean() < 1.0: gl -= 1
    land[k] = gl
    print(f'{k:8s} {take:12s} face-up {first:2d}  rests {gl:2d}')
open(os.path.join(PUB, f'dealer-card-tracks-{DID}.js'), 'w').write(
    '// Skorpion card tracks (build-skorpion-tracks.py, 19 Nov): planar corner-pin track of the dealt white card, ECC homographies.\n'
    f'export const {DID.upper()}_FACE_TRACKS = ' + json.dumps(tracks, separators=(',', ':')) + ';\n')
print('LAND', json.dumps(land, separators=(',', ':')))
