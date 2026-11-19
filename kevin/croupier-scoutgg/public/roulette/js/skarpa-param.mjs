// skarpa-param.mjs - the pure part of js/skarpa.mjs (SV2-892): the pass values for one frame of the close-up, no three.js
// import, so the test suite can run it in node.
export const FORVAL = { blandare: 0.018, maxblur: 0.0065, efterbild: 0.42 };   // aperture (1/m), max blur (uv), trail damp
const klamma = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const mjuk = (u) => { const e = klamma(u); return e * e * (3 - 2 * e); };

/**
 * The pass values for one frame of the follow shot (pure, tested):
 *   u      how far into the shot the dolly is (0 at the cut from S3, 1 when the close-up is reached)
 *   fart   the ball's speed, m/s (the trail: nothing under 0.3 m/s, full from 1.5 m/s - a resting ball is drawn sharp)
 *   fokus  the distance camera -> ball, m (the plane in focus)
 *   forsta true on the first frame in the shot: the trail's history is empty, so damp is 0 (no dark frame at the cut)
 */
export function skarpaParam({ u = 1, fart = 0, fokus = 1.5, forsta = false, blandare = FORVAL.blandare, maxblur = FORVAL.maxblur, efterbild = FORVAL.efterbild } = {}) {
  const s = mjuk(u);
  return {
    focus: Math.max(0.05, fokus),
    aperture: blandare * s,
    maxblur,
    damp: forsta ? 0 : efterbild * s * klamma((fart - 0.3) / 1.2),
  };
}

