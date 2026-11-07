// Effektlagren för bakgrundsloopen: dagsljus, klocka, fallande löv, låg dimma och eldflugor. Varje lager är egna objekt i
// scenen (bakgrundsbilden deformeras aldrig) med reglagen enabled, intensity (0–100) och speed (0–200). Allt rör sig med
// heltal varv per loop, så att ruta 0 och ruta P·fps är samma bild: loopen är sömlös. Klockan står still i loopen (en
// visare som går kan inte gå runt på 10 s utan att visa fel tid); en riktig klocka hör till spelets eget lager.
// Löv och eldflugor hålls bakom dealern och vid sidorna: bord och dealer ritas ovanpå loopen.
export const EFFECT_DEFAULTS = Object.freeze({
  light: Object.freeze({ enabled: true, intensity: 100, speed: 100 }),
  clock: Object.freeze({ enabled: true, intensity: 100, speed: 100, time: '10:08:30', position: Object.freeze([1.85, 1.37, -1.1]) }),
  leaves: Object.freeze({ enabled: true, intensity: 65, speed: 70 }),
  fog: Object.freeze({ enabled: true, intensity: 18, speed: 40 }),
  fireflies: Object.freeze({ enabled: true, intensity: 25, speed: 45 }),
});
export function effectSettings(input = {}) {
  return Object.fromEntries(Object.entries(EFFECT_DEFAULTS).map(([id, base]) => [id, { ...base, ...(input[id] ?? {}) }]));
}
/** Hela varv per loop för en hastighet (minst ett när lagret rör sig). */
export const cycles = (speed, base) => speed > 0 ? Math.max(1, Math.round(base * speed / 100)) : 0;

export function createEffects(T, input, period = 10) {
  const s = effectSettings(input), group = new T.Group(), TAU = Math.PI * 2;
  let seed = 7411; const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const canvasTexture = draw => { const c = document.createElement('canvas'); c.width = c.height = 256; draw(c.getContext('2d')); const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; return map; };
  const radial = stops => canvasTexture(ctx => { const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128); for (const [at, color] of stops) g.addColorStop(at, color); ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256); });

  // Eldflugor: små additiva ljuspunkter som svävar i slingor bakom dealern.
  const glow = radial([[0, 'rgba(255,246,196,1)'], [.18, 'rgba(255,236,150,.5)'], [1, 'rgba(255,255,255,0)']]);
  const flies = new T.Group(), flyCycles = cycles(s.fireflies.speed, 2);
  for (let i = 0; i < 28; i++) {
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    const side = random() < .5 ? -1 : 1;
    sprite.userData = { x: side * (.4 + random() * 3.2), y: .5 + random() * 1.8, z: -.9 - random() * 3.5, a: .15 + random() * .35, phase: random() * TAU, m: 1 + (i % 3), size: .04 + random() * .05 };
    flies.add(sprite);
  }
  // Låg dimma: breda mjuka skivor nära marken som glider fram och tillbaka.
  const mist = radial([[0, 'rgba(214,224,224,.65)'], [1, 'rgba(214,224,224,0)']]);
  const fog = new T.Group(), fogCycles = cycles(s.fog.speed, 1);
  for (let i = 0; i < 10; i++) {
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: mist, transparent: true, depthWrite: false }));
    sprite.userData = { x: (random() - .5) * 8, y: .1 + (i % 3) * .07, z: -1.6 - (i % 5) * 1.3, phase: random() * TAU, w: 3 + random() * 2.5 };
    sprite.scale.set(sprite.userData.w, 1, 1); fog.add(sprite);
  }
  // Fallande löv: en instansierad bladform som singlar ned till marken och tonar ut genom att krympa.
  const leafShape = new T.Shape(); leafShape.moveTo(0, -.5); leafShape.bezierCurveTo(-.5, -.12, -.42, .22, 0, .5); leafShape.bezierCurveTo(.38, .16, .4, -.14, 0, -.5);
  const leafGeometry = new T.ShapeGeometry(leafShape, 6), pos = leafGeometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, .1 * Math.sin(pos.getY(i) * 3.6));
  leafGeometry.computeVertexNormals();
  const leafCount = Math.round(48 * s.leaves.intensity / 100), leafCycles = cycles(s.leaves.speed, 1);
  const leaves = new T.InstancedMesh(leafGeometry, new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9, side: T.DoubleSide }), Math.max(1, leafCount));
  leaves.frustumCulled = false; leaves.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const tones = [0x9c652c, 0xbc8d3c, 0x947d36, 0x705b30, 0xa4552a];
  const leafData = Array.from({ length: Math.max(1, leafCount) }, (_, i) => {
    leaves.setColorAt(i, new T.Color(tones[i % tones.length]));
    const behind = random() < .65;
    return { x: behind ? (random() - .5) * 8 : (random() < .5 ? -1 : 1) * (1.9 + random() * 2.4), z: behind ? -1 - random() * 5 : -1 + random() * 2.2,
      phase: random(), size: .06 + random() * .04, sway: random() * TAU, fall: 4.2 + random() * 1.2 };
  });
  const dummy = new T.Object3D();
  // Klockan: urtavla, visare och stolpe, stillastående.
  const face = canvasTexture(ctx => {
    ctx.fillStyle = '#ece6d0'; ctx.beginPath(); ctx.arc(128, 128, 124, 0, TAU); ctx.fill(); ctx.strokeStyle = '#3d4a3b'; ctx.lineWidth = 8; ctx.stroke();
    for (let i = 0; i < 60; i++) { const a = i * TAU / 60, r = i % 5 ? 110 : 100; ctx.lineWidth = i % 5 ? 1.5 : 3.5; ctx.beginPath(); ctx.moveTo(128 + Math.sin(a) * r, 128 - Math.cos(a) * r); ctx.lineTo(128 + Math.sin(a) * 116, 128 - Math.cos(a) * 116); ctx.stroke(); }
    ctx.fillStyle = '#26332a'; ctx.font = '20px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let n = 1; n <= 12; n++) { const a = n * TAU / 12; ctx.fillText(String(n), 128 + Math.sin(a) * 84, 128 - Math.cos(a) * 84); }
  });
  const clock = new T.Group(); clock.position.fromArray(s.clock.position);
  clock.add(new T.Mesh(new T.CircleGeometry(.24, 64), new T.MeshBasicMaterial({ map: face })));
  const [hh, mm, ss] = String(s.clock.time).split(':').map(Number), minutes = mm + (ss || 0) / 60, hours = (hh % 12) + minutes / 60;
  for (const [length, width, color, angle, z] of [[.12, .018, 0x243327, hours / 12, .012], [.175, .012, 0x243327, minutes / 60, .017], [.18, .006, 0xb16c34, (ss || 0) / 60, .022]]) {
    const pivot = new T.Group(), hand = new T.Mesh(new T.BoxGeometry(width, length, .005), new T.MeshBasicMaterial({ color }));
    hand.position.set(0, length / 2, z); pivot.add(hand); pivot.rotation.z = -angle * TAU; clock.add(pivot);
  }
  const stem = new T.Mesh(new T.CylinderGeometry(.015, .023, s.clock.position[1] - .24, 12), new T.MeshStandardMaterial({ color: 0x5b5945, roughness: .55, metalness: .5 }));
  stem.position.set(0, -(s.clock.position[1] - .24) / 2 - .24, -.04); stem.castShadow = true; clock.add(stem);
  group.add(flies, fog, leaves, clock);

  const on = e => e.enabled && e.intensity > 0;
  return {
    group,
    /** Solens styrka (faktor) vid t: en långsam andning i ljuset, hela varv per loop. */
    light(t) { const e = s.light; if (!on(e)) return 1; return 1 - .06 * e.intensity / 100 * (1 + Math.sin(TAU * cycles(e.speed, 1) * t / period)) / 2; },
    update(t) {
      const u = t / period;
      flies.visible = on(s.fireflies);
      flies.children.forEach((p, i) => { const d = p.userData, w = TAU * (flyCycles * d.m * u) + d.phase;
        p.position.set(d.x + Math.sin(w) * d.a, d.y + Math.sin(w * 2 + i) * d.a * .5, d.z + Math.cos(w) * d.a * .6);
        p.scale.setScalar(d.size); p.material.opacity = s.fireflies.intensity / 100 * (.35 + .65 * Math.sin(w * 3 + i) ** 2); });
      fog.visible = on(s.fog);
      fog.children.forEach(p => { const d = p.userData; p.position.set(d.x + Math.sin(TAU * fogCycles * u + d.phase) * 1.2, d.y, d.z); p.material.opacity = s.fog.intensity / 100 * .2; });
      leaves.visible = on(s.leaves);
      leafData.forEach((leaf, i) => {
        const progress = (leaf.phase + leafCycles * u) % 1, y = Math.max(.025, leaf.fall * (1 - progress) - .2);
        const size = leaf.size * Math.min(1, progress * 25, (1 - progress) * 10);
        dummy.position.set(leaf.x + Math.sin(TAU * progress * 2 + leaf.sway) * .35, y, leaf.z + Math.cos(TAU * progress + leaf.sway) * .2);
        dummy.rotation.set(TAU * progress * 2 + i, TAU * progress, Math.sin(TAU * progress * 3 + i)); if (y <= .025) dummy.rotation.x = -Math.PI / 2;
        dummy.scale.setScalar(size); dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
      });
      leaves.instanceMatrix.needsUpdate = true;
      clock.visible = on(s.clock);
      clock.traverse(o => { if (o.material) { o.material.transparent = s.clock.intensity < 100; o.material.opacity = s.clock.intensity / 100; } });
    },
  };
}
