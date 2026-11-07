// Steg 2: bakgrund 1920×1080. Två (eller fler) kandidater med gen4_image och en suddig layoutbild (36-nordisk-bakgrund),
// auto-val på kontrast mot dealerns färger + tomt golv, och ett zonförslag för looparna (steg 9) ur layoutens föremål.
// Scenstandarden (packages/presentation/contracts/scene-standard.mjs): tomzonen bakom dealern står där, boden målas in i
// bakgrundsbilden, och en bakgrund med huvudrum (1920 × 1440, 4:3) mäts på sitt nedre 16:9-band, där bordet och dealern står.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bakgrundPrompt } from './beskrivning.mjs';
import { decode, kanttathet, kontrastkvot, medel, probe } from './matning.mjs';
import { SCENE_STANDARD } from '../../../../../packages/presentation/contracts/scene-standard.mjs';
import { korStudiojobb, planeraStudiojobb, ref } from './studiojobb.mjs';
import { jobbStatus } from './jobb.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, layout, r2, r3, readJson, run, setStep, sha256File, writeJson } from './util.mjs';

export const VAGG_BAKOM_DEALERN = [...SCENE_STANDARD.wall];   // bakom huvud och axlar, ovanför bordets bakkant, i bandets px
export const GOLV = [480, 640, 1440, 1080];
const BORD_BAKKANT = 415;

/** Bakgrundens 16:9-band: en bild med scenramens form (4:3) läses i 1920 × 1440 och mäts på sina nedre 1080 rader. */
export async function bandBild(ctx, file) {
  const { width, height } = await probe(ctx, file), ram = SCENE_STANDARD.frame;
  if (!(width > 0 && height > 0) || Math.abs(width / height - ram.width / ram.height) >= .01) return { ...(await decode(ctx, file, { width: 1920, height: 1080 })), topp: 0 };
  const img = await decode(ctx, file, { width: ram.width, height: ram.height }), topp = ram.height - ram.band.height;
  return { ...img, h: ram.band.height, topp, at: (x, y) => (y < 0 ? null : img.at(x, y + topp)) };
}

/** Mått för en bakgrundsbild mot dealerns hår- och plaggfärg. */
export async function matBakgrund(ctx, file, { harfarg, kladfarg }) {
  const img = await bandBild(ctx, file);
  const vagg = medel(img, VAGG_BAKOM_DEALERN);
  const kHar = kontrastkvot(vagg, harfarg), kKlad = kontrastkvot(vagg, kladfarg);
  const golv = kanttathet(img, GOLV);
  // Referens för "tomt": medianen av kanttätheten i ett 4×4-rutnät över hela bilden.
  const cells = [];
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) cells.push(kanttathet(img, [gx * 480, gy * 270, gx * 480 + 480, gy * 270 + 270]));
  cells.sort((a, b) => a - b);
  const median = (cells[7] + cells[8]) / 2;
  return { fil: file, sha256: sha256File(file), vaggMedel: vagg.map(Math.round), kontrastHar: r3(kHar), kontrastKlad: r3(kKlad), minKontrast: r3(Math.min(kHar, kKlad)),
    golvKanttathet: r2(golv), bildMedian: r2(median), golvKvot: r3(golv / median) };
}
export function valjBakgrund(rows, { golvKvotMax = 1.6, likaInom = 0.05 } = {}) {
  const ok = rows.filter(r => r.golvKvot <= golvKvotMax);
  const pool = [...(ok.length ? ok : rows)].sort((a, b) => b.minKontrast - a.minKontrast);
  // Nästan lika kontrast (inom 5 %): den med mest rörliga motiv (zonpoäng = summa synlighet × kanttäthet) vinner.
  const nara = pool.filter(r => r.minKontrast >= pool[0].minKontrast * (1 - likaInom)).sort((a, b) => (b.zonPoang ?? 0) - (a.zonPoang ?? 0));
  const vald = nara[0];
  return { vald: vald.kandidat, regel: `högst minsta kontrastkvot (hår/plagg) bland kandidater med golvKvot ≤ ${golvKvotMax}; inom ${likaInom * 100} % av bästa avgör zonpoängen${ok.length ? '' : ' (ingen klarade golvkravet; bästa kontrast valdes ändå)'}`, golvOk: ok.length > 0 };
}

const SIZES = { '720:1280': 720 / 1280, '960:960': 1, '1280:720': 1280 / 720 };
/** Rektangel [x0,y0,x1,y1] → zon i närmaste klingformat (inom föremålet, ovanför bordet), i bildpx [x, y, b, h]. */
function klingZon([x0, y0, x1, y1]) {
  y1 = Math.min(y1, BORD_BAKKANT + 20);
  const w = x1 - x0, h = y1 - y0; if (w < 60 || h < 60) return null;
  const aspect = w / h;
  const [ratio, a] = Object.entries(SIZES).sort((p, q) => Math.abs(Math.log(p[1] / aspect)) - Math.abs(Math.log(q[1] / aspect)))[0];
  let zw = w, zh = h;
  if (aspect > a) zw = h * a; else zh = w / a;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { ratio, px: [Math.round(cx - zw / 2), Math.round(cy - zh / 2), Math.round(zw), Math.round(zh)] };
}
const TYP = { curtains: 'gardin', curtain: 'gardin', window: 'fonster', windowLeft: 'fonster', windowRight: 'fonster', plant: 'vaxt', stove: 'eld', candles: 'ljus', lampShade: 'lampa', pendant: 'lampa', shelf: 'hylla' };
export const MOOD = {
  gardin: ['the sheer curtain sways gently in a soft breeze, the folds move slowly and visibly, the window frame and wall stay still, the last frame returns to the first',
    'a breeze makes the curtain billow and ripple clearly, then it settles back to exactly its starting position at the end; everything else is still'],
  fonster: ['the trees and the view outside the window sway slowly in the wind and the daylight shimmers softly, the window frame stays still, the last frame returns to the first',
    'wind moves the branches outside clearly back and forth, soft patches of sunlight drift over the view, everything returns to the starting position at the end; the window frame stays still'],
  vaxt: ['the leaves of the plant tremble gently in a soft breeze, thin branches move slightly, the pot and wall stay still, the last frame returns to the first',
    'a breeze moves the plant clearly: the leaves flutter and catch the light and the branches sway, then everything settles back to the starting position at the end; the pot and wall stay still'],
  eld: ['the fire in the stove flickers softly and the warm glow pulses gently, the stove and wall stay still, the last frame returns to the first',
    'the flames dance clearly and the warm light flickers over the stove, then it settles back to the starting look at the end; everything else is still'],
  ljus: ['the candle flames flicker softly, the shelf and wall stay still, the last frame returns to the first', 'the candle flames flicker clearly and their glow pulses, then settle back at the end; everything else is still'],
  lampa: ['the lamp glows softly and its warm light breathes gently, everything else is still, the last frame returns to the first', 'the lamp light flickers gently and warmly, then settles back at the end; everything else is still'],
  hylla: ['soft daylight moves slowly over the objects on the shelf, everything else is still, the last frame returns to the first', 'patches of sunlight drift slowly over the shelf, then settle back at the end; everything else is still'],
};

/** Flyttar zonen högst 40 px (steg 20) mot störst kanttäthet, utanför dealerplanet och ovanför bordet. */
function forfina(img, [x, y, w, h]) {
  let best = [x, y], bestT = -1;
  for (let dy = -40; dy <= 40; dy += 20) for (let dx = -40; dx <= 40; dx += 20) {
    const nx = Math.max(0, Math.min(1920 - w, x + dx)), ny = Math.max(0, Math.min(BORD_BAKKANT + 20 - h, y + dy));
    if (nx + w > 656 && nx < 1264) continue;
    const t = kanttathet(img, [nx, ny, nx + w, ny + h]) - 0.01 * Math.hypot(dx, dy);   // liten straff för förflyttning
    if (t > bestT) { bestT = t; best = [nx, ny]; }
  }
  return [best[0], best[1], w, h];
}

/** Zonförslag (background-animation-profile v3) ur layoutens föremål, rangordnat på synlighet och textur. */
export async function zonforslag(ctx, file, layoutInfo, layoutId, { max = 4, min = 2 } = {}) {
  const img = await bandBild(ctx, file);
  const objs = Object.entries(layoutInfo[layoutId]).flatMap(([k, v]) => (Array.isArray(v[0]) ? v.map((r, i) => [`${k}${i + 1}`, k, r]) : [[k, k, v]]));
  const zoner = [];
  for (const [id, kind, rect] of objs) {
    const z0 = klingZon(rect); if (!z0) continue;
    const z = { ...z0, px: forfina(img, z0.px) };
    const [x, y, w, h] = z.px;
    const synlig = Math.max(0, Math.min(y + h, BORD_BAKKANT) - y) / h;                      // ovanför bordets bakkant i 16:9
    const bakomDealer = Math.max(0, Math.min(x + w, 1264) - Math.max(x, 656)) / w;            // täcks av dealerplanet
    zoner.push({ id: id.replace(/([A-Z])/g, '-$1').toLowerCase(), typ: TYP[kind] ?? 'vaxt', ratio: z.ratio, px: z.px, synlig: r3(synlig * (1 - bakomDealer)), textur: r2(kanttathet(img, [x, y, x + w, y + h])) });
  }
  const rank = zoner.filter(z => !['hylla'].includes(z.typ)).sort((a, b) => b.synlig * b.textur - a.synlig * a.textur);
  // Ingen överlappning: en zon som täcker mer än 25 % av en redan vald (räknat på den mindre ytan) hoppas över.
  const overlap = (a, b) => { const w = Math.min(a.px[0] + a.px[2], b.px[0] + b.px[2]) - Math.max(a.px[0], b.px[0]), h = Math.min(a.px[1] + a.px[3], b.px[1] + b.px[3]) - Math.max(a.px[1], b.px[1]);
    return w > 0 && h > 0 ? (w * h) / Math.min(a.px[2] * a.px[3], b.px[2] * b.px[3]) : 0; };
  const valda = [];
  for (const z of rank) if (valda.length < max && z.synlig >= 0.6 && valda.every(v => overlap(v, z) <= 0.25)) valda.push(z);
  for (const z of rank) if (valda.length < min && !valda.includes(z) && valda.every(v => overlap(v, z) <= 0.25)) valda.push(z);
  const zonPoang = r2(valda.reduce((a, z) => a + z.synlig * z.textur, 0));
  return { alla: zoner, valda, zonPoang, topp: img.topp, regel: `layoutens föremål i klingformat, flyttade högst 40 px mot störst kanttäthet; synlighet ≥ 0,6 (ovanför bordet och utanför dealerplanet), rangordnat på synlighet × kanttäthet, ingen överlappning > 25 %, högst ${max}, minst ${min}. Ett förslag: kontrollera zoner-forhandsvisning.png och redigera zoner-forslag.json före steg 9 vid behov.` };
}

/** Profil v3 med motion-clip-zoner (avstängda tills loopen finns) och dagsljus på första fönsterzonen. */
export async function byggProfil(ctx, { bgManifest, valda, alla, topp = 0 }) {
  const repo = ctx.roots.repo;
  const C = await import(pathToFileURL(join(repo, 'packages', 'presentation', 'contracts', 'background-animation-profile.mjs')).href);
  const n6 = v => Math.round(v * 1e4) / 1e4;
  // Zonerna mäts i bandets px; med huvudrum (topp) står bandet längre ned i bilden.
  const H = 1080 + topp;
  const zone = (z, label) => ({ id: z.id, label, rect: [n6(z.px[0] / 1920), n6((z.px[1] + topp) / H), n6(z.px[2] / 1920), n6(z.px[3] / H)], anchor: [n6((z.px[0] + z.px[2] / 2) / 1920), n6((z.px[1] + topp + z.px[3] / 2) / H)], mask: null,
    description: `Snabbläget: ${z.typ}, ${z.ratio}, synlig ${z.synlig}. Väntar på klipp (steg 9).` });
  const zones = valda.map(z => zone(z, `${z.typ} ${z.id} (väntar på klipp)`));
  const effects = valda.map(z => ({ id: z.id, zoneId: z.id, kind: 'motion-clip', enabled: false, intensity: 1, cycleSeconds: 20, color: '#fff1d6', clip: null, trigger: { mode: 'loop', initialOn: true } }));
  const fonster = alla.find(z => z.typ === 'fonster');
  if (fonster) {
    const d = zone({ ...fonster, id: 'dagsljus' }, 'Fönster (dagsljus)');
    d.mask = { polygons: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }; d.description = 'Dagsljus (daylight, tidsförlopp 600 s, startar själv) på fönstret; ritas lokalt, kostar inget.';
    zones.push(d); effects.push({ id: 'dagsljus', zoneId: 'dagsljus', kind: 'daylight', enabled: true, intensity: 1, cycleSeconds: 120, color: '#fff1d6', clip: null, trigger: { mode: 'timeline', initialOn: true } });
  }
  const profile = { schemaVersion: 3, source: { assetVersion: bgManifest.assetVersion, sha256: bgManifest.sha256, width: bgManifest.width ?? 1920, height: bgManifest.height ?? 1080 }, quality: { target: 'high' }, playback: { enabled: true },
    zones, effects, experience: { timeline: { durationSeconds: 600, start: 0, autoplay: true, loop: false }, audio: [] } };
  const normalized = C.normalizeBackgroundAnimationProfile(profile);
  const resolved = C.resolveBackgroundAnimationProfile(normalized, normalized.source);
  return { profile: normalized, resolve: { status: resolved.status, warnings: resolved.warnings } };
}

/** Zonerna som rutor över bakgrunden (ffmpeg drawbox) och bordets bakkant som gul linje. */
export async function forhandsvisning(ctx, file, zoner, out, topp = 0) {
  const boxes = zoner.map(z => `drawbox=x=${z.px[0]}:y=${z.px[1] + topp}:w=${z.px[2]}:h=${z.px[3]}:color=cyan@0.9:t=4`);
  const [vx0, vy0, vx1, vy1] = VAGG_BAKOM_DEALERN;
  boxes.push(`drawbox=x=0:y=${BORD_BAKKANT + topp}:w=1920:h=3:color=yellow@0.9:t=fill`, `drawbox=x=656:y=${topp}:w=608:h=415:color=red@0.5:t=3`,
    `drawbox=x=${vx0}:y=${vy0 + topp}:w=${vx1 - vx0}:h=${vy1 - vy0}:color=white@0.6:t=3`);
  // Filen skalas till scenramens bredd så att rutorna (bandets px) står rätt även i en större bild.
  boxes.unshift(`scale=1920:${1080 + topp}`);
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', boxes.join(','), '-frames:v', '1', out]);
  return out;
}

export async function bakgrund(ctx, { plan }) {
  const L = layout(ctx), ind = plan.indata, t = plan.tolkning, steg = plan.steg.find(s => s.id === 'bakgrund');
  const farger = { harfarg: ctx.farger?.harfarg ?? t.dealer.harfarg, kladfarg: ctx.farger?.kladfarg ?? t.dealer.kladfarg };
  const mat = join(ctx.roots.nyDealer, 'material', '36-nordisk-bakgrund');
  const layoutInfo = await readJson(join(mat, 'layout', 'layout-info.json'));
  const kandidater = [];
  if (ind.bakgrundFil) {
    kandidater.push({ kandidat: 'fil', fil: await copyInto(ind.bakgrundFil, join(L.bakgrund, 'kandidat-fil.png')) });
  } else {
    const layoutPng = join(mat, 'layout', `layout-nordisk-${t.rum.layout.id}-1920x1080.png`);
    const layoutRef = await ref(ctx, layoutPng);
    for (const [i, j] of steg.jobb.entries()) {
      await planeraStudiojobb(ctx, { id: j.id, steg: 'bakgrund', credits: j.ovre, text: `bakgrund ${j.id} (${t.rum.layout.id})`,
        input: { recipe: 'background-image', model: 'gen4_image', ratio: '1920:1080', seed: 9300 + i, fields: { prompt: bakgrundPrompt(t.rum.en) }, references: { layout: [layoutRef] } } });
    }
    if (!ctx.send) { ctx.log('bakgrund: planerad (inget skickat). Kör med --send.'); return setStep(ctx, 'bakgrund', { status: 'planerad' }); }
    for (const j of steg.jobb) {
      const s = await korStudiojobb(ctx, j.id);
      if (s.status === 'done' && s.resultFile) kandidater.push({ kandidat: j.id.split('-').pop(), jobb: j.id, fil: await copyInto(s.resultFile, join(L.bakgrund, `kandidat-${j.id.split('-').pop()}.png`)) });
      else ctx.log(`bakgrund: ${j.id} ${s.status}`);
    }
  }
  if (!kandidater.length) return setStep(ctx, 'bakgrund', { status: 'väntar', note: 'inga färdiga kandidater' });
  const rows = [];
  const layoutId = t.rum.layout.id;
  for (const k of kandidater) rows.push({ kandidat: k.kandidat, jobb: k.jobb ?? null, ...(await matBakgrund(ctx, k.fil, farger)), zonPoang: (await zonforslag(ctx, k.fil, layoutInfo, layoutId, { max: ind.zonerMax })).zonPoang });
  const forced = ctx.val?.bakgrund;
  const val = forced ? { vald: forced, regel: 'tvingat med --val' } : valjBakgrund(rows);
  const vald = rows.find(r => r.kandidat === val.vald);
  if (!vald) throw new Error(`bakgrund: kandidaten ${val.vald} finns inte (${rows.map(r => r.kandidat).join(', ')})`);
  const out = await copyInto(vald.fil, join(L.bakgrund, 'bakgrund.png'));
  // Studions manifest gäller den passade filen; annars skrivs ett nytt med studions kod.
  const jobManifest = vald.jobb ? join(L.jobb, vald.jobb, 'manifest.v3.json') : null;
  let manifest;
  if (jobManifest && existsSync(jobManifest) && (await readJson(jobManifest)).sha256 === vald.sha256) { manifest = await readJson(jobManifest); await writeJson(`${out}.v3.json`, manifest); }
  else manifest = (await skrivV3(ctx, { kind: 'background', file: out, recipeId: 'background-image', assetVersion: `background-image-${vald.sha256.slice(0, 12)}` })).manifest;
  const zoner = await zonforslag(ctx, out, layoutInfo, layoutId, { max: ind.zonerMax });
  await forhandsvisning(ctx, out, zoner.valda, join(L.bakgrund, 'zoner-forhandsvisning.png'), zoner.topp);
  const prof = await byggProfil(ctx, { bgManifest: manifest, ...zoner });
  await writeJson(join(L.bakgrund, 'zoner-forslag.json'), prof.profile);
  await writeJson(join(L.bakgrund, 'val.json'), { farger, matt: rows, ...val, zoner, resolve: prof.resolve, at: new Date().toISOString() });
  ctx.log(`bakgrund: vald ${val.vald} (${val.regel}); zoner ${zoner.valda.map(z => z.id).join(', ')}`);
  return setStep(ctx, 'bakgrund', { status: 'klar', vald: val.vald, sha256: vald.sha256 });
}
export { jobbStatus };
