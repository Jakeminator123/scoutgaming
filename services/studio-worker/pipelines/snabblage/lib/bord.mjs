// Steg 3: bordet. Alltid bord-3d-v2:s geometri (Meshy-modellen i three.js, PAOW-landningarna 0,00 px), aldrig Runway.
// En stil som exakt motsvarar en redan renderad kandidat i material/37-nordiskt-bord (N1–N6, N2R) återanvänds direkt.
// En ny stil kräver omrendering med 37-mappens kedja (nordic_tasks.py → shoot2.mjs → nordic_final.py), som i dag har
// Windows-sökvägar och Jakobs GLB på skrivbordet: steget stannar då med stilen färdig att klistra in (03-bord/stil.json)
// och närmaste färdiga kandidat. --bord-fil <png> tar ett redan renderat bord (1920×1080 RGBA, bord-3d-v2-geometrin).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BORD_37 } from './beskrivning.mjs';
import { deltaE } from './matning.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, layout, readJson, setStep, sha256File, writeJson } from './util.mjs';

const RGB_37 = {   // nordic_tasks.py CANDS: trä och filt (sRGB-mål)
  N1: { tra: [200, 160, 112], filt: [178, 166, 142] }, N2: { tra: [214, 194, 162], filt: [128, 146, 118] }, N2R: { tra: [214, 194, 162], filt: [128, 146, 118] },
  N3: { tra: [226, 206, 174], filt: [160, 158, 150] }, N4: { tra: [198, 158, 110], filt: [178, 130, 88] }, N5: { tra: [200, 160, 112], filt: [104, 124, 92] },
  N6: { tra: [228, 216, 198], filt: [150, 140, 128] },
};

export async function bord(ctx, { plan }) {
  const L = layout(ctx), stil = plan.tolkning.bord, ind = plan.indata;
  const mat37 = join(ctx.roots.nyDealer, 'material', '37-nordiskt-bord');
  let src, kalla;
  if (ind.bordFil) { src = ind.bordFil; kalla = `--bord-fil ${ind.bordFil}`; }
  else if (stil.ateranvand) { src = join(mat37, `${stil.ateranvand}-bord.png`); kalla = `material/37-nordiskt-bord/${stil.ateranvand}-bord.png`; }
  else {
    const nara = Object.entries(RGB_37).filter(([id]) => (BORD_37[id].back === stil.back))
      .map(([id, c]) => ({ id, avstand: Math.round(deltaE(c.tra, stil.traRgb) + deltaE(c.filt, stil.filtRgb)) })).sort((a, b) => a.avstand - b.avstand);
    const cands = { name: `${stil.tra} och ${stil.filt}`, wood: stil.traRgb, leather: [186, 148, 108], felt: stil.filtRgb, surface: stil.yta, frame: 0xF4EEDC, chips: stil.back === 'list' ? [] : [0xEFEAE0, 0xD8C8A8, 0x8C9A80, 0xB97A55, 0x6E6A64], ...(stil.back === 'list' ? { back: 'rail' } : {}) };
    await writeJson(join(L.bord, 'stil.json'), { note: 'Ny bordsstil: lägg posten i CANDS i material/37-nordiskt-bord/skript/nordic_tasks.py och kör kedjan i 37-nordiskt-bord/README.md ("Material och metod"), eller ange närmaste färdiga kandidat med --bord-fil.', CANDS: { SNABB: cands }, narmast: nara });
    ctx.log(`bord: stilen ${stil.tra}/${stil.filt}/${stil.back} finns inte renderad. Närmast: ${nara.slice(0, 2).map(n => `${n.id} (ΔE ${n.avstand})`).join(', ')}. Se 03-bord/stil.json.`);
    return setStep(ctx, 'bord', { status: 'stoppad', note: 'ny stil kräver omrendering (03-bord/stil.json) eller --bord-fil', narmast: nara[0] });
  }
  if (!existsSync(src)) throw new Error(`bord: ${src} finns inte`);
  const out = await copyInto(src, join(L.bord, 'bord.png'));
  const sha = sha256File(out);
  const v3src = `${src}.v3.json`;
  let manifest;
  if (existsSync(v3src) && (await readJson(v3src)).sha256 === sha) { manifest = await readJson(v3src); await writeJson(`${out}.v3.json`, manifest); }
  else manifest = (await skrivV3(ctx, { kind: 'table', file: out, recipeId: 'three-render-table', assetVersion: `bord-3d-${sha.slice(0, 12)}` })).manifest;
  if (stil.ateranvand && existsSync(join(mat37, `${stil.ateranvand}-matt.json`))) await copyInto(join(mat37, `${stil.ateranvand}-matt.json`), join(L.bord, 'matt.json'));
  await writeJson(join(L.bord, 'val.json'), { kalla, stil, sha256: sha, assetVersion: manifest.assetVersion, geometri: 'bord-3d-v2 (contactFraction 0,384375, dator {1,0,0}, mobil {3,160494,0,0})' });
  ctx.log(`bord: ${kalla}`);
  return setStep(ctx, 'bord', { status: 'klar', sha256: sha, kalla, preset: stil.ateranvand ?? null });
}
