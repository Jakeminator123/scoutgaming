// Steg 4: stolen. chair-image (gen4_image 1080:1440) med S1:s suddiga gråa siluett som vinkelreferens (38-nordisk-stol,
// omgång b), friläggning lokalt (py/stol_frilagg.py) och auto-val på ren nyckel, geometri mot S1 och färgavstånd till dealern.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stolPrompt } from './beskrivning.mjs';
import { alfaMask, decode, deltaE, medel } from './matning.mjs';
import { korStudiojobb, planeraStudiojobb, ref } from './studiojobb.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, ensureDir, lastJson, layout, r1, r3, run, setStep, writeJson } from './util.mjs';

const PY = fileURLToPath(new URL('./py/stol_frilagg.py', import.meta.url));

/** Mått på en frilagd stol (1088×1456 RGBA): geometri mot S1 och färg i ryggens övre del. */
export async function matStol(ctx, file, s1Box, { harfarg, kladfarg }) {
  const img = await decode(ctx, file);
  const { box } = alfaMask(img);
  const n = b => [b[0] / img.w, b[1] / img.h, b[2] / img.w, b[3] / img.h];
  const a = n(box), r = n(s1Box);
  const rms = Math.sqrt(a.reduce((s, v, i) => s + (v - r[i]) ** 2, 0) / 4);
  const rygg = medel(img, [box[0], box[1], box[2], box[1] + Math.round((box[3] - box[1]) * 0.4)], { minAlpha: 200 });
  return { geometriRms: r3(rms), alfaBox: box, ryggFarg: rygg.map(Math.round), deltaEKlad: r1(deltaE(rygg, kladfarg)), deltaEHar: r1(deltaE(rygg, harfarg)), minDeltaE: r1(Math.min(deltaE(rygg, kladfarg), deltaE(rygg, harfarg))) };
}
export function valjStol(rows, { rmsMax = 0.12 } = {}) {
  const ok = rows.filter(r => r.gronaOpakaPx === 0 && r.geometriRms <= rmsMax);
  const pool = [...(ok.length ? ok : rows)].sort((a, b) => b.minDeltaE - a.minDeltaE);
  return { vald: pool[0].kandidat, regel: `0 gröna opaka pixlar och geometri-RMS ≤ ${rmsMax} mot S1; högst minsta ΔE mot plagg och hår vinner${ok.length ? '' : ' (ingen klarade kraven; bästa ΔE valdes ändå)'}`, kravOk: ok.length > 0 };
}

export async function stol(ctx, { plan }) {
  const L = layout(ctx), ind = plan.indata, t = plan.tolkning, steg = plan.steg.find(s => s.id === 'stol');
  const farger = { harfarg: ctx.farger?.harfarg ?? t.dealer.harfarg, kladfarg: ctx.farger?.kladfarg ?? t.dealer.kladfarg };
  const mat = join(ctx.roots.nyDealer, 'material');
  const siluett = join(mat, '38-nordisk-stol', 'skript', 's1-siluett-gra-pa-gront.png');
  const s1 = join(mat, '31-stolskandidater', 'S1-stol-alfa.png');
  const s1Box = alfaMask(await decode(ctx, s1)).box;
  await ensureDir(L.stol);
  const kandidater = [];
  if (ind.stolFil) kandidater.push({ kandidat: 'fil', ra: null, alfa: await copyInto(ind.stolFil, join(L.stol, 'kandidat-fil-alfa.png')) });
  else {
    const silRef = await ref(ctx, siluett);
    for (const [i, j] of steg.jobb.entries()) {
      await planeraStudiojobb(ctx, { id: j.id, steg: 'stol', credits: j.ovre, text: `stol ${j.id}`,
        input: { recipe: 'chair-image', model: 'gen4_image', ratio: '1080:1440', seed: 9400 + i, fields: { prompt: stolPrompt({ ...t.stol, en: t.stol.en }), keyColor: '#00FF00' }, references: { chair: [silRef] } } });
    }
    if (!ctx.send) { ctx.log('stol: planerad (inget skickat). Kör med --send.'); return setStep(ctx, 'stol', { status: 'planerad' }); }
    for (const j of steg.jobb) {
      const s = await korStudiojobb(ctx, j.id);
      const raw = join(L.jobb, j.id, 'output.png');   // Runways råbild på grönt (studions maskning används inte, se 38-nordisk-stol)
      if (s.status !== 'done' || !existsSync(raw)) { ctx.log(`stol: ${j.id} ${s.status}`); continue; }
      const c = j.id.split('-').pop();
      kandidater.push({ kandidat: c, jobb: j.id, ra: raw, alfa: join(L.stol, `kandidat-${c}-alfa.png`) });
    }
  }
  const rows = [];
  for (const k of kandidater) {
    let fri = { gronaOpakaPx: 0, speglad: false };
    if (k.ra) fri = lastJson((await run(ctx.tools.python, ['-I', PY, k.ra, k.alfa])).stdout);
    rows.push({ kandidat: k.kandidat, jobb: k.jobb ?? null, fil: k.alfa, gronaOpakaPx: fri.gronaOpakaPx, speglad: fri.speglad, ...(await matStol(ctx, k.alfa, s1Box, farger)) });
  }
  if (!rows.length) return setStep(ctx, 'stol', { status: 'väntar' });
  const val = ctx.val?.stol ? { vald: ctx.val.stol, regel: 'tvingat med --val' } : valjStol(rows);
  const vald = rows.find(r => r.kandidat === val.vald);
  if (!vald) throw new Error(`stol: kandidaten ${val.vald} finns inte`);
  const out = await copyInto(vald.fil, join(L.stol, 'stol-alfa.png'));
  const { manifest } = await skrivV3(ctx, { kind: 'chair', file: out, recipeId: 'chair-image' });
  await writeJson(join(L.stol, 'val.json'), { farger, s1Box, matt: rows, ...val, assetVersion: manifest.assetVersion, at: new Date().toISOString() });
  ctx.log(`stol: vald ${val.vald} (${val.regel})`);
  return setStep(ctx, 'stol', { status: 'klar', vald: val.vald, sha256: manifest.sha256 });
}
