// Miljö v5 i webbläsaren: rummet (panorama eller foto), markytan med skuggfångare, bordet i 3D och effektlagren, renderade
// med kameran ur lib/geometri.mjs. render.mjs styr sidan via window.v5 och gör all mätning själv i Node.
// Lager: 0 = rummet, markytan och skuggfångaren; 1 = bordet. Ljusets skuggkamera ser båda, så bordets slagskugga bakas in
// i bakgrunden fast bordet själv inte syns där.
import * as THREE from 'three';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { TABLE, FRAME, BAND } from '../lib/geometri.mjs';
import { createEffects } from './effekter.mjs';

const ROOM = 0, TABLE_LAYER = 1;
let panoramaSize = null;
let renderer, scene, cam, sun, hemi, shadowFloor, table, effects, params, maskMaterials;
const loader = new THREE.TextureLoader();

async function texture(url, { color = false, repeat = null } = {}) {
  const map = await loader.loadAsync(url);
  if (color) map.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(repeat, repeat); }
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return map;
}
function shapeOf(scale) {
  const shape = new THREE.Shape();
  for (const [op, ...v] of TABLE.outline) {
    const s = v.map(n => n * scale);
    if (op === 'M') shape.moveTo(s[0], s[1]); else if (op === 'L') shape.lineTo(s[0], s[1]); else shape.bezierCurveTo(...s);
  }
  return shape;
}
// Konturen extruderad nedåt från y; avfasningen lägger bevel ovanpå och bevel utåt (se TABLE i geometri.mjs).
function slab(shape, { depth, bevel, y }, material) {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, steps: 1, curveSegments: 64 });
  geometry.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material); mesh.position.y = y; return mesh;
}
function ring(outer, inner) { const shape = shapeOf(outer); shape.holes.push(new THREE.Path(shapeOf(inner).getPoints(256))); return shape; }

// Bordstrycket: platsernas ringar och dealerns kortplats som polygoner i världens (x, z), ritade jämnt–udda på en duk som
// ligger strax över filten. Ringarna är ritade i bild (render.mjs) och bakåtprojicerade, så de ser jämntjocka ut från kameran.
function printTexture(print) {
  const [w, h] = [4096, 2048], [cx, cz] = TABLE.print.center, [pw, ph] = TABLE.print.size;
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(w / pw, 0, 0, h / ph, w / 2 - cx * w / pw, h / 2 - cz * h / ph);
  ctx.fillStyle = print.color;
  for (const shape of print.shapes) {
    ctx.beginPath();
    for (const loop of shape) loop.forEach(([x, z], i) => ctx[i ? 'lineTo' : 'moveTo'](x, z));
    ctx.fill('evenodd');
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; return map;
}

async function buildTable(spec) {
  const group = new THREE.Group(), t = spec.textures, p = spec.palette;
  const [woodColor, woodNormal, woodRough, leatherNormal, leatherRough, feltNormal, feltRough] = await Promise.all([
    texture(t.woodDiffuse, { color: true, repeat: 1.4 }), texture(t.woodNormal, { repeat: 1.4 }), texture(t.woodRough, { repeat: 1.4 }),
    texture(t.leatherNormal, { repeat: 7 }), texture(t.leatherRough, { repeat: 7 }), texture(t.feltNormal, { repeat: 12 }), texture(t.feltRough, { repeat: 12 }),
  ]);
  const wood = new THREE.MeshStandardMaterial({ color: p.wood, map: woodColor, normalMap: woodNormal, normalScale: new THREE.Vector2(.28, .28), roughnessMap: woodRough, roughness: .78 });
  const leather = new THREE.MeshStandardMaterial({ color: p.rail, normalMap: leatherNormal, normalScale: new THREE.Vector2(.22, .22), roughnessMap: leatherRough, roughness: .85 });
  const felt = new THREE.MeshStandardMaterial({ color: p.felt, normalMap: feltNormal, normalScale: new THREE.Vector2(.12, .12), roughnessMap: feltRough, roughness: 1 });
  const brass = new THREE.MeshStandardMaterial({ color: p.brass ?? '#9c8252', metalness: .75, roughness: .42 });
  const part = (mesh, kind) => { mesh.userData.part = kind; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh; };
  part(slab(shapeOf(TABLE.top.scale), TABLE.top, wood), 'wood');
  part(slab(ring(TABLE.rail.outer, TABLE.rail.inner), TABLE.rail, leather), 'rail');
  part(slab(shapeOf(TABLE.felt.scale), TABLE.felt, felt), 'felt');
  part(slab(ring(TABLE.apron.outer, TABLE.apron.inner), TABLE.apron, wood), 'wood');
  const L = TABLE.legs, F = TABLE.feet;
  for (const x of L.x) {
    const leg = part(new THREE.Mesh(new THREE.CylinderGeometry(L.top, L.bottom, L.height, 64), wood), 'wood'); leg.position.set(x, L.y, L.z); leg.scale.z = L.depthScale;
    const foot = part(new THREE.Mesh(new THREE.CylinderGeometry(F.top, F.bottom, F.height, 64), brass), 'wood'); foot.position.set(x, F.y, L.z); foot.scale.z = F.depthScale;
  }
  const B = TABLE.brace, brace = part(new THREE.Mesh(new THREE.BoxGeometry(...B.size), wood), 'wood'); brace.position.set(0, B.y, B.z);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(...TABLE.print.size), new THREE.MeshStandardMaterial({ map: printTexture(spec.print), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
  decal.rotation.x = -Math.PI / 2; decal.position.set(TABLE.print.center[0], TABLE.print.y, TABLE.print.center[1]); decal.receiveShadow = true; decal.userData.part = 'print';
  group.add(decal);
  group.traverse(o => o.layers.set(TABLE_LAYER));
  return group;
}

async function buildRoom(room) {
  const map = await texture(room.panorama, { color: true });
  if (room.kind !== 'foto') { map.mapping = THREE.EquirectangularReflectionMapping; const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromEquirectangular(map).texture; pmrem.dispose(); }
  let sky;
  if (room.kind === 'grounded') { sky = new GroundedSkybox(map, room.skyHeight ?? 8, room.skyRadius ?? 60, 96); sky.position.y = room.skyHeight ?? 8; }
  else if (room.kind === 'sfar') {
    const geometry = new THREE.SphereGeometry(room.skyRadius ?? 60, 128, 64); geometry.scale(1, 1, -1);
    sky = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, depthWrite: false })); sky.position.fromArray(cam.eye);
  } else {
    const w = room.photoWidth ?? 34; sky = new THREE.Mesh(new THREE.PlaneGeometry(w, w * map.image.height / map.image.width), new THREE.MeshBasicMaterial({ map }));
    sky.position.fromArray(room.photoPosition ?? [0, 3.6, -10]);
  }
  sky.rotation.y = (room.rotationDeg ?? 0) * Math.PI / 180; sky.renderOrder = -10;
  if (room.tint) sky.material.color.setRGB(...room.tint);
  panoramaSize = [map.image.width, map.image.height];
  scene.add(sky);
  if (room.ground) {
    const g = room.ground, [diffuse, normal, rough] = await Promise.all([texture(g.diffuse, { color: true, repeat: g.repeat ?? 5 }), texture(g.normal, { repeat: g.repeat ?? 5 }), texture(g.rough, { repeat: g.repeat ?? 5 })]);
    const mask = document.createElement('canvas'); mask.width = mask.height = 256;
    const ctx = mask.getContext('2d'), gradient = ctx.createRadialGradient(128, 128, 65, 128, 128, 125);
    gradient.addColorStop(0, 'white'); gradient.addColorStop(1, 'black'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 256, 256);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(g.size ?? 11, g.size ?? 11), new THREE.MeshStandardMaterial({ map: diffuse, normalMap: normal, normalScale: new THREE.Vector2(.35, .35), roughnessMap: rough, roughness: 1, color: g.color ?? '#c4c6a6', alphaMap: new THREE.CanvasTexture(mask), transparent: true, depthWrite: false }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = .0005; ground.renderOrder = 1; scene.add(ground);
  }
}

function setLight(light, factor = 1) {
  sun.color.set(light.sun.color); sun.intensity = light.sun.intensity * factor; sun.position.fromArray(light.sun.position);
  hemi.color.set(light.hemi.sky); hemi.groundColor.set(light.hemi.ground); hemi.intensity = light.hemi.intensity;
  scene.environmentIntensity = light.environmentIntensity ?? 1;
  shadowFloor.material.opacity = (light.shadowOpacity ?? .4) * Math.min(1, factor);
  renderer.toneMappingExposure = light.exposure ?? 1.05;
}

function size(scale) {
  const w = FRAME.width * scale, h = FRAME.height * scale;
  renderer.setPixelRatio(1); renderer.setSize(w, h, false);
  // Bandet (1920 × 1080 · scale) är kamerans hela bild; huvudrummet är 360 · scale rader ovanför det.
  cam.setViewOffset(BAND.width * scale, BAND.height * scale, 0, -FRAME.headroom * scale, w, h);
  cam.updateProjectionMatrix();
}
const png = () => renderer.domElement.toDataURL('image/png');

window.v5 = {
  async init(input) {
    params = input;
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    document.body.append(renderer.domElement);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    scene = new THREE.Scene();
    const c = input.camera;
    cam = new THREE.PerspectiveCamera(c.fovDeg, BAND.width / BAND.height, .05, 200);
    cam.position.fromArray(c.eye);
    cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...c.x), new THREE.Vector3(...c.y), new THREE.Vector3(...c.z)));
    cam.eye = c.eye; cam.updateMatrixWorld(true);
    hemi = new THREE.HemisphereLight(); sun = new THREE.DirectionalLight(); sun.target.position.set(0, 0, 0);
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: .1, far: 20 });
    sun.shadow.normalBias = .015; sun.shadow.radius = 4; sun.shadow.blurSamples = 16; sun.shadow.camera.layers.enableAll();
    // Ljus prövas mot kamerans lager som allt annat: de lyser i båda passen.
    hemi.layers.enableAll(); sun.layers.enableAll();
    shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: .4, depthWrite: false }));
    // Skuggfångaren ritas efter markytan (renderOrder 1), annars täcker markytan bordets skugga.
    shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.position.y = .002; shadowFloor.receiveShadow = true; shadowFloor.renderOrder = 2;
    scene.add(hemi, sun, sun.target, shadowFloor);
    await buildRoom(input.room);
    table = await buildTable(input.table); scene.add(table);
    effects = createEffects(THREE, input.effects ?? {}, input.loop?.seconds ?? 10); effects.group.traverse(o => o.layers.set(ROOM)); scene.add(effects.group);
    setLight(input.light);
    return { maxTexture: renderer.capabilities.maxTextureSize, renderer: renderer.getContext().getParameter(renderer.getContext().VERSION), panorama: input.room.panorama, panoramaSize };
  },
  /** Kamerans projektion av världspunkter till ramens px (för kontrollen mot geometri.mjs). */
  project(points) {
    size(1);
    return points.map(p => { const v = new THREE.Vector3(...p).project(cam); return [(v.x + 1) / 2 * FRAME.width, (1 - v.y) / 2 * FRAME.height]; });
  },
  /** Stillbilderna: bakgrund (rummet, markytan och bordets skugga), bordet med alfa och bordets delmask, i scale × ramen. */
  still(scale = 2) {
    size(scale); effects.group.visible = false; setLight(params.light);
    renderer.shadowMap.needsUpdate = true;
    cam.layers.set(ROOM); renderer.setClearColor(0x000000, 1); renderer.render(scene, cam); const background = png();
    cam.layers.set(TABLE_LAYER); renderer.setClearColor(0x000000, 0); const saved = scene.background; scene.background = null;
    renderer.render(scene, cam); const tableImage = png();
    // Delmasken: filt grön, läder röd, trä och mässing blå, trycket utelämnat; utan ljus och tonmappning.
    maskMaterials ??= { felt: new THREE.MeshBasicMaterial({ color: 0x00ff00, toneMapped: false }), rail: new THREE.MeshBasicMaterial({ color: 0xff0000, toneMapped: false }), wood: new THREE.MeshBasicMaterial({ color: 0x0000ff, toneMapped: false }) };
    const original = new Map();
    table.traverse(o => { if (!o.isMesh) return; original.set(o, [o.material, o.visible]); if (o.userData.part === 'print') o.visible = false; else o.material = maskMaterials[o.userData.part]; });
    renderer.render(scene, cam); const mask = png();
    for (const [o, [material, visible]] of original) { o.material = material; o.visible = visible; }
    scene.background = saved; cam.layers.set(ROOM);
    return { background, table: tableImage, mask };
  },
  /** En ruta av effektloopen vid tiden t (sekunder), utan bord: rummet, skuggan och effektlagren. */
  frame(t, scale = 1) {
    size(scale); effects.group.visible = true; effects.update(t);
    setLight(params.light, effects.light(t)); renderer.shadowMap.needsUpdate = true;
    cam.layers.set(ROOM); renderer.setClearColor(0x000000, 1); renderer.render(scene, cam);
    return png();
  },
};
window.v5ready = true;
