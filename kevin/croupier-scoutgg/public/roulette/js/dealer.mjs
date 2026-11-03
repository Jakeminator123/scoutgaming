// Dealern: grönt klipp eller grön stillbild, nycklad i en fragment-shader och ritad över hjulet (förmultiplicerad alfa).
// Nyckeln är metodik/videoklipp/skript/greenscreen/linjar-nyckel.py översatt rad för rad:
//   d = g − max(r, b);  D = samma för skärmen S;  dF = min(minsta d inom FG px, 0);  nära = något d > 0,3 inom FG px
//   a = nära ? (D − T1 − d) / (D − T1 − (dF + T0)) : 1   (klämt, < 0,02 → 0, > 0,98 → 1)
//   P = I − (1 − a)·S, P_g ≤ max(P_r, P_b), P ≤ a        (förmultiplicerad förgrund)
// Python tar min/max över hela 9×9-rutan; här 16 grannar på 2 och 4 px avstånd (verktyg/jamfor-nyckel.mjs mäter skillnaden).
// Därefter rumsgraderingen F' = lift + F·(gain − lift), förmultiplicerat: lift·a + P·(gain − lift).
// Klippen är 1920×1088: rad y i bilden (1080) hämtas från rad y + beskarTopp i klippet, pixel för pixel (texelFetch).
// Två källor (A och B) blandas med uMix, så att byten vila ↔ kast kan tonas över några rutor.
// Underlaget (Emil 1 nov): startbilden s3 fyller glappet mellan Astrid och hjulets bakkant (kroppen ned bakom kanten), och
// kastklippen bygger på den. Vilan och idle-klippen har kvar den äldre kroppen; där de är genomskinliga inom glappets ruta
// ritas s3-kroppen under dem (samma nyckel och gradering), så att bytet vila ↔ kast inte hoppar. Kastklippen har
// utanUnderlag (kroppen finns redan i klippet).

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uA, uB, uU;
uniform ivec2 uMaxA, uMaxB;
uniform int uOffA, uOffB;
uniform vec3 uSA, uSB, uSU, uLift, uGain;
uniform float uMix, uSynlig, uUA, uUB;
uniform vec4 uURuta;                       // glappets ruta i gl_FragCoord (x0, y0, x1, y1)
uniform sampler2D uLapp;                   // läppsynkens munlapp (Emil 2 nov): färg överst 256x256, masken (grå) under
uniform vec4 uLappRuta;                    // lappens ruta i källans bildpixlar (x, y uppifrån, b, h)
uniform int uLappSida;                     // 0 ingen, 1 källa A, 2 källa B
const float T0 = 0.03, T1 = 0.05;
float dOf(vec3 c) { return c.g - max(c.r, c.b); }
// munlappen blandas in i källans färg FÖRE nyckeln (som blackjackens dealer-layer.js), så att munnen nycklas med kroppen
vec3 lapp(vec3 I, ivec2 p, ivec2 mx) {
  vec2 pix = vec2(float(p.x) + 0.5, float(mx.y - p.y) + 0.5);          // flipY: texturens rad p.y = bildens rad mx.y − p.y
  vec2 lu = (pix - uLappRuta.xy) / uLappRuta.zw;
  if (lu.x <= 0.0 || lu.x >= 1.0 || lu.y <= 0.0 || lu.y >= 1.0) return I;
  vec3 lc = texture2D(uLapp, vec2(lu.x, lu.y * 0.5)).rgb;
  float m = clamp(texture2D(uLapp, vec2(lu.x, 0.5 + lu.y * 0.5)).r, 0.0, 1.0);
  return mix(I, lc, m);
}
vec4 nyckel(sampler2D t, ivec2 p, ivec2 mx, vec3 S, bool medLapp) {
  vec3 I = texelFetch(t, clamp(p, ivec2(0), mx), 0).rgb;
  if (medLapp) I = lapp(I, p, mx);
  float d = dOf(I), dmin = d;
  bool nara = d > 0.3;
  for (int r = 2; r <= 4; r += 2) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    float dn = dOf(texelFetch(t, clamp(p + ivec2(i, j) * r, ivec2(0), mx), 0).rgb);
    dmin = min(dmin, dn); nara = nara || dn > 0.3;
  }
  float D = S.g - max(S.r, S.b), dF = min(dmin, 0.0);
  float a = nara ? clamp((D - T1 - d) / max(D - T1 - (dF + T0), 1e-3), 0.0, 1.0) : 1.0;
  a = a < 0.02 ? 0.0 : (a > 0.98 ? 1.0 : a);
  vec3 P = clamp(I - (1.0 - a) * S, 0.0, 1.0);
  P.g = min(P.g, max(P.r, P.b));
  P = min(P, vec3(a));
  return vec4(uLift * a + P * (uGain - uLift), a);
}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 c = vec4(0.0);
  if (uMix < 1.0) c += (1.0 - uMix) * nyckel(uA, q + ivec2(0, uOffA), uMaxA, uSA, uLappSida == 1);
  if (uMix > 0.0) c += uMix * nyckel(uB, q + ivec2(0, uOffB), uMaxB, uSB, uLappSida == 2);
  float wU = (1.0 - uMix) * uUA + uMix * uUB;
  if (wU > 0.0 && c.a < 1.0 && gl_FragCoord.x >= uURuta.x && gl_FragCoord.x <= uURuta.z && gl_FragCoord.y >= uURuta.y && gl_FragCoord.y <= uURuta.w)
    c += (1.0 - c.a) * wU * nyckel(uU, q, ivec2(1919, 1079), uSU, false);
  gl_FragColor = c * uSynlig;
}`;

export function skapaDealer(H, GRAD, UNDERLAG) {                        // GRAD: rummets {lift, gain}; UNDERLAG: {fil, ruta, skarm} eller inget
  const { THREE } = H;
  const tom = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); tom.needsUpdate = true;
  const u = {
    uA: { value: tom }, uB: { value: tom }, uMaxA: { value: new THREE.Vector2(0, 0) }, uMaxB: { value: new THREE.Vector2(0, 0) },
    uOffA: { value: 0 }, uOffB: { value: 0 }, uSA: { value: new THREE.Vector3(34 / 255, 202 / 255, 68 / 255) },
    uSB: { value: new THREE.Vector3(34 / 255, 202 / 255, 68 / 255) }, uLift: { value: new THREE.Vector3(...GRAD.lift) },
    uGain: { value: new THREE.Vector3(...GRAD.gain) }, uMix: { value: 0 }, uSynlig: { value: 1 },
    uU: { value: tom }, uSU: { value: new THREE.Vector3(34 / 255, 202 / 255, 68 / 255) }, uUA: { value: 0 }, uUB: { value: 0 },
    uURuta: { value: new THREE.Vector4(1, 1, 0, 0) },                    // tom ruta tills underlaget laddats
    uLapp: { value: tom }, uLappRuta: { value: new THREE.Vector4(0, 0, 1, 1) }, uLappSida: { value: 0 },
  };
  let harUnderlag = false;
  if (UNDERLAG?.fil) {                                                  // ruta [x0, y0, x1, y1] i bildens rader (y nedåt) -> gl_FragCoord (y uppåt)
    const k = bildKalla(H, UNDERLAG.fil, { skarm: UNDERLAG.skarm ?? [34, 202, 68] });
    k.klar.then(() => {
      const [x0, y0, x1, y1] = UNDERLAG.ruta;
      u.uU.value = k.tex; u.uSU.value.set(...k.skarm.map((v) => v / 255));
      u.uURuta.value.set(x0, 1079 - y1, x1 + 1, 1080 - y0); harUnderlag = true;
      for (const s of ["A", "B"]) if (sidor[s]) u["uU" + s].value = sidor[s].utanUnderlag ? 0 : 1;
    }).catch((e) => console.warn("underlaget:", e.message));
  }
  const sidor = { A: null, B: null };
  let lappTex = null, lappNyckel = null;
  // ivec2-uniformer: three skickar Vector2 som ivec2 när shadern deklarerar ivec2
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: "void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scen = new THREE.Scene(); scen.add(quad);
  const kam = new THREE.Camera();

  const satt = (sida, kalla) => {
    const k = sida === "A" ? "A" : "B";
    u["u" + k].value = kalla.tex;
    u["uMax" + k].value.set(1919, kalla.hojd - 1);
    u["uOff" + k].value = kalla.hojd - 1080 - kalla.beskarTopp;   // flipY: texturens rad = gl_FragCoord.y + (hojd − 1080 − beskarTopp)
    u["uS" + k].value.set(...kalla.skarm.map((v) => v / 255));
    sidor[k] = kalla; u["uU" + k].value = harUnderlag && !kalla.utanUnderlag ? 1 : 0;
  };
  return {
    material: mat, uniforms: u,
    // visa en källa, eller tona från nuvarande A till ny källa (mix 0 → 1 sköts av anroparen)
    visa(kalla) { satt("A", kalla); u.uMix.value = 0; this.a = kalla; this.b = null; },
    tonaTill(kalla) { satt("B", kalla); this.b = kalla; },
    mix(v) { u.uMix.value = v; if (v >= 1 && this.b) { const b = this.b; this.visa(b); } },
    rita(renderer) { const ac = renderer.autoClear; renderer.autoClear = false; renderer.render(scen, kam); renderer.autoClear = ac; },
    // läppsynkens munlapp på den källa som visar talklippet (sida "A"/"B"), eller av (null). lapp = {bitmap, rect, key} ur
    // js/lappar.mjs; rect i tagningens pixlar (1920x1088): vilobilden (1080 rader) är tagningens rad 4–1083
    lapp(sida, l) {
      if (!l) { u.uLappSida.value = 0; return; }
      const kalla = sida === "A" ? this.a : this.b;
      if (!kalla) { u.uLappSida.value = 0; return; }
      if (l.key !== lappNyckel) {
        lappNyckel = l.key;
        // en lapp i en annan storlek (läppsynkens kvalitetsnivåer, segt internet: 256x512 eller 128x256) får en ny textur;
        // three.js allokerar texturens minne en gång och kan inte byta storlek på den
        if (lappTex && (lappTex.image?.width !== l.bitmap.width || lappTex.image?.height !== l.bitmap.height)) { lappTex.dispose(); lappTex = null; }
        if (!lappTex) { lappTex = new THREE.Texture(l.bitmap); lappTex.flipY = false; lappTex.generateMipmaps = false;
          lappTex.minFilter = lappTex.magFilter = THREE.LinearFilter; lappTex.colorSpace = THREE.NoColorSpace; }
        else lappTex.image = l.bitmap;
        lappTex.needsUpdate = true; u.uLapp.value = lappTex;
      }
      const dy = (1088 - (kalla.hojd ?? 1088)) / 2;
      u.uLappRuta.value.set(l.rect[0], l.rect[1] - dy, l.rect[2], l.rect[3]);
      u.uLappSida.value = sida === "A" ? 1 : 2;
    },
  };
}

// källor
export function videoKalla(H, fil, { hojd = 1088, beskarTopp = 4, skarm = [34, 202, 68], loop = false } = {}) {
  const { THREE } = H;
  const v = document.createElement("video");
  Object.assign(v, { src: fil, muted: true, playsInline: true, preload: "auto", loop, crossOrigin: "anonymous" });
  const tex = new THREE.VideoTexture(v);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.colorSpace = THREE.NoColorSpace;
  const klar = new Promise((ok, fel) => { v.addEventListener("loadeddata", ok, { once: true }); v.addEventListener("error", () => fel(Error("video: " + fil)), { once: true }); });
  v.load();
  return { typ: "video", video: v, tex, hojd, beskarTopp, skarm, klar };
}
export function bildKalla(H, fil, { hojd = 1080, beskarTopp = 0, skarm = [34, 202, 68] } = {}) {
  const { THREE } = H;
  const klar = new Promise((ok, fel) => new THREE.TextureLoader().load(fil, (t) => {
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; ok(t);
  }, undefined, () => fel(Error("bild: " + fil))));
  const k = { typ: "bild", tex: null, hojd, beskarTopp, skarm, klar: klar.then((t) => { k.tex = t; }) };
  return k;
}
