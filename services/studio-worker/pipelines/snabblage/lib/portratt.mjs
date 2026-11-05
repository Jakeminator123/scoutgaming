// Steg 1: porträtt som identitetsreferens när foto saknas (gen4_image 1080:1440, ingen referens). Med --foto används
// fotot direkt. Auto-val: ren bakgrund, centrerad person och plaggfärg mot beskrivningen. Dealerns uppmätta färger
// (hår, plagg) sparas och används av auto-valen i steg 2 och 4.
import { join } from 'node:path';
import { portrattPrompt } from './beskrivning.mjs';
import { decode, deltaE, medel } from './matning.mjs';
import { hamtaJobb, jobbStatus, planeraJobb, skickaJobb } from './jobb.mjs';
import { copyInto, layout, r1, r2, setStep, sha256File, writeJson } from './util.mjs';

/** Mätning på 270×360: kantens luma-spridning (ren bakgrund), personens ruta och färger i hår- och plaggregion. */
export async function matPortratt(ctx, file, { kladfarg }) {
  const img = await decode(ctx, file, { width: 270, height: 360 });
  const border = [];
  for (let y = 0; y < 360; y += 2) for (let x = 0; x < 270; x += 2) if (x < 16 || x >= 254 || y < 16) { const p = img.at(x, y); border.push(0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]); }
  const mean = border.reduce((a, b) => a + b, 0) / border.length, sd = Math.sqrt(border.reduce((a, b) => a + (b - mean) ** 2, 0) / border.length);
  const bg = medel(img, [0, 0, 16, 120]);
  // Personen = pixlar som skiljer sig tydligt från kantens färg.
  let x0 = 270, x1 = 0, y0 = 360;
  for (let y = 0; y < 360; y++) for (let x = 0; x < 270; x++) { const p = img.at(x, y); if (Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); } }
  const harRegion = [Math.round((x0 + x1) / 2) - 25, y0 + 2, Math.round((x0 + x1) / 2) + 25, y0 + 22];
  const har = medel(img, harRegion, { step: 1 }), plagg = medel(img, [95, 320, 175, 358], { step: 1 });
  return { fil: file, sha256: sha256File(file), kantSpridning: r1(sd), personBredd: r2((x1 - x0) / 270), personMitt: r2((x0 + x1) / 2 / 270), harfarg: har.map(Math.round), plaggfarg: plagg.map(Math.round), plaggDeltaE: r1(deltaE(plagg, kladfarg)) };
}
export function valjPortratt(rows) {
  const poang = r => r.plaggDeltaE + 2 * Math.max(0, r.kantSpridning - 8) + 100 * Math.max(0, Math.abs(r.personMitt - 0.5) - 0.08) + 100 * Math.max(0, 0.35 - r.personBredd);
  const sorted = rows.map(r => ({ ...r, poang: r1(poang(r)) })).sort((a, b) => a.poang - b.poang);
  return { vald: sorted[0].kandidat, rader: sorted, regel: 'lägst poäng = plaggets ΔE mot beskrivningen + straff för brusig kant (> 8), person utanför mitten (> 8 %) och för liten person (< 35 % av bredden)' };
}

export async function portratt(ctx, { plan }) {
  const L = layout(ctx), ind = plan.indata, steg = plan.steg.find(s => s.id === 'portratt');
  if (ind.foto) {
    const ext = ind.foto.toLowerCase().endsWith('.png') ? '.png' : '.jpg';
    const out = await copyInto(ind.foto, join(L.portratt, `portratt${ext}`));
    if (ind.fotoSha256 && sha256File(out) !== ind.fotoSha256) throw new Error('fotot har ändrats sedan planen (sha256); kör --plan igen');
    const m = await matPortratt(ctx, out, { kladfarg: plan.tolkning.dealer.kladfarg });
    await writeJson(join(L.portratt, 'val.json'), { vald: 'foto', matt: [m], farger: { harfarg: m.harfarg, kladfarg: m.plaggfarg } });
    return setStep(ctx, 'portratt', { status: 'klar', fil: out, sha256: m.sha256, farger: { harfarg: m.harfarg, kladfarg: m.plaggfarg } });
  }
  for (const [i, j] of steg.jobb.entries()) {
    await planeraJobb(ctx, { id: j.id, steg: 'portratt', endpoint: '/v1/text_to_image', model: 'gen4_image', credits: { ovre: j.ovre, forvantat: j.forvantat }, text: j.vad,
      body: { model: 'gen4_image', promptText: portrattPrompt(plan.tolkning.dealer.en), ratio: '1080:1440', seed: 7097 + i } });
  }
  if (!ctx.send) { ctx.log('portratt: planerad (inget skickat). Kör med --send.'); return setStep(ctx, 'portratt', { status: 'planerad' }); }
  const rows = [];
  for (const j of steg.jobb) {
    let s = await jobbStatus(ctx, j.id);
    if (s.status === 'planned') s = await skickaJobb(ctx, j.id);
    if (['submitted', 'sending'].includes(s.status) && s.taskId) s = await hamtaJobb(ctx, j.id);
    if (s.status !== 'done') { ctx.log(`portratt: ${j.id} ${s.status}`); continue; }
    const c = j.id.split('-').pop();
    const fil = await copyInto(s.output, join(L.portratt, `kandidat-${c}.png`));
    rows.push({ kandidat: c, ...(await matPortratt(ctx, fil, { kladfarg: plan.tolkning.dealer.kladfarg })) });
  }
  if (!rows.length) return setStep(ctx, 'portratt', { status: 'väntar' });
  const val = ctx.val?.portratt ? { vald: ctx.val.portratt, rader: rows, regel: 'tvingat med --val' } : valjPortratt(rows);
  const vald = rows.find(r => r.kandidat === val.vald);
  const out = await copyInto(vald.fil, join(L.portratt, 'portratt.png'));
  const farger = { harfarg: vald.harfarg, kladfarg: vald.plaggfarg };
  await writeJson(join(L.portratt, 'val.json'), { ...val, farger, at: new Date().toISOString() });
  ctx.log(`portratt: vald ${val.vald} (${val.regel})`);
  return setStep(ctx, 'portratt', { status: 'klar', fil: out, sha256: vald.sha256, vald: val.vald, farger });
}
