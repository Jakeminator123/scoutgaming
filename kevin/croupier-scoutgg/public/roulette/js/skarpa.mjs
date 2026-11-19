// skarpa.mjs - the close-up's depth of field and motion blur (SV2-892, Antonio/Betsson 18 Nov: "far from realistic once the
// ball is released and the camera zooms in"). The wide shots (S1, S3) are drawn straight to the canvas as before. Only the
// follow shot ("folj": the dolly down to the ball and the close-up that follows it) goes through a post chain:
//   RenderPass -> BokehPass (focus on the ball, the far rim and the near rim soften) -> AfterimagePass (a short, bright
//   trail on what moves fast: the ball and the rotor's numbers, like a camera's motion blur) -> OutputPass (tone mapping
//   and sRGB, which the renderer does itself when it draws to the screen but not into a render target).
// Both effects ramp in with the dolly (u 0->1), so the cut from S3 into the shot has no step, and the trail follows the
// ball's speed: nothing on a resting ball, so the drawn number is read sharp.
// Off on the phone (the scissor crop and the GPU), on the "lag" quality level and with ?dof=0. ?dof=<aperture>,
// ?maxblur=<uv>, ?efterbild=<0..1> tune it (the wheel test page 3d/roulette-hjul-v2.html has the same knobs).
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { AfterimagePass } from "three/addons/postprocessing/AfterimagePass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

import { FORVAL, skarpaParam } from "./skarpa-param.mjs";
export { FORVAL, skarpaParam };

// BokehPass draws the scene once more with a depth material to find the plane in focus. The room photo behind the wheel
// (scene.background) must not be in that pass: three draws the background plane through the same render list, and the
// override material would give it a depth that covers the wheel. Colour has already been drawn by the RenderPass.
class SkarpPass extends BokehPass {
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    const bak = this.scene.background;
    this.scene.background = null;
    try { super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive); } finally { this.scene.background = bak; }
  }
}

/**
 * skapaSkarpa(H, { pa, blandare, maxblur, efterbild }) -> { pa(), kvalitet(niva), rita({ u, fart, forsta }), slut() }
 *   rita()  draws scene+cam through the chain (the camera is already placed by stallKamera); returns true when it did
 *   slut()  call when a frame is drawn without the chain, so the next follow shot starts with an empty trail
 */
export function skapaSkarpa(H, { pa = true, blandare = FORVAL.blandare, maxblur = FORVAL.maxblur, efterbild = FORVAL.efterbild, bredd = 1920, hojd = 1080 } = {}) {
  const { THREE, renderer, scene, cam, boll } = H;
  let on = pa, lag = false, comp = null, bokeh = null, efter = null, inne = false;
  const tmp = new THREE.Vector3();
  const bygg = () => {
    const rt = new THREE.WebGLRenderTarget(bredd, hojd, { type: THREE.HalfFloatType, samples: 4 });
    comp = new EffectComposer(renderer, rt);
    comp.addPass(new RenderPass(scene, cam));
    bokeh = new SkarpPass(scene, cam, { focus: 1.5, aperture: 0, maxblur });
    comp.addPass(bokeh);
    efter = new AfterimagePass(0);
    comp.addPass(efter);
    comp.addPass(new OutputPass());
  };
  const rita = ({ u = 1, fart = 0, forsta = inne === false } = {}) => {
    if (!on || lag) return false;
    if (!comp) bygg();
    boll.updateWorldMatrix(true, false);
    const fokus = cam.position.distanceTo(boll.getWorldPosition(tmp));
    const p = skarpaParam({ u, fart, fokus, forsta, blandare, maxblur, efterbild });
    bokeh.uniforms.focus.value = p.focus; bokeh.uniforms.aperture.value = p.aperture; bokeh.uniforms.maxblur.value = p.maxblur;
    efter.uniforms.damp.value = p.damp;
    comp.render();
    inne = true;
    return true;
  };
  return {
    pa: () => on && !lag,
    kvalitet: (niva) => { lag = niva === "lag"; },
    rita,
    slut: () => { inne = false; },
    param: skarpaParam,
  };
}
