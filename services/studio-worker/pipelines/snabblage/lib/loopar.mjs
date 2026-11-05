// Steg 9: zonloopar (kling3.0_standard, 5 s, 24 fps, utan ljud), två kandidater per zon, som 39-nordisk-miljo/skript/loopar.mjs
// och finish.mjs: första = sista ruta = zonens utsnitt i klingformat; mätning rörelse/söm; bästa per zon fylls i profilen
// (background-animation-profile v3) och bakgrundsupplevelsen, validerade med produktens kontrakt.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MOOD } from './bakgrund.mjs';
import { rorelse } from './matning.mjs';
import { korStudiojobb, planeraStudiojobb, ref } from './studiojobb.mjs';
import { copyInto, ensureDir, layout, readJson, run, setStep, writeJson } from './util.mjs';

const SIZES = { '720:1280': [720, 1280], '960:960': [960, 960], '1280:720': [1280, 720] };
export const MOTION_MIN = 1.2, SEAM_MAX = 1.0;
const okLoop = m => m.motion >= MOTION_MIN && m.seam <= SEAM_MAX && m.audioStreams === 0 && Math.abs(m.fps - 24) < 0.01;
function ratioFor(rect) {
  const aspect = rect[2] * 1920 / (rect[3] * 1080);
  const best = Object.keys(SIZES).map(r => ({ r, off: Math.abs((SIZES[r][0] / SIZES[r][1]) / aspect - 1) })).sort((a, b) => a.off - b.off)[0];
  if (best.off > 0.02) throw new Error(`zonen ${rect} har inget klingformat inom ±2 %`);
  return best.r;
}

export async function loopar(ctx, { plan }) {
  const L = layout(ctx), repo = ctx.roots.repo, k = plan.indata.kandidater.loop;
  const C = await import(pathToFileURL(join(repo, 'packages', 'presentation', 'contracts', 'background-animation-profile.mjs')).href);
  const { validateBackgroundExperience } = await import(pathToFileURL(join(repo, 'packages', 'presentation', 'contracts', 'background-experience.mjs')).href);
  const profileIn = await readJson(join(L.bakgrund, 'zoner-forslag.json'));
  const bgFile = join(L.bakgrund, 'bakgrund.png'), bgManifest = await readJson(`${bgFile}.v3.json`);
  if (profileIn.source.sha256 !== bgManifest.sha256) throw new Error('loopar: zoner-forslag.json hör inte till bakgrund.png');
  const typer = Object.fromEntries(((await readJson(join(L.bakgrund, 'val.json'), {})).zoner?.valda ?? []).map(z => [z.id, z.typ]));
  const zoner = profileIn.effects.filter(e => e.kind === 'motion-clip').map(e => profileIn.zones.find(z => z.id === e.zoneId));
  await ensureDir(L.loopar);
  const plans = [];
  for (const [i, zone] of zoner.entries()) {
    const ratio = ratioFor(zone.rect), [mw, mh] = SIZES[ratio];
    const crop = join(L.loopar, `utsnitt-${zone.id}-${mw}x${mh}.jpg`);
    if (!existsSync(crop)) {   // produktens utsnitt (ai-motion-loop.mjs start()): extract med Math.round, resize fill, jpeg
      const [x, y, w, h] = zone.rect, left = Math.round(x * 1920), top = Math.round(y * 1080);
      const ew = Math.max(1, Math.min(1920 - left, Math.round(w * 1920))), eh = Math.max(1, Math.min(1080 - top, Math.round(h * 1080)));
      await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', bgFile, '-vf', `crop=${ew}:${eh}:${left}:${top},scale=${mw}:${mh}:flags=lanczos`, '-frames:v', '1', '-q:v', '2', crop]);
    }
    const r = await ref(ctx, crop);
    const moods = MOOD[typer[zone.id]] ?? ['subtle natural motion in this part of the room, everything else still, the last frame returns to the first', 'gentle clearly visible natural motion, then everything settles back to the starting position at the end'];
    for (let c = 0; c < k; c++) {
      const id = `loop-zon${i + 1}-${String.fromCharCode(97 + c)}`;
      await planeraStudiojobb(ctx, { id, steg: 'loopar', credits: 45, text: `zon ${zone.id} kandidat ${c + 1}`, input: { recipe: 'background-loop', model: 'kling3.0_standard', ratio, duration: 5, fields: { mood: moods[c % moods.length] }, references: { image: [r] } } });
      plans.push({ id, zon: zone.id, kandidat: String.fromCharCode(97 + c) });
    }
  }
  await writeJson(join(L.loopar, 'planer.json'), plans);
  if (!ctx.send) { ctx.log(`loopar: ${plans.length} jobb planerade för ${zoner.length} zoner (inget skickat). Kör med --send.`); return setStep(ctx, 'loopar', { status: 'planerad', zoner: zoner.map(z => z.id), jobb: plans.length }); }
  const rader = [];
  for (const p of plans) {
    const s = await korStudiojobb(ctx, p.id);
    const mp4 = join(L.jobb, p.id, 'output.mp4');
    if (s.status !== 'done' || !existsSync(mp4)) { rader.push({ ...p, status: s.status }); continue; }
    const m = await rorelse(ctx, mp4);
    rader.push({ ...p, status: 'done', taskId: s.taskId, credits: s.credits, fil: mp4, v3: existsSync(join(L.jobb, p.id, 'manifest.v3.json')) ? join(L.jobb, p.id, 'manifest.v3.json') : null, ...m, godkand: okLoop(m) });
  }
  const profile = structuredClone(profileIn), valda = [], forced = ctx.val ?? {};
  for (const zone of zoner) {
    const rows = rader.filter(r => r.zon === zone.id && r.status === 'done');
    const pick = forced[zone.id] ? rows.find(r => r.kandidat === forced[zone.id]) : rows.filter(r => r.godkand).sort((a, b) => b.motion - a.motion)[0];
    if (!pick) continue;
    const z = profile.zones.find(row => row.id === zone.id), e = profile.effects.find(row => row.zoneId === zone.id);
    Object.assign(e, { enabled: true, clip: { name: `${pick.sha256}.mp4`, sha256: pick.sha256, backgroundSha256: profile.source.sha256, width: pick.width, height: pick.height, fps: pick.fps, durationMs: Math.round(pick.frames / pick.fps * 1000 * 1e4) / 1e4, zoneRect: [...z.rect] } });
    z.label = z.label.replace(/ \(väntar på klipp\)$/, '');
    z.description = `Loop ${pick.sha256.slice(0, 12)}… (kandidat ${pick.kandidat}, task ${pick.taskId}), rörelse ${pick.motion}, söm ${pick.seam}.`;
    const ut = await ensureDir(join(L.loopar, zone.id));
    const fil = await copyInto(pick.fil, join(ut, `${pick.sha256}.mp4`));
    const v3 = pick.v3 ? await copyInto(pick.v3, join(ut, `${pick.sha256}.mp4.v3.json`)) : null;
    valda.push({ zon: zone.id, kandidat: pick.kandidat, sha256: pick.sha256, fil, v3, rorelse: pick.motion, som: pick.seam });
  }
  const normalized = C.normalizeBackgroundAnimationProfile(profile);
  const resolved = C.resolveBackgroundAnimationProfile(normalized, normalized.source);
  const template = { schemaVersion: 1, versionId: '<ny-uuid>', backgroundId: '<material-id bakgrund>', sourceManifest: bgManifest, profile: normalized, media: valda.map(v => ({ sha256: v.sha256, assetId: `<material-id loop ${v.zon}>` })) };
  let experience;
  try { const d = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`; validateBackgroundExperience({ ...template, versionId: d(1), backgroundId: d(2), media: template.media.map((m, i) => ({ ...m, assetId: d(10 + i) })) }); experience = { ok: true }; }
  catch (error) { experience = { ok: false, error: error.message }; }
  await writeJson(join(L.loopar, 'zoner-final.json'), normalized);
  await writeJson(join(L.loopar, 'bakgrundsupplevelse.json'), template);
  await writeJson(join(L.loopar, 'bakgrundsupplevelse-mall.json'), { ...template, media: [] , profile: C.normalizeBackgroundAnimationProfile(profileIn) });
  await writeJson(join(L.loopar, 'val.json'), { trosklar: { rorelseMin: MOTION_MIN, somMax: SEAM_MAX }, rader, valda, resolve: { status: resolved.status, warnings: resolved.warnings }, experience, at: new Date().toISOString() });
  ctx.log(`loopar: ${valda.length}/${zoner.length} zoner har en godkänd loop; resolve ${resolved.status}; bakgrundsupplevelse ${experience.ok ? 'ok' : 'FEL'}`);
  return setStep(ctx, 'loopar', { status: valda.length === zoner.length ? 'klar' : 'delvis', vald: valda.map(v => `${v.zon}=${v.kandidat}`).join(', ') });
}
