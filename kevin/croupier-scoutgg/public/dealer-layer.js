import { REST_TAKES } from './dealers.js';

// Keyed dealer layer for a green-screen dealer: drawn ABOVE the game cards, so
// his hands and arms always lie over every card. The room is the still below the
// cards; this canvas shows only him, keyed live from whichever clip is on screen
// (or his green start image between clips). After his filmed white card comes to
// rest, it is keyed out inside its landing spot so the game's valued card shows.
const VERT = `attribute vec2 p; varying vec2 uv;
void main(){ uv = vec2((p.x + 1.0) * .5, (1.0 - p.y) * .5); gl_Position = vec4(p, 0., 1.); }`;
// Kevin 22 Nov (screenshot 16:35): coloured specks in her dark suit and on the card in the shoe on the Mac only. Apple GPUs
// run mediump as 16-bit floats, and the key's colour maths (hsv, spill, rim) was not made for that; full precision where
// the GPU has it (every Mac, nearly every phone), mediump only as the fallback.
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform float S0; varying vec2 uv; uniform sampler2D tex;
uniform vec4 card; uniform float cardOn; uniform vec2 qa, qb, qc, qd; uniform float quadOn; uniform float quadGrow;
uniform vec2 skin;   // his skin hue and saturation (0..1), picked from his rest image
uniform vec3 lift, gain;   // the room's grade on him: its black point, and a nudge toward its light
uniform float finished;   // Emil's KLARA plates: already graded and despilled, so none of the clean-up below runs on them
uniform float mint; uniform vec4 mintRect; uniform vec2 mintCut;   // a dealer's mint-green clothes the key must keep (mintOf)
uniform vec4 jerseyK;   // the jersey's colour (jerseyOf): red over green from .x to .y, blue over red from .z to .w (dealers.js keyed.jersey)
uniform float bodyCut;   // the room's rail (y): below it a dealer's orange jersey is hidden, he sits behind the table (0 = off)
// Kevin 24 Nov ("he looks perfect in the studio with shadows"): the screen under his hands, arms and cards is darker than its
// own green, and that shade was keyed away with the green. shade = (the felt's first row, its green there, its green at the
// frame's foot, strength): below that row, green that is darker than the felt's own is laid on the table as transparent black.
// strength 0 (every dealer whose table does not say so): nothing changes.
uniform vec4 shade;
uniform float pkOn;   // 1: the clip carries its own matte (CorridorKey, script/ck_key.py): see pk() below
uniform float despillAvg;   // 1: green never above the mean of red and blue anywhere on him (dealers.js keyed.despill 'avg')
uniform sampler2D lipTex; uniform vec4 lipRect; uniform float lipOn;   // his talking mouth (lip-layer.js): colour above, mask below
uniform float lipShow;   // ?lipshow=1: the tracked box of his mouth drawn in colour (see the end of main)
// Emil 28 Oct: the desktop table shows his face near full size, where the patch's server-side sharpening reads as grain
// (Laplace variance 140 against 84-102 around it); .5 of a 5-tap cross blur brings it to the face's own. 0 on the phone.
uniform float lipSoft;
// How much of a source pixel is HIM (1) versus green screen (0). A wide band keeps
// see-through hair strands soft instead of cutting them out.
// Skorpion (Kevin 20 Nov): the adidas stripes on his sleeves and the green triangles on his shirt are a pale mint the key
// took for screen, so the room showed through his arms and the edges looked hard. Mint = green ahead, but with real red and
// more blue than the screen has (screen 17,210,74; stripe 131,237,160; chest 50,114,65), red not above blue (skin mixed into
// the screen has more red), and only in his arms and chest above the rail (mintRect), never past the shoe's corner
// (mintCut): its see-through plastic over the screen reads the same. 0 for every other dealer.
float mintOf(vec3 k, vec2 t){
  if (mint < .5) return 0.;
  vec2 p = t * vec2(1080., 1920.);
  if (p.x < mintRect.x || p.x > mintRect.z || p.y < mintRect.y || p.y > mintRect.w || (p.x > mintCut.x && p.y > mintCut.y)) return 0.;
  float g = max(k.g, .05);
  return step(k.r, k.b + .02) * step(max(k.r, k.b) + .03, k.g) * smoothstep(.16, .30, min(k.r, k.b) / g) * smoothstep(.40, .48, k.b / g);
}
float gx(vec2 t){ vec3 k = texture2D(tex, t).rgb; return (k.g - max(k.r, k.b)) * (1. - mintOf(k, t)); }
// An orange jersey texel (bodyCut): red far above green AND almost no blue against the red. Kevin 21 Nov 14:19 ("nu blir armarna
// påverkade"): red over green alone also took his pink fingertips, nails and tanned shadows; skin always keeps a share of blue.
float jerseyOf(vec3 k){ return step(.16, k.r) * smoothstep(jerseyK.x, jerseyK.y, k.r / max(k.g, .02)) * (1. - smoothstep(jerseyK.z, jerseyK.w, k.b / max(k.r, .02))); }
// Keylight-style matte: a wide soft band (hair edges keep partial alpha), then clip black/white so
// faint green noise in the suit or hair never turns see-through.
float solid(vec2 t){ return clamp((1. - smoothstep(.015, .24, gx(t)) - .04) / .92, 0., 1.); }
// Kevin 24 Nov ("im rather use opensource tools that are made for these situations ... really a opensource tool made for
// this"): a dealer's clips keyed by CorridorKey, Corridor Digital's open-source neural green-screen keyer (script/ck_key.py),
// come PACKED: each frame twice as tall, his colour premultiplied by his matte above, the matte below (with his shadow on the
// felt in it). Nothing of the green key below runs on them: pk(t) gives the straight colour and the matte at frame position t.
vec4 pk(vec2 t){
  float a = texture2D(tex, vec2(t.x, .5 + max(t.y, 1. / 1920.) * .5)).r;
  a = clamp((a - 2. / 255.) * (255. / 251.), 0., 1.);   // the encoder's floor and ceiling
  vec3 c = texture2D(tex, vec2(t.x, min(t.y, 1. - 1. / 1920.) * .5)).rgb;
  return vec4(min(c / max(a, 1. / 255.), vec3(1.)), a);
}
vec3 rgbAt(vec2 t){ return pkOn > .5 ? pk(t).rgb : texture2D(tex, t).rgb; }
vec3 hsv(vec3 c){ vec4 K = vec4(0., -1. / 3., 2. / 3., -1.); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6. * d + 1e-4)), d / (q.x + 1e-4), q.x); }   // 1e-4: mediump is fp16 on phones
vec3 rgb(vec3 h){ return h.z * mix(vec3(1.), clamp(abs(fract(h.xxx + vec3(1., 2. / 3., 1. / 3.)) * 6. - 3.) - 1., 0., 1.), h.y); }
// Spill to skin (the Hue vs Hue curve trick): green cast that survives the key (motion-blurred fingers,
// see-through edges) takes his skin hue at its own brightness, so it reads as skin instead of turning
// grey. Only hues where green leads (past yellow, up to cyan); saturation capped at his skin's, so no orange fringe.
vec3 unspill(vec3 c){ vec3 h = hsv(c); float band = smoothstep(.17, .22, h.x) * (1. - smoothstep(.45, .50, h.x));
  return mix(c, rgb(vec3(skin.x, min(h.y, skin.y), h.z)), band); }
// Signed distance of p inside edge a->b of a clockwise (screen, y down) quad.
float edge(vec2 p, vec2 a, vec2 b){ vec2 e = b - a; return (e.x * (p.y - a.y) - e.y * (p.x - a.x)) / max(length(e), 1e-3); }
void main(){
  // Bring him to Astrid's size and seat: everything above the table edge (y 715),
  // arms included, is scaled to S0 about the table centre (1 = the plate is already at her size). Widths ease back to 1.0
  // only below his resting hands (760-900), so every card he lays on the seats
  // (y 895 and lower) stays exactly where it was filmed.
  vec2 q = uv * vec2(1080., 1920.);
  float s = mix(S0, 1., smoothstep(760., 900., q.y));
  vec2 src = vec2(540. + (q.x - 540.) / s, q.y < 715. ? 715. - (715. - q.y) / S0 : q.y);
  vec2 suv = src / vec2(1080., 1920.);
  if (suv.x < 0. || suv.x > 1. || suv.y < 0. || suv.y > 1.) { gl_FragColor = vec4(0.); return; }
  vec4 P = pkOn > .5 ? pk(suv) : vec4(0.);
  vec3 c = pkOn > .5 ? P.rgb : texture2D(tex, suv).rgb;
  // Speaking over a clip: the mouth patch for this very frame goes in before anything reads his colours (rorlig-lipsync.mjs).
  vec2 lu = (src - lipRect.xy) / lipRect.zw;
  if (lipOn > .5 && lu.x > 0. && lu.x < 1. && lu.y > 0. && lu.y < 1.) {
    vec3 lc = texture2D(lipTex, vec2(lu.x, lu.y * .5)).rgb;
    if (lipSoft > 0.) {   // the colour half only: its taps never reach the mask below
      float v = min(lu.y * .5, .5 - 1. / 512.), vu = max(v - 1. / 512., 0.), vd = min(v + 1. / 512., .5 - 1. / 512.);
      vec3 blur = (lc + texture2D(lipTex, vec2(lu.x - 1. / 256., v)).rgb + texture2D(lipTex, vec2(lu.x + 1. / 256., v)).rgb
        + texture2D(lipTex, vec2(lu.x, vu)).rgb + texture2D(lipTex, vec2(lu.x, vd)).rgb) / 5.;
      lc = mix(lc, blur, lipSoft);
    }
    c = mix(c, lc, clamp(texture2D(lipTex, vec2(lu.x, .5 + lu.y * .5)).r, 0., 1.));
  }
  float keep = mintOf(c, suv);   // his mint clothes keep their colour: no spill clean-up on them
  // Kevin 21 Nov ("hans kropp måste cuttas av lite tidigare"): the Betsson plates sit lower than the room (their table starts at
  // y 847, the room's rail at 714), so the orange jersey hung over the rail and the felt. Below the rail the jersey goes (red far
  // above green: their skin stays under 1.6, the jersey is 1.8 to 4); arms, hands, cards and the shoe stay in front of the table.
  // Its edges go too (the hem into the green, its sides): within 5 px of the jersey, the jersey mixed into the screen, i.e. green
  // as high as red, or yellow with almost no blue. Skin always has more red than green and a fair share of blue, so arms stay whole.
  float jersey = 0.;
  if (bodyCut > 0. && q.y > bodyCut - 6.) {
    vec2 o = vec2(5. / 1080., 5. / 1920.);
    float near = max(max(jerseyOf(rgbAt(suv + vec2(o.x, 0.))), jerseyOf(rgbAt(suv - vec2(o.x, 0.)))),
                     max(jerseyOf(rgbAt(suv + vec2(0., o.y))), jerseyOf(rgbAt(suv - vec2(0., o.y)))));
    float blend = max(step(.9 * c.r, c.g), 1. - step(.3 * c.r, c.b));
    // never right of x 800: the shoe and its card window (gold-brown edge) stay
    jersey = smoothstep(bodyCut - 6., bodyCut - 1., q.y) * step(q.x, 800.) * max(jerseyOf(c), near * blend);
  }
  // Green = green clearly above both red and blue, at any brightness (catches the
  // dark green shading of the table rim too). Skin, white shirt and black suit are not.
  // The matte is softened ~1.5 px (a 5-tap cross) so edges blend instead of stair-stepping.
  vec2 d = vec2(1.5 / 1080., 1.5 / 1920.);
  float a = pkOn > .5 ? P.a : .4 * solid(suv) + .15 * (solid(suv + vec2(d.x, 0.)) + solid(suv - vec2(d.x, 0.)) + solid(suv + vec2(0., d.y)) + solid(suv - vec2(0., d.y)));
  // Skin (his fingers) stays in front of the game's card; anything else on the moving card goes.
  float skin = step(.2, c.r) * step(c.g, c.r) * step(.06, c.r - c.b) * step(.42 * c.r, c.g);
  // Kevin compared the game with Emil's own composite: on his finished plates the spill and rim clean-up below left a
  // pink edge round the fingers and hollowed the hair and finger edges, so they keep their own pixels.
  // Spill: where he is see-through (hair, edges) any green cast left from the screen goes, on every plate.
  float edgeW = 1. - smoothstep(.75, 1., a);
  if (finished > .5 && pkOn < .5) c.g = mix(min(c.g, max(c.r, c.b) + .02 * (1. - edgeW)), c.g, keep);
  if (finished < .5 && pkOn < .5) {
  c = mix(unspill(c), c, keep);
  c.g = mix(min(c.g, mix(max(c.r, c.b) + .02, (c.r + c.b) * .5, edgeW)), c.g, keep);
  // Edge decontamination (Keylight): the plates carry a 1-3 px dark rim between hair and green with no
  // green in it, so no key removes it. Any pixel within 3 px of the screen takes the colour from 6 px
  // further inside instead.
  vec2 rim = vec2(0.);
  for (int i = 0; i < 8; i++) {
    float an = float(i) * .7853982;
    vec2 dir = vec2(cos(an), sin(an));
    rim += dir * step(.1, gx(suv + dir * vec2(3. / 1080., 3. / 1920.)));
  }
  float near = clamp(length(rim) / 2., 0., 1.);
  if (a > .01 && near > 0.) {
    vec2 inward = -normalize(rim);
    vec2 iuv = suv + inward * vec2(6. / 1080., 6. / 1920.);
    vec3 inner = texture2D(tex, iuv).rgb;
    inner = unspill(inner);
    c = mix(c, inner, near * (1. - smoothstep(.02, .08, gx(iuv))));
    a *= 1. - .3 * near;   // choke the outermost pixel a little, like Keylight's screen shrink
  }
  }
  // Kevin 24 Nov ("his hair still has some green"): round Skorpion Live's curls the clean-up above left an olive rim, green as
  // high as red with little blue: the edge clamp lets green up to the larger of red and blue where the key thinks he is solid.
  // For a dealer whose own colours never have green above the mean of red and blue (his skin, hair, arms: under 1 % of their
  // pixels, by at most a few levels; measured on his rest still), that is the clamp everywhere: the rim turns the brown of
  // his hair, nothing of him changes.
  if (despillAvg > .5) c.g = min(c.g, (c.r + c.b) * .5);
  // He stands BEHIND the table: the room's rail (y 714-726) must cover his torso, but his plate's own rail sits ~26 px
  // lower (738-756), so his jacket showed over the room's rail and hung onto the felt. In the band from the room's
  // rail down to his plate's rail he is hidden wherever his plate's rail (y 746) is clear green in that column, i.e.
  // nothing of him is in front of the table there; where an arm crosses his rail it crosses the room's too and stays.
  float railBand = smoothstep(710., 714., q.y) * (1. - smoothstep(735., 739., q.y));
  vec2 ruv = vec2(suv.x, 746. / 1920.), rdx = vec2(3. / 1080., 0.);
  float front = pkOn > .5 ? max(pk(ruv).a, max(pk(ruv + rdx).a, pk(ruv - rdx).a)) : max(solid(ruv), max(solid(ruv + rdx), solid(ruv - rdx)));
  // KLARA plates share the room's table pixels (rooms v2), so no offset to hide: the band showed the room's rail between his arms.
  a *= 1. - railBand * (1. - front) * (1. - finished);
  a *= 1. - jersey;
  // His landed white prop: neutral and bright inside the seat's card spot.
  vec2 px = uv * vec2(1080., 1920.);
  float inCard = step(abs(px.x - card.x), card.z) * step(abs(px.y - card.y), card.w);
  float paper = smoothstep(.62, .72, min(min(c.r, c.g), c.b)) * (1. - smoothstep(.06, .12, max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b)));
  a *= 1. - cardOn * inCard * paper;
  // His card in motion: the game draws the real card along the same track underneath.
  // Kevin 24 Nov (the moving card's "ghost" outlines): its motion blur and shadow reach a few pixels past the tracked card, so the
  // cut reaches quadGrow px out (it was 3); his skin is never cut
  float inQuad = step(-quadGrow, min(min(edge(px, qa, qb), edge(px, qb, qc)), min(edge(px, qc, qd), edge(px, qd, qa))));
  a *= 1. - quadOn * inQuad * (1. - skin);
  // Last, after the card checks read his real colours: sit him in the room (its blacks, its light).
  float sh = 0.;
  if (shade.w > 0. && px.y > shade.x && pkOn < .5) {   // a pkOn clip has his shadow in its matte already
    vec2 o = vec2(2. / 1080., 2. / 1920.);
    vec3 k0 = (texture2D(tex, suv).rgb * 2. + texture2D(tex, suv + vec2(o.x, 0.)).rgb + texture2D(tex, suv - vec2(o.x, 0.)).rgb + texture2D(tex, suv + vec2(0., o.y)).rgb + texture2D(tex, suv - vec2(0., o.y)).rgb) / 6.;
    float own = mix(shade.y, shade.z, clamp((px.y - shade.x) / (1920. - shade.x), 0., 1.));
    sh = shade.w * step(max(k0.r, k0.b) * 1.3 + .02, k0.g) * smoothstep(.12, .42, 1. - k0.g / own);   // .12: a take's clean screen varies ~5 % from take to take
  }
  gl_FragColor = vec4((lift + c * (gain - lift)) * a, a + (1. - a) * sh);
  // ?lipshow=1 (Kevin 26 Nov, showing Emil: "jag vill se motion trackingen vi gör live i spelet ... med någon färg"): the
  // tracked box of the body frame on screen (lapprutor: where his mouth is on every frame of every take) as a frame over
  // the finished picture. Green while his mouth is only followed; magenta while the generated mouth (MuseTalk) is drawn
  // in it, with a magenta wash where the patch's own mask lets that mouth through. Nothing of this without the switch.
  if (lipShow > .5) {
    vec2 e = min(lu, 1. - lu) * lipRect.zw;   // source pixels to the box's nearest edge, positive inside
    float inside = step(0., min(e.x, e.y)), band = inside * (1. - step(6., min(e.x, e.y)));
    vec3 col = lipOn > .5 ? vec3(1., .2, .85) : vec3(.25, 1., .45);
    float wash = lipOn > .5 ? inside * .3 * clamp(texture2D(lipTex, vec2(lu.x, .5 + lu.y * .5)).r, 0., 1.) : 0.;
    gl_FragColor = mix(gl_FragColor, vec4(col, 1.), max(band, wash));
  }
}`;

// Like the eyedropper on normal skin: median hue and saturation of the pixels the shader calls skin
// (warm, red above green, not the greenish ones) in his rest image.
function pickSkin(img) {
  const w = 270, h = 480, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data, hues = [], sats = [];
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    if (r < .2 || g > r || r - b < .06 || g < .42 * r) continue;
    const d = r - Math.min(g, b);
    hues.push(((g - b) / d / 6 + 1) % 1); sats.push(d / r);
  }
  if (hues.length < 50) return [.07, .45];
  const mid = a => a.sort((p, q) => p - q)[a.length >> 1];
  return [mid(hues), mid(sats)];
}

// Match him to the room behind him, as compositors do: its black point (darkest 2% of the room above
// the table) lifts his blacks, and its average colour nudges his white balance at the same brightness.
const ROOM_GRADE = .2;
function roomGrade(img) {
  const w = 135, h = 240, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
  const px = x.getImageData(0, Math.round(h * 150 / 1920), w, Math.round(h * 550 / 1920)).data, all = [];
  for (let i = 0; i < px.length; i += 4) all.push([px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]);
  const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  const avg = list => [0, 1, 2].map(k => list.reduce((t, c) => t + c[k], 0) / list.length);
  const dark = [...all].sort((p, q) => lum(p) - lum(q)).slice(0, Math.max(1, Math.round(all.length * .02)));
  const mean = avg(all);
  return { lift: avg(dark), gain: mean.map(v => 1 + ROOM_GRADE * (v / lum(mean) - 1)) };
}

export function createDealerLayer({ stage, still, land, cardAt, faceAt, scale = .8, inFrames = 0, keyHalf = [38, 48], finished = false, lips = null, mint = null, bodyCut = 0, shade = null, despill = null, packed = false, jersey = null, quadGrow = 8, cardOut = null }) {
  if (/[?&]dealer2d=1/.test(globalThis.location?.search ?? '')) return createDealerLayer2D({ stage, still, land, cardAt, inFrames, keyHalf, packed, cardOut });
  const canvas = document.createElement('canvas');
  canvas.className = 'dealer-layer'; canvas.width = 1080; canvas.height = 1920;
  canvas.setAttribute('aria-hidden', 'true');
  stage.querySelector('#gameCards').after(canvas);
  stage.classList.add('keyed-dealer');
  // Emil 10 Nov ("users must be able to play the game"): a browser can lose its WebGL at any moment (a GPU driver reset,
  // waking from sleep, too many tabs drawing). The dealer then vanished for good while the cards went on being dealt.
  // Now the layer sets itself up again when the context comes back, and where WebGL is missing, or does not come back
  // within 3 s, he is drawn on a plain 2D canvas instead (createDealerLayer2D): never an empty seat.
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true });
  if (!gl) { canvas.remove(); return createDealerLayer2D({ stage, still, land, cardAt, inFrames, keyHalf, packed, cardOut }); }
  let uCard, uCardOn, uQuad, uQuadOn, uSkin, uLift, uGain, uLipRect, uLipOn, uLipSoft, uLipShow;
  let lipSoft = 0, lipKey = '', lastStamp = '', lastSource = '', lost = false, gone = false;
  let skinNow = [.07, .45], gradeNow = null;   // kept here, so a restored context gets them back
  function setupGL() {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    uCard = gl.getUniformLocation(prog, 'card'); uCardOn = gl.getUniformLocation(prog, 'cardOn');
    uQuad = ['qa', 'qb', 'qc', 'qd'].map(n => gl.getUniformLocation(prog, n)); uQuadOn = gl.getUniformLocation(prog, 'quadOn');
    gl.uniform1f(gl.getUniformLocation(prog, 'quadGrow'), Number.isFinite(quadGrow) ? quadGrow : 8);
    gl.uniform1f(gl.getUniformLocation(prog, 'S0'), scale);
    gl.uniform1f(gl.getUniformLocation(prog, 'quadGrow'), Number.isFinite(quadGrow) ? quadGrow : 8);
    gl.uniform1f(gl.getUniformLocation(prog, 'finished'), finished ? 1 : 0);
    // a dealer's mint clothes (dealers.js keyed.mint, Skorpion): kept out of the key inside rect, except past the shoe corner cut
    gl.uniform1f(gl.getUniformLocation(prog, 'mint'), mint ? 1 : 0);
    gl.uniform4f(gl.getUniformLocation(prog, 'mintRect'), ...(mint?.rect ?? [0, 0, 0, 0]));
    gl.uniform2f(gl.getUniformLocation(prog, 'mintCut'), ...(mint?.cut ?? [1080, 1920]));
    gl.uniform1f(gl.getUniformLocation(prog, 'bodyCut'), bodyCut || 0);
    // Kevin 24 Nov ("her arms are not fixed"): the jersey's colour per dealer (dealers.js keyed.jersey). At the defaults the shaded
    // underside of the Betsson girl's warm-lit forearms passed for jersey (5 % of her skin) and was cut away in tatters at the rail
    gl.uniform4f(gl.getUniformLocation(prog, 'jerseyK'), ...(Array.isArray(jersey) && jersey.length === 4 && jersey.every(Number.isFinite) ? jersey : [1.6, 1.8, .22, .30]));
    gl.uniform4f(gl.getUniformLocation(prog, 'shade'), ...(Array.isArray(shade) && shade.length === 4 ? shade : [0, 0, 0, 0]));   // his shadows on the felt (dealers.js keyed.shade)
    gl.uniform1f(gl.getUniformLocation(prog, 'despillAvg'), despill === 'avg' ? 1 : 0);   // the strict despill (dealers.js keyed.despill)
    gl.uniform1f(gl.getUniformLocation(prog, 'pkOn'), packed ? 1 : 0);   // ('packed' is a reserved word in GLSL ES)   // CorridorKey's packed clips (dealers.js keyed.packed)
    uSkin = gl.getUniformLocation(prog, 'skin');
    gl.uniform2fv(uSkin, skinNow);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    uLift = gl.getUniformLocation(prog, 'lift'); uGain = gl.getUniformLocation(prog, 'gain');
    gl.uniform3fv(uLift, gradeNow?.lift ?? [0, 0, 0]); gl.uniform3fv(uGain, gradeNow?.gain ?? [1, 1, 1]);
    // The mouth patch lives on texture unit 1; the clip stays on unit 0.
    gl.uniform1i(gl.getUniformLocation(prog, 'tex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'lipTex'), 1);
    uLipRect = gl.getUniformLocation(prog, 'lipRect'); uLipOn = gl.getUniformLocation(prog, 'lipOn');
    gl.uniform1f(uLipOn, 0);
    uLipSoft = gl.getUniformLocation(prog, 'lipSoft');
    uLipShow = gl.getUniformLocation(prog, 'lipShow'); gl.uniform1f(uLipShow, 0);
    lipSoft = 0; gl.uniform1f(uLipSoft, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.activeTexture(gl.TEXTURE0);
    lipKey = ''; lastStamp = ''; lastSource = '';   // everything is uploaded again on the next frame
  }
  setupGL();
  let backTimer = 0;
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();   // without this the browser never gives the context back
    lost = true;
    clearTimeout(backTimer);
    backTimer = setTimeout(() => {
      if (!lost || gone) return;
      gone = true;   // the WebGL loop stops; the 2D layer takes his place
      createDealerLayer2D({ stage, still, land, cardAt, inFrames, keyHalf, replace: canvas, packed, cardOut });
    }, 3000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (gone) return;
    clearTimeout(backTimer);
    setupGL();
    lost = false;
  });
  // The room is the still under the cards; it changes when the player picks another room.
  const room = stage.querySelector('.still');
  const regrade = () => {
    if (finished || !room?.complete || !room.naturalWidth) return;   // finished plates are graded already: no lift on their blacks
    gradeNow = roomGrade(room); if (!lost) { gl.uniform3fv(uLift, gradeNow.lift); gl.uniform3fv(uGain, gradeNow.gain); } lastStamp = ''; lastSource = '';
  };
  room?.addEventListener('load', regrade);
  const img = new Image();
  // The stage waits dark (index.html, .pending) until the room and this dealer can both be drawn: then show it, two frames later.
  const reveal = () => { if (room?.complete && room.naturalWidth && img.complete && img.naturalWidth) requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('pending'))); };
  room?.addEventListener('load', reveal);
  img.onload = () => { skinNow = pickSkin(img); if (!lost) gl.uniform2fv(uSkin, skinNow); lastStamp = ''; lastSource = ''; reveal(); };
  img.src = still;
  const videos = [...stage.querySelectorAll('video')];
  let useFrames = typeof VideoFrame === 'function';
  let vfSeen = null;   // the last VideoFrame timestamp that was new, and the clip's time then
  // The tracked box in colour (the shader's last lines) and the generated mouth left out. The address decides (?lipshow=1,
  // ?lipsync=0) or, while the table runs, the test button (public/lip-test-button.js sets globalThis.LIP_TEST = { show, off };
  // Kevin 27 Nov: "add a button we simply can remove with lipsync on off and show the tracking with pink like yesterady").
  const lipShowUrl = /[?&]lipshow=1/.test(location.search), lipOffUrl = /[?&]lipsync=0/.test(location.search);
  const lipShow = () => globalThis.LIP_TEST?.show ?? lipShowUrl, lipOff = () => globalThis.LIP_TEST?.off ?? lipOffUrl;
  // ?liptrack=0 (Kevin 26 Nov, the side-by-side for Emil): the SAME mouth without the tracking, for comparison only. Every
  // patch is then drawn where his face is on the take's first frame and stays there while he moves.
  const lipFixed = /[?&]liptrack=0/.test(location.search);
  const lipDebug = /[?&]lipdebug=1/.test(location.search) || globalThis.SESSION_LOG ? (globalThis.__lip = { frames: 0, hits: 0, misses: [] }) : null;   // also for the local session log (session-log.js)
  // the frame each video presented last (requestVideoFrameCallback): what the mouth is chosen for where no VideoFrame is
  // made (below), and the session log's measure of the frame on screen (session-log.js "frame")
  for (const x of videos) if (x.requestVideoFrameCallback) { const seen = (_n, m) => { x._qa = { t: m.mediaTime, src: x.currentSrc }; x.requestVideoFrameCallback(seen); }; x.requestVideoFrameCallback(seen); }
  function draw() {
    if (gone) return;   // the 2D layer drew him from here on
    if (lost || gl.isContextLost()) { requestAnimationFrame(draw); return; }   // waiting for the context to come back
    // Emil 7 Nov ("it cuts to the start pose and back"): a clip on screen with no frame to give (a seek, a switch still
    // decoding: readyState 1 for 40-200 ms) keeps the last picture drawn, as the roulette's video texture does. Before, the
    // layer drew her still (the start pose) for those frames and then the clip again. Only with no clip on at all (a cut to
    // rest on purpose) or before any clip was drawn does the still show. Emil 27 Nov: the phone too (it flashed the start pose
    // for up to 0.1 s at each seek, 15 times in a round of 4G play, croupier-consult/natsim).
    const on = videos.find(x => x.classList.contains('on'));
    if (on && (on.readyState < 2 || on.seeking) && lastSource && lastSource !== 'still') { requestAnimationFrame(draw); return; }
    const v = on && on.readyState >= 2 ? on : null;
    const src = v ?? (img.complete && img.naturalWidth ? img : null);
    // Only redraw when something new is on screen: a new video frame or a switch
    // between clip and still. Uploading 1080x1920 every animation frame is wasteful.
    // While he speaks over his clips, the patch for this frame is part of what is on screen: a new patch redraws too,
    // also on a still or a held last frame (the mouth moves while the body waits).
    const name = v ? /\/([a-z0-9]+(?:-[iuv]+)?)\.mp4/.exec(v.dataset.source || v.currentSrc || '')?.[1] : null;
    // Emil 28 Oct: the frame he is drawn from IS the frame his mouth is chosen for. v.currentTime runs a frame or two ahead
    // of the frame the texture gets at a table's tempo (2x), so the mouth of a later frame sat on this one; a VideoFrame of
    // the element holds the very frame uploaded, with its own timestamp (WebCodecs, as lip-layer.js needs anyway).
    let vf = null;
    if (v && useFrames) { try { vf = new VideoFrame(v); } catch { vf = null; } }
    // Emil 22 Nov (a prospect's iPhone and his own: the dealer stood as a still, the cards came on the clock and her
    // mouth patch sat beside her mouth; with ?dealer2d=1 she moved as she should): on Safari on an iPhone a VideoFrame of
    // a playing element keeps the same timestamp, so nothing here ever looked new: no frame was uploaded again and her
    // mouth was chosen for frame 0. A VideoFrame whose timestamp stands still while its clip's own time runs is not
    // trusted: from then on the element itself is uploaded and its currentTime names the frame.
    if (vf) {
      const ct = v.currentTime;
      if (!vfSeen || vfSeen.src !== v.currentSrc || vf.timestamp !== vfSeen.ts) vfSeen = { src: v.currentSrc, ts: vf.timestamp, ct };
      else if (!v.paused && !v.seeking && ct - vfSeen.ct > 0.25) { useFrames = false; vf.close(); vf = null; }
    }
    // Kevin 23 Nov ("är motion tracking på eller av?", the desktop table in Klippstudio): exact frames had been given up on
    // there (above), and with the clip's own time naming the frame her mouth was chosen one frame AHEAD of the picture on
    // 37 % of the frames (9 385 of 25 660 in the session log). Without a VideoFrame the frame on screen is the one the
    // video itself says it presented last, when it says so for this clip and within four frames of the clip's time;
    // only otherwise the clip's time names it, as before.
    const shown = !vf && v && v._qa?.src === v.currentSrc && Math.abs(v._qa.t - v.currentTime) < .17 ? v._qa.t : null;
    const mt = vf ? vf.timestamp / 1e6 : shown ?? (v ? v.currentTime : 0);
    const raw = vf ? Math.round(mt * 24) : v ? Math.floor(mt * 24 + 1e-5) : 0;
    const atEnd = v && (v.ended || (Number.isFinite(v.duration) && v.currentTime >= v.duration - .05));
    // He rests on his still, or on the last frame of a clip that ends at rest: every clip but a deal take that ends in REDO.
    const rest = !v || (atEnd && !/^pos[a-z0-9]+(-i)?$/.test(name ?? ''));
    const lip = lips?.active() ? lips.at(name, raw, rest) : null;
    // session log: while a clip plays, the frame the mouth is chosen for against the frame the video presented (0 = the same)
    if (lipDebug && v && !rest && v._qa?.src === v.currentSrc) { const d = raw - Math.floor(v._qa.t * 24 + 1e-5); (lipDebug.lead ??= {})[d] = (lipDebug.lead[d] ?? 0) + 1; }
    // the session log's own count (session-log.js): frames of a clip on screen while she speaks that got no mouth, by the lip
    // layer's own say either a pause in the line (meant) or a mouth that is missing (with the first few, and why)
    if (lipDebug && v && !lip && lips?.active()) { if (lips.silentNow?.() || lips.pastEnd?.()) lipDebug.paus = (lipDebug.paus ?? 0) + 1; else { lipDebug.saknas = (lipDebug.saknas ?? 0) + 1; if ((lipDebug.saknade ??= []).length < 6) lipDebug.saknade.push(`${name}:${raw} [${lips.why?.(name, raw)}]`); } }
    // Kevin 27 Nov ("error logging so ... we catch the mouth missed"): always on, for every visitor. Each drawn frame of a
    // clip while she speaks goes to the counter (public/lip-miss.js), with or without its mouth; a pause in the line or its
    // end is not a miss. A stretch of speech with a missed, far-borrowed or off-box mouth is reported to the server's log.
    if (v && globalThis.__lipMiss && lips?.active()) globalThis.__lipMiss(!lip && !(lips.silentNow?.() || lips.pastEnd?.()), lip, name, raw, lips, rest);
    // ?lipdebug=1: how many drawn frames while he speaks got their mouth, and which take/frame missed (QA only)
    // Emil 26 Nov ("the mouth and the voice are not in sync"): each drawn mouth's place in her voice, against the clock (QA)
    if (lipDebug && lip && lip.rostMs != null && (lipDebug.sync ??= []).length < 40000) lipDebug.sync.push([Math.round(performance.timeOrigin + performance.now()), lip.rostMs, lip.dk, lip.talk.slice(0, 8)]);
    if (lipDebug && lips?.active()) { lipDebug.frames++; if (lip) { lipDebug.hits++; const o = lip.ruta == null || rest ? 'vila' : `${raw - lip.ruta}${lip.lant ? ' lånad' : ''}`; (lipDebug.offs ??= {})[o] = (lipDebug.offs[o] ?? 0) + 1; if (!rest && Math.abs(raw - (lip.ruta ?? raw)) >= 3 && (lipDebug.far ??= []).length < 40) lipDebug.far.push(`${name}:${raw}<-${lip.ruta} dk${lip.dk}`); } if (v) { const a = Math.floor(v.currentTime * 24 + 1e-5) - raw; if (vf && raw === 0) (lipDebug.first ??= []).length < 20 && lipDebug.first.push(vf.timestamp); (lipDebug.ahead ??= {})[a] = (lipDebug.ahead[a] ?? 0) + 1; } else if (lips.silentNow?.()) lipDebug.silent = (lipDebug.silent ?? 0) + 1; else if (lipDebug.misses.length < 80) lipDebug.misses.push(`${name ?? 'undefined(' + (v?.dataset.source || v?.currentSrc || '').split('/').pop().split('?')[0] + ')'}:${raw}:${rest ? 'vila' : ''} [${lips.why?.(name, raw)}]`); }   // a clip the layer cannot name (a recorded line, an underscore) shows its file
    const soft = document.documentElement.classList.contains('desk') ? .5 : 0;   // the desktop table only (desk-mode.js)
    if (soft !== lipSoft) { lipSoft = soft; gl.uniform1f(uLipSoft, soft); lastStamp = ''; }
    const stamp = (v ? `${v.currentSrc}@${vf ? vf.timestamp : v.currentTime}` : src ? 'still' : '') + (lip ? `|${lip.key}` : '');
    if (src && stamp !== lastStamp) {
      lastStamp = stamp;
      if (lip && lip.key !== lipKey) {
        gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lip.bitmap); gl.activeTexture(gl.TEXTURE0);
        lipKey = lip.key;
      }
      const show = lipShow(), tracked = lip ? lip.rect : show ? lips?.boxAt?.(name, raw, rest) : null;   // shown: his mouth's tracked place also while he is silent
      const box = lipFixed && tracked && !rest ? (lips?.boxAt?.(name, 0, false) ?? tracked) : tracked;
      if (box) gl.uniform4f(uLipRect, ...box);
      gl.uniform1f(uLipOn, lip && !lipOff() ? 1 : 0);   // switched off: the filmed mouth stays, the box (if shown) is green
      gl.uniform1f(uLipShow, show && box ? 1 : 0);
      if (stamp.split('|')[0] !== lastSource) {
        lastSource = stamp.split('|')[0];
        // a browser whose WebGL does not take a VideoFrame uploads the element, and stops making frames
        if (lipDebug && v) lipDebug.bilder = (lipDebug.bilder ?? 0) + 1;   // session log: video frames uploaded
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vf ?? src); } catch { useFrames = false; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); }
      }
      // Which take and frame is on screen decides whether his landed card is keyed out.
      // -v / -iv: the take that ends at rest (a hit, the dealer drawing more): its own track ('4v', 'dealerv') and
      // landing, at the same seat. These were missed before, so his white prop covered the hit card's face (Kevin, 10 Oct).
      const m = v ? /\/([a-z0-9]+)(?:-([iuv]+))?\.mp4/.exec(v.dataset.source || v.currentSrc || '') : null;   // playback is a blob URL; the preloader keeps the real one
      const take = m?.[1], seat = take === 'posdealer' ? 'dealer' : take?.replace('pos', ''), track = seat && (m?.[2]?.includes('v') ? `${seat}v` : seat);
      const lead = m?.[2]?.includes('i') && !REST_TAKES.includes(track) ? inFrames : 0;   // a ready dealer's -i variant starts with his in-transition (not a take from rest)
      // Kevin 24 Nov ("cards are not fixed"): a take whose filmed card is already OUT of the clip (track.out: taken out frame by
      // frame by SAM 2's masks, bake_card_out.py) needs no cut here, neither by its outline nor at rest: the cut kept whatever
      // was skin-coloured inside the outline (the film card's warm white face, its orange logo) and took the shadows between
      // his fingers
      const at = seat && !cardOut?.(track) && cardAt(seat);
      const frame = v ? raw - lead : 0;
      const on = at && frame >= (land[track] ?? Infinity);
      // Follow his card frame by frame (the same track the game projects on), and once it rests keep cutting it out on its
      // resting outline: the game's card may lie a step beside it (its own place in the hand), so his prop's grey edge
      // and shadow must go too, not only its white (Kevin 11 Oct: "the second card was transparent for a second").
      const face = at ? faceAt?.(track, mt - lead / 24) : null;
      (face?.q ?? [[0, 0], [0, 0], [0, 0], [0, 0]]).forEach(([x, y], i) => gl.uniform2f(uQuad[i], (at?.[0] ?? 0) + x, (at?.[1] ?? 0) + y));
      gl.uniform1f(uQuadOn, face ? 1 : 0);
      gl.uniform4f(uCard, at?.[0] ?? 0, at?.[1] ?? 0, keyHalf[0], keyHalf[1]);   // half-size of his resting prop, plus a margin
      gl.uniform1f(uCardOn, on ? 1 : 0);
      // session log: what was drawn. A deal take's frames by its card (followed by its track / cut out at rest / neither), and
      // how far the box the mouth was drawn in is from the box the worker cut the patch from (0 px = the same tracking)
      if (lipDebug) { const q = (lipDebug.ritat ??= { n: 0, kort: {}, rect: 0, rectN: 0 }); q.n++; lipDebug.vf = Boolean(vf);
        if (v && at && take) { const c = (q.kort[m[0].slice(1, -4)] ??= [0, 0, 0]); c[face ? 0 : on ? 1 : 2]++; }
        if (lip?.tag && !rest) { q.rectN++; q.rect = Math.max(q.rect, ...lip.rect.map((x, i) => Math.abs(x - lip.tag[i]))); } }
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    vf?.close();
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  regrade();
  return canvas;
}

// The dealer without WebGL (Emil 10 Nov): a browser whose GPU is off or crashed too often (Chrome then turns WebGL off for
// the session) still shows him. The same key as the shader's solid() on the CPU, at half size (the canvas is stretched to
// the stage like the WebGL one), and his landed prop card keyed out on its seat so the game's card shows. No mouth patch,
// no card in motion, no room grade: the ready dealers' plates (KLARA, finished) need neither grade nor despill.
// ?dealer2d=1 forces it (QA).
export function createDealerLayer2D({ stage, still, land, cardAt, inFrames = 0, keyHalf = [38, 48], replace = null, packed = false, cardOut = null }) {
  const W = 540, H = 960, K = W / 1080;
  const canvas = document.createElement('canvas');
  canvas.className = 'dealer-layer dealer-layer-2d'; canvas.width = W; canvas.height = H;
  canvas.setAttribute('aria-hidden', 'true');
  if (replace?.isConnected) replace.replaceWith(canvas); else stage.querySelector('#gameCards').after(canvas);
  stage.classList.add('keyed-dealer');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  const room = stage.querySelector('.still');
  const img = new Image();
  const reveal = () => { if (room?.complete && room.naturalWidth && img.complete && img.naturalWidth) requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('pending'))); };
  room?.addEventListener('load', reveal);
  img.onload = () => { last = ''; reveal(); };
  img.src = still;
  const videos = [...stage.querySelectorAll('video')];
  let last = '';
  // the shader's solid(): 1 - smoothstep(.015, .24, g - max(r, b)), clipped; as a table over that difference (-255..255)
  const ALPHA = new Uint8ClampedArray(511);
  for (let d = -255; d <= 255; d++) {
    const x = d / 255, t = Math.min(1, Math.max(0, (x - .015) / .225)), s = t * t * (3 - 2 * t);
    ALPHA[d + 255] = Math.round(Math.min(1, Math.max(0, (1 - s - .04) / .92)) * 255);
  }
  function draw() {
    // Emil 27 Nov: a clip on screen with no frame to give (a seek, a switch still decoding) keeps the last picture, as the
    // WebGL layer does; the still only with no clip on at all, or before any clip was drawn
    const on = videos.find(x => x.classList.contains('on'));
    if (on && (on.readyState < 2 || on.seeking) && last && last !== 'still') { requestAnimationFrame(draw); return; }
    const v = on && on.readyState >= 2 ? on : null;
    const src = v ?? (img.complete && img.naturalWidth ? img : null);
    const stamp = v ? `${v.currentSrc}@${v.currentTime}` : src ? 'still' : '';
    if (src && stamp !== last) {
      last = stamp;
      g.clearRect(0, 0, W, H);
      let frame, p;
      if (packed) {
        // a packed clip (CorridorKey): the matte from the lower half, the colour (premultiplied) from the upper
        const sw = src.videoWidth || src.naturalWidth, half = (src.videoHeight || src.naturalHeight) / 2;
        g.drawImage(src, 0, half, sw, half, 0, 0, W, H);
        const m = g.getImageData(0, 0, W, H).data;
        g.clearRect(0, 0, W, H); g.drawImage(src, 0, 0, sw, half, 0, 0, W, H);
        frame = g.getImageData(0, 0, W, H); p = frame.data;
        for (let i = 0; i < p.length; i += 4) {
          const a = Math.max(0, Math.min(255, Math.round((m[i] - 2) * 255 / 251)));
          p[i + 3] = a;
          if (a) { const k = 255 / a; p[i] = Math.min(255, p[i] * k); p[i + 1] = Math.min(255, p[i + 1] * k); p[i + 2] = Math.min(255, p[i + 2] * k); }
        }
      } else {
        g.drawImage(src, 0, 0, W, H);
        frame = g.getImageData(0, 0, W, H); p = frame.data;
        for (let i = 0; i < p.length; i += 4) {
          const r = p[i], gg = p[i + 1], b = p[i + 2];
          p[i + 3] = ALPHA[gg - (r > b ? r : b) + 255];
        }
      }
      // his white prop at rest on its seat: neutral, bright pixels inside the landing spot go (as the shader's paper test)
      const m = v ? /\/([a-z0-9]+)(?:-([iuv]+))?\.mp4/.exec(v.dataset.source || v.currentSrc || '') : null;
      const take = m?.[1], seat = take === 'posdealer' ? 'dealer' : take?.replace('pos', ''), track = seat && (m?.[2]?.includes('v') ? `${seat}v` : seat);
      const lead = m?.[2]?.includes('i') && !REST_TAKES.includes(track) ? inFrames : 0;
      const at = seat && !cardOut?.(track) && cardAt(seat);   // not where the filmed card is already out of the clip (track.out)
      if (at && Math.floor(v.currentTime * 24 + 1e-5) - lead >= (land[track] ?? Infinity)) {
        const x0 = Math.max(0, Math.floor((at[0] - keyHalf[0]) * K)), x1 = Math.min(W, Math.ceil((at[0] + keyHalf[0]) * K));
        const y0 = Math.max(0, Math.floor((at[1] - keyHalf[1]) * K)), y1 = Math.min(H, Math.ceil((at[1] + keyHalf[1]) * K));
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const i = (y * W + x) * 4, lo = Math.min(p[i], p[i + 1], p[i + 2]), hi = Math.max(p[i], p[i + 1], p[i + 2]);
          if (lo > 165 && hi - lo < 25) p[i + 3] = 0;
        }
      }
      g.putImageData(frame, 0, 0);
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
  return canvas;
}
