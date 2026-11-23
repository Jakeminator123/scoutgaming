// Casino chips as real 3D (Kevin 20 Nov: "chip 3d-renderings-logiken går visst att använda"), built the way the roulette's
// dolly is (roulette/js/pjas.mjs): a three.js model rendered ONCE per denomination to a PNG with alpha, then shown as an image.
// The chip: a clay disc with six edge inserts in the rim colour, a raised inlay ring on top, eight inlay spots, and the value
// printed on a centre label. Colours are the game's own (scout-ui.css chip-picker), so a 25 chip looks the same as before;
// a table's own amount (the studio's chip editor) takes the colour of the nearest denomination below it.
import * as THREE from "/roulette/vendor/three/build/three.module.js";

// [face, shade, rim/spots, ink]: scout-ui.css .chip-picker button[data-chip=…]
const COLOURS = {
  1: ["#e8e2d4", "#a9a294", "#5a554c", "#1c1a16"], 5: ["#1b7866", "#0e4138", "#eee8da", "#fff"],
  10: ["#b88441", "#5d3c1c", "#eee8da", "#fff"], 25: ["#c55b42", "#713227", "#eee8da", "#fff"],
  50: ["#a85c9e", "#572c56", "#eee8da", "#fff"], 100: ["#424a51", "#181c20", "#eee8da", "#fff"],
  500: ["#7852b3", "#402957", "#eee8da", "#fff"], 1000: ["#d6b46a", "#7d6230", "#fff5da", "#201c13"],
  5000: ["#2f6496", "#163252", "#eee8da", "#fff"], 10000: ["#9a3443", "#4d1621", "#eee8da", "#fff"],
  25000: ["#26282c", "#0b0c0e", "#dbc18a", "#dbc18a"],
};
// the roulette's own denominations (roulette/js/konfig.mjs FARGER, studio/roulette/studio.js CHIP)
const ROULETTE = {
  1: ["#e9e2d0", "#a9a294", "#5a554c", "#1c1a16"], 5: ["#b3202a", "#5e1016", "#eee8da", "#fff"],
  25: ["#1d7a46", "#0d3d22", "#eee8da", "#fff"], 100: ["#1b1b1d", "#0b0b0c", "#eee8da", "#fff"],
  500: ["#6a3fa0", "#402957", "#eee8da", "#fff"], 1000: ["#c9a24a", "#7d6230", "#fff5da", "#201c13"],
  5000: ["#2f6496", "#163252", "#eee8da", "#fff"],
};
const PALETTES = { default: COLOURS, roulette: ROULETTE };
// palette: "default" (blackjack, scout-ui.css) or "roulette"
export function colourOf(value, palette = "default") {
  const P = PALETTES[palette] ?? COLOURS, steps = Object.keys(P).map(Number).sort((a, b) => a - b);
  let k = steps[0];
  for (const s of steps) if (value >= s) k = s;
  const [face, shade, rim, ink] = P[k];
  return { face, shade, rim, ink };
}
export const label = (v) => (v >= 1000 && v % 1000 === 0 ? v / 1000 + "K" : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(v));

let renderer = null, scene = null, camera = null;
function setup() {
  if (renderer) return;
  const canvas = document.createElement("canvas");
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff6e8, 0x1a1410, 1.25));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-1.6, 3.2, 2.2); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffe2b8, 0.9); rim.position.set(2.5, 1.2, -2); scene.add(rim);
  camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
}

// the label on the face: inlay ring, eight spots, value in the middle
function faceTexture(value, c, size = 512) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  const g = cv.getContext("2d"), m = size / 2;
  const grad = g.createRadialGradient(m * 0.85, m * 0.7, size * 0.05, m, m, m);
  grad.addColorStop(0, c.face); grad.addColorStop(1, c.shade);
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  // eight edge spots on the face, in the rim colour
  g.fillStyle = c.rim;
  for (let i = 0; i < 8; i++) {
    g.save(); g.translate(m, m); g.rotate((i / 8) * Math.PI * 2);
    g.fillRect(-size * 0.045, -m * 0.985, size * 0.09, size * 0.13);
    g.restore();
  }
  // inlay ring
  g.lineWidth = size * 0.022; g.strokeStyle = c.rim; g.globalAlpha = 0.9;
  g.beginPath(); g.arc(m, m, m * 0.66, 0, Math.PI * 2); g.stroke();
  g.lineWidth = size * 0.008; g.setLineDash([size * 0.03, size * 0.024]);
  g.beginPath(); g.arc(m, m, m * 0.58, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  // centre label
  const lg = g.createRadialGradient(m, m * 0.9, 0, m, m, m * 0.5);
  lg.addColorStop(0, c.face); lg.addColorStop(1, c.shade);
  g.fillStyle = lg; g.beginPath(); g.arc(m, m, m * 0.5, 0, Math.PI * 2); g.fill();
  const t = label(value);
  g.fillStyle = c.ink; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `800 ${Math.round(size * (t.length > 3 ? 0.17 : t.length > 2 ? 0.21 : 0.26))}px Inter, "Helvetica Neue", Arial, sans-serif`;
  g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = size * 0.012; g.shadowOffsetY = size * 0.006;
  g.fillText(t, m, m + size * 0.012);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// the rim: clay in the face colour with six inserts in the rim colour
function edgeTexture(c) {
  const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 64;
  const g = cv.getContext("2d");
  g.fillStyle = c.shade; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = c.face; g.fillRect(0, 8, 1024, 48);
  g.fillStyle = c.rim;
  for (let i = 0; i < 6; i++) g.fillRect(i * (1024 / 6) + 30, 8, 1024 / 6 - 60, 48);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

const shadeOf = (hex, k = 0.55) => { const n = parseInt(hex.slice(1), 16); const f = (x) => Math.round(x * k).toString(16).padStart(2, "0");
  return "#" + f(n >> 16) + f((n >> 8) & 255) + f(n & 255); };
function chipMesh(value, colours) {
  const c = colours ? { face: colours.face, shade: colours.shade ?? shadeOf(colours.face), rim: colours.rim, ink: colours.ink } : colourOf(value);
  const face = new THREE.MeshStandardMaterial({ map: faceTexture(value, c), roughness: 0.62, metalness: 0.02 });
  const edge = new THREE.MeshStandardMaterial({ map: edgeTexture(c), roughness: 0.7, metalness: 0.0 });
  // radius 1, thickness 0.2; slight bevel by a second, smaller cylinder would cost little but the clay chip reads fine flat
  const geo = new THREE.CylinderGeometry(1, 1, 0.2, 96, 1, false);
  return new THREE.Mesh(geo, [edge, face, face]);   // side, top, bottom
}

// the cap's texture lies turned on CylinderGeometry: this turn puts the value upright towards the camera
export const FACE_TURN = Number(globalThis.__CHIP_FACE_TURN ?? Math.PI / 2);
const cache = new Map();
// A chip as a PNG data URL. view: 'top' (the rack, seen nearly straight down) or 'table' (lying on the felt, at the
// player's angle). size in px.
export function chipImage(value, { view = "top", size = 160, colours = null } = {}) {
  const key = `${value}|${view}|${size}|${colours ? [colours.face, colours.rim, colours.ink].join() : ""}`;
  if (cache.has(key)) return cache.get(key);
  let url = "";
  try {
    setup();
    renderer.setSize(size, size, false);
    const mesh = chipMesh(value, colours);
    scene.add(mesh);
    const elev = view === "top" ? 74 : 32;          // degrees above the table
    const r = view === "top" ? 6.0 : 6.4, a = (elev * Math.PI) / 180;
    camera.position.set(0, Math.sin(a) * r, Math.cos(a) * r);
    camera.lookAt(0, view === "top" ? 0 : -0.05, 0);
    mesh.rotation.y = FACE_TURN;
    renderer.render(scene, camera);
    url = renderer.domElement.toDataURL("image/png");
    scene.remove(mesh);
    mesh.geometry.dispose();
    for (const m of mesh.material) { m.map?.dispose(); m.dispose(); }
  } catch (e) {
    url = "";   // no WebGL: callers keep the CSS chip
  }
  cache.set(key, url);
  return url;
}

// Paints every chip button in the page with its 3D image and keeps doing so when a rack is rebuilt (shared-table.js
// replaces the rack when a table's chips change). [data-chip] = the game's rack, [data-chip3d] = the studio's editor.
const painted = new WeakMap();
// a container's data-chip3d-palette picks the colours ("roulette" in the roulette studio)
function paint(el) {
  const v = Number(el.dataset.chip3d), palette = el.closest("[data-chip3d-palette]")?.dataset.chip3dPalette ?? "default";
  if (!Number.isFinite(v) || v <= 0 || painted.get(el) === v + palette) return;
  const c = colourOf(v, palette);
  const url = chipImage(v, { view: "top", size: 160, colours: c });
  if (!url) return;
  painted.set(el, v + palette);
  el.classList.add("chip3d");
  el.style.setProperty("--chip3d", `url("${url}")`);
  el.style.setProperty("--chip-color", c.face); el.style.setProperty("--chip-shade", c.shade);
  el.style.setProperty("--chip-rim", c.rim); el.style.setProperty("--chip-ink", c.ink);
}
export function paintAll(root = document) {
  root.querySelectorAll("[data-chip3d]").forEach(paint);
}
let queued = false;
new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; paintAll(); }); })
  .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-chip3d"] });
paintAll();

window.Chip3D = { chipImage, colourOf, label, paintAll };
window.dispatchEvent(new Event("chip3d-ready"));
