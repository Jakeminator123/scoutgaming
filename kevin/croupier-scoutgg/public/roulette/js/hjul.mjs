// 3D-hjulet: kör hjulfilens modul (roulette-hjul-v2.html, spel=1) i spelets egen sida, så att hjulet har en enda källa.
// Modulen läser sina parametrar ur window.__hjulQ och lämnar scenen i window.__hjul. Kameran räknas som i hjulfilen.
import { HJULPARAM } from "./konfig.mjs";
import { MOBIL } from "./vy.mjs";

const absolut = (rel) => new URL(rel, location.href).href;
let ENV = { S1: 0.5, hjul: 0.45 };

// bord: js/bord.mjs (hjulets fil och stil, rummets bilder och miljöljus)
export async function laddaHjul(bord) {
  const { wheel, room } = bord, RUM_S1 = room.s1, RUM_HJUL = room.hjul, TOPP = room.topp ?? null;
  ENV = room.env ?? ENV;
  const html = await (await fetch(wheel.fil)).text();
  const m = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!m) throw Error("hittar inte hjulfilens modul");
  window.__hjulQ = new URLSearchParams({ ...HJULPARAM, ...wheel.param, miljo: absolut(RUM_S1) }).toString();
  const url = URL.createObjectURL(new Blob([m[1]], { type: "text/javascript" }));
  await import(url);
  URL.revokeObjectURL(url);
  const H = window.__hjul;
  const { THREE } = H;
  const ladda = (u) => new Promise((ok, fel) => new THREE.TextureLoader().load(absolut(u), (t) => { t.colorSpace = THREE.SRGBColorSpace; ok(t); }, undefined, fel));
  [H.rumS1, H.rumHjul] = await Promise.all([ladda(RUM_S1), ladda(RUM_HJUL)]);
  H.scene.background = H.rumS1;
  if (wheel.foto && H.skal && new URLSearchParams(location.search).get("foto") !== "0") await fotoHjul(H, wheel.foto, ladda);
  // mobilen (Emil 27 nov): samma hjulvy, med studion i halv upplösning och den suddiga kopian i en fjärdedel (topp.mobil: telefonen visar en tredjedel av scenen, och grafikminnet är litet)
  if (TOPP && H.skal) await byggTopp(H, MOBIL && TOPP.mobil?.fil ? { ...TOPP, fil: TOPP.mobil.fil, sudd: TOPP.mobil.sudd ?? TOPP.sudd } : TOPP, ladda);
  if (!H.boll.parent) H.hjul.add(H.boll);
  H.renderer.domElement.remove();
  return H;
}

// kamera som i hjulfilen: elev/dist/az runt målpunkten, bildcentrum förskjutet till (cx, cy) i 1920×1080
export function stallKamera(H, k) {
  const { cam, polar, rad } = H;
  const mal = k.mal ?? H._noll ?? (H._noll = new H.THREE.Vector3());
  cam.fov = k.fov;
  const [x, z] = polar(k.dist * Math.cos(rad(k.elev)), k.az);
  cam.position.set(x + mal.x, k.dist * Math.sin(rad(k.elev)) + mal.y, z + mal.z);
  cam.lookAt(mal);
  cam.setViewOffset(1920, 1080, 960 - k.cx, 540 - k.cy, 1920, 1080);
  cam.updateProjectionMatrix();
}

// Hjulets ytor från ett foto (19 nov: det ritade träet, lacken och emaljen såg datorgjorda ut i närbild). Hjulets `foto`
// (katalog.json) är hjulet fotograferat rakt uppifrån i jämnt ljus, gjort ur just den här modellen (samma cirklar, fack och
// siffror; foto.halv = bildens halva sida i hjulets mått). Varje del får fotot som färg, utlagt rakt uppifrån i delens egen
// ram: rotorns delar i rotorns, så att fotot snurrar med den. Trä, lack och emalj får fotot; guldet (torn, fackväggar,
// ringar, avvisare) behåller sitt eget blanka material med rummets speglingar. Skålens utsida nedanför kanten rörs inte (den syns bara framifrån, mot Astrid). ?foto=0: som förut.
async function fotoHjul(H, F, ladda) {
  const { THREE, hjul, rotor, boll, skal } = H;
  // Emil 27 nov (mobil): fotot i 2048×2048 på telefonen (4096×4096 med mipmaps är ~90 MB grafikminne, nog för att en enklare
  // telefon ska tappa sidan; hjulet syns aldrig större än ~1500 bildpunkter där), och lägre anisotropi
  const foto = await ladda(MOBIL ? F.fil.replace(/\.jpg$/, "_2048.jpg") : F.fil).catch(() => ladda(F.fil));
  foto.anisotropy = MOBIL ? 4 : 16; foto.wrapS = foto.wrapT = THREE.ClampToEdgeWrapping;
  const R = F.halv ?? 1.13, utan = new Set([boll, skal[0], skal[1], ...skal.slice(3)]);
  const P = (o) => new THREE.MeshPhysicalMaterial({ map: foto, ...o });
  const slag = {
    tra: P({ roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
    emalj: P({ roughness: 0.38, clearcoat: 0.3, clearcoatRoughness: 0.3 }),
    // kanten: gräddvit lack. Fotots egen ljushet lyfts in (emissive), annars blir kanten mörkare än trumman under den
    kant: P({ roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.06, emissive: 0xffffff, emissiveMap: foto, emissiveIntensity: 0.33 }),
  };
  const vilket = (m, o) => (m === skal[2] ? "kant" : o.map && o.normalMap ? "tra" : o.map && o.metalnessMap ? "emalj" : null);   // (guldet behåller sitt eget blanka material)
  // skärpan (Emil 26 nov: "mer suddigt men snyggare"): träets egen normalkarta (ådringens relief) ligger kvar under fotot,
  // i delens ursprungliga uv (kanal 1), så att ljuset och speglingarna får samma krispiga struktur som förut
  const medRelief = new Map();
  const relief = (s, o) => {
    if (s !== "tra" || !o.normalMap) return slag[s];
    if (!medRelief.has(o)) {
      const n = o.normalMap.clone(); n.channel = 1; n.anisotropy = 16;
      const m = slag[s].clone(); m.normalMap = n; m.normalScale = o.normalScale.clone();
      medRelief.set(o, m);
    }
    return medRelief.get(o);
  };
  hjul.updateMatrixWorld(true);
  const invH = hjul.matrixWorld.clone().invert(), invR = rotor.matrixWorld.clone().invert(), M = new THREE.Matrix4(), v = new THREE.Vector3();
  const gjorda = new Set();
  hjul.traverse((m) => {
    if (!m.isMesh || utan.has(m)) return;
    const s = vilket(m, m.material);
    if (!s) return;
    let iRotor = false; for (let p = m.parent; p; p = p.parent) if (p === rotor) iRotor = true;
    if (gjorda.has(m.geometry)) m.geometry = m.geometry.clone();          // fackväggarna delar geometri men står i olika vinklar
    gjorda.add(m.geometry);
    M.multiplyMatrices(iRotor ? invR : invH, m.matrixWorld);
    const pos = m.geometry.attributes.position, uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); uv[i * 2] = 0.5 + v.x / (2 * R); uv[i * 2 + 1] = 0.5 - v.z / (2 * R); }
    if (m.geometry.attributes.uv && !m.geometry.attributes.uv1) m.geometry.setAttribute("uv1", m.geometry.attributes.uv);
    m.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    m.material = relief(s, m.material);
  });
  H.foto = { slag };
}

// Studion uppifrån (kundens ord 19 nov: "the roulette wheel itself looks far from realistic once ... the camera zooms in on
// it"; Emil: hjulet i helbild som från en kamera uppifrån som zoomar ned, med allt runt hjulet i studion synligt, inte en
// suddig bakgrund). Rummets `topp` (katalog.json) är ett foto av studion från en takkamera, gjort runt just det här hjulet
// sett från topp.kam. Fotot ligger på bordsskivans plan (y = 0), utlagt genom samma kamera, så att det står rätt för
// varje zoom och panorering från den platsen (en fast kamera som zoomar = fotot skalas, precis som i en riktig kamera) och
// ungefär rätt när kameran sedan åker ned till närbilden (där tonas en suddad kopia in: kort skärpedjup). Hjulet står
// nedsänkt i bordet: skålens utsida under skivan ritas inte i den vyn.
async function byggTopp(H, T, ladda) {
  const { THREE, cam } = H;
  const [skarp, sudd] = await Promise.all([ladda(T.fil), ladda(T.sudd ?? T.fil)]);
  skarp.anisotropy = 8; skarp.generateMipmaps = true; skarp.minFilter = THREE.LinearMipmapLinearFilter;
  stallKamera(H, T.kam); cam.updateMatrixWorld(true);
  // fotots hörn i kamerans bild (px i 1920×1080) → punkter på bordsplanet; ett nät, så att perspektivet blir rätt
  // (nätet går 35 % utanför fotot åt alla håll, där fotots kant dras ut: syns bara suddigt, när kameran åker ned)
  const [x0, y0, x1, y1] = T.bild, N = 64, UT = 0.35, pos = [], uv = [], idx = [], o = new THREE.Vector3(), d = new THREE.Vector3();
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const fu = -UT + (1 + 2 * UT) * i / N, fv = -UT + (1 + 2 * UT) * j / N;
    const px = x0 + (x1 - x0) * fu, py = y0 + (y1 - y0) * fv;
    o.setFromMatrixPosition(cam.matrixWorld); d.set(px / 960 - 1, 1 - py / 540, 0.5).unproject(cam).sub(o).normalize();
    const t = d.y < -1e-4 ? -o.y / d.y : 60;                          // (en stråle som inte når planet läggs långt bort)
    pos.push(o.x + d.x * t, 0, o.z + d.z * t); uv.push(fu, 1 - fv);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  // ett ogenomskinligt material som ritas först (hjulet ritas över det): skarp och suddad kopia blandas med uSudd
  // Astrid i hjulvyn (Emil 26 nov): plattan är rummet utan henne; hon är gröna idle-klipp (H3, vila → vila) som nycklas
  // här i plattans egen shader, inom rutan T.dealer.ruta (referenspixlar x, y, b, h). Samma linjära nyckel som dealer.mjs
  // (metodik linjar-nyckel.py), på klippets sRGB-värden; resultatet förs till linjärt ljus och läggs över plattan.
  const D = T.dealer ?? null;
  const vila = D ? await ladda(D.vila) : null;
  if (vila) { vila.colorSpace = THREE.NoColorSpace; vila.generateMipmaps = false; vila.minFilter = THREE.LinearFilter; }
  const [bx0, by0, bx1, by1] = T.bild;
  const mat = new THREE.ShaderMaterial({
    uniforms: { tA: { value: skarp }, tB: { value: sudd }, uSudd: { value: 0 }, tD: { value: vila }, uD: { value: vila ? 1 : 0 },
      uBild: { value: new THREE.Vector4(bx0, by0, bx1, by1) }, uRuta: { value: new THREE.Vector4(...(D?.ruta ?? [0, 0, 1, 1])) },
      uDPx: { value: new THREE.Vector2(1 / (D?.ruta?.[2] ?? 1), 1 / (D?.ruta?.[3] ?? 1)) } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D tA, tB, tD; uniform float uSudd, uD; uniform vec4 uBild, uRuta; uniform vec2 uDPx; varying vec2 vUv;
const vec3 S = vec3(34.0, 202.0, 68.0) / 255.0; const float T0 = 0.03, T1 = 0.05;
float dOf(vec3 c) { return c.g - max(c.r, c.b); }
vec4 dealer(vec2 u) {
  vec3 I = texture2D(tD, u).rgb; float d = dOf(I), dmin = d; bool nara = d > 0.3;
  for (int r = 2; r <= 4; r += 2) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    float dn = dOf(texture2D(tD, u + vec2(float(i), float(j)) * float(r) * uDPx).rgb); dmin = min(dmin, dn); nara = nara || dn > 0.3;
  }
  float Dd = S.g - max(S.r, S.b), dF = min(dmin, 0.0);
  float a = nara ? clamp((Dd - T1 - d) / max(Dd - T1 - (dF + T0), 1e-3), 0.0, 1.0) : 1.0;
  a = a < 0.02 ? 0.0 : (a > 0.98 ? 1.0 : a);
  vec3 P = clamp(I - (1.0 - a) * S, 0.0, 1.0); P.g = min(P.g, max(P.r, P.b)); P = min(P, vec3(a));
  vec3 F = a > 0.0 ? P / a : vec3(0.0);
  return vec4(pow(F, vec3(2.2)) * a, a);
}
void main(){
  vec2 u = clamp(vUv, 0.0, 1.0); vec3 c = mix(texture2D(tA, u).rgb, texture2D(tB, u).rgb, uSudd);
  if (uD > 0.5) {
    vec2 px = vec2(uBild.x + vUv.x * (uBild.z - uBild.x), uBild.y + (1.0 - vUv.y) * (uBild.w - uBild.y)), r = (px - uRuta.xy) / uRuta.zw;
    if (r.x > 0.0 && r.x < 1.0 && r.y > 0.0 && r.y < 1.0) { vec4 d = dealer(vec2(r.x, 1.0 - r.y)); c = d.rgb + (1.0 - d.a) * c; }
  }
  gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
}`,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const grupp = new THREE.Mesh(geo, mat);
  grupp.renderOrder = -20; grupp.frustumCulled = false; grupp.visible = false; H.scene.add(grupp);
  // skålens utsida under bordsskivan: klipps bort i vyn uppifrån (konstanten 100 = inget klipps, S1)
  const plan = new THREE.Plane(new THREE.Vector3(0, 1, 0), 100);
  H.renderer.localClippingEnabled = true;
  const klippt = new Map();
  for (const m of H.skal) { if (!klippt.has(m.material)) { const k = m.material.clone(); k.clippingPlanes = [plan]; klippt.set(m.material, k); } m.material = klippt.get(m.material); }
  // ?toppklipp=namn1,namn2: bara de klippen (prov och inspelning av ett urval)
  const val = new URLSearchParams(location.search).get("toppklipp")?.split(",").filter(Boolean);
  const klipp = (D?.klipp ?? []).filter((k) => !val || val.some((v) => k.includes(v)));
  const insp = new URLSearchParams(location.search).get("inspelning") === "1";
  const dealer = klipp.length ? toppDealer(THREE, klipp, mat.uniforms.tD, vila, insp) : null;
  H.topp = { grupp, plan, dealer, kant: T.kant ?? 0.03, bak: new THREE.Color(T.bak ?? "#1a120c"), sudd: mat.uniforms.uSudd, kam: T.kam, zoom: T.zoom ?? null, hel: T.hel ?? null, nara: T.nara ?? null, mobil: T.mobil ?? null, ref: cam.clone() };
}

// Idle-klippen i hjulvyn: två videor turas om (alla börjar och slutar i vilan, så bytet syns inte), slumpad ordning utan
// samma klipp två gånger i rad. Spelas bara när hjulvyn syns; vilobilden visas tills första klippet kan spelas.
// Inspelningsläget (insp): inget spelas, sok(nu) spolar till rätt ruta på spelets egen klocka (som vila.mjs/sokRuta).
function toppDealer(THREE, klipp, uni, vila, insp = false) {
  const vid = [0, 1].map(() => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.preload = "auto"; v.crossOrigin = "anonymous";
    return v;
  });
  const tex = vid.map((v) => { const t = new THREE.VideoTexture(v); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; });
  const redo = [false, false];
  let nu = 0, aktiv = false, senast = -1;
  const valj = () => { let i = Math.floor(Math.random() * klipp.length); if (klipp.length > 1 && i === senast) i = (i + 1) % klipp.length; senast = i; return klipp[i]; };
  const ladda = (k) => { redo[k] = false; vid[k].src = absolut(valj()); vid[k].load(); };
  const spela = () => {
    if (!aktiv || insp) return;
    if (!redo[nu]) { uni.value = vila; return; }
    vid[nu].play().then(() => { uni.value = tex[nu]; }).catch(() => { uni.value = vila; });
  };
  vid.forEach((v, k) => {
    v.addEventListener("canplay", () => { redo[k] = true; if (k === nu && aktiv && v.paused) spela(); });
    v.addEventListener("ended", () => { if (k !== nu) return; nu = 1 - nu; spela(); ladda(k); });
    v.addEventListener("error", () => { if (k === nu) uni.value = vila; setTimeout(() => ladda(k), 2000); });
  });
  ladda(0); ladda(1);
  let start = null, sistaRuta = -1;
  return {
    satt(pa) {
      if (pa === aktiv) return;
      aktiv = pa;
      if (insp) return;
      if (pa) spela(); else vid[nu].pause();
    },
    // inspelningen: klippen i följd från första anropet, 24 rutor/s; väntar på spolningen innan skärmdumpen
    sok(t) {
      if (!insp || !redo[nu]) return Promise.resolve();
      if (start === null) start = t;
      const n = Math.round(vid[nu].duration * 24);
      if ((t - start) * 24 / 1000 >= n) { const k = nu; nu = 1 - nu; start += (n * 1000) / 24; sistaRuta = -1; ladda(k); if (!redo[nu]) { uni.value = vila; return Promise.resolve(); } }
      const f = Math.min(n - 1, Math.floor(((t - start) * 24) / 1000));
      uni.value = tex[nu];
      if (f === sistaRuta) return Promise.resolve();
      sistaRuta = f;
      const v = vid[nu];
      return new Promise((ok) => {
        v.addEventListener("seeked", () => { tex[nu].needsUpdate = true; v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => ok()) : ok(); }, { once: true });
        setTimeout(ok, 400);
        v.currentTime = (f + 0.5) / 24;
      });
    },
  };
}

// bildens miljö: rummet bakom och ljusets styrka; sudd 0–1: hur mycket av studions suddade kopia som syns (närbilden)
export function stallRum(H, vy, sudd = 0) {
  if (H.topp) {
    const uppe = vy !== "S1";
    H.topp.dealer?.satt(uppe);
    H.topp.grupp.visible = uppe; H.topp.plan.constant = uppe ? H.topp.kant : 100; H.topp.sudd.value = sudd;
    H.scene.background = uppe ? H.topp.bak : H.rumS1;
    H.scene.environmentIntensity = uppe ? ENV.hjul : ENV.S1;
    return;
  }
  H.scene.background = vy === "S1" ? H.rumS1 : H.rumHjul;
  H.scene.environmentIntensity = vy === "S1" ? ENV.S1 : ENV.hjul;
}

export const blanda = (a, b, u) => {
  const ut = {};
  for (const k of ["elev", "dist", "fov", "cx", "cy", "az"]) ut[k] = a[k] + (b[k] - a[k]) * u;
  return ut;
};
