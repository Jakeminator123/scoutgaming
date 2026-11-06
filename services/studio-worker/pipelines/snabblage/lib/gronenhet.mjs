// Grön enhet: dealerklippens förarbete före spelets nyckel (provet scoutgaming-recovery/2026-11-06/gron-enhet, Jakob
// 6 nov 2026). Löst grönt som hänger ihop med skärmen eller bordet görs om till klippets exakta nyckelgröna (variant A,
// men bara inom 6 px från det spelets nyckel redan tar bort helt, så att grönskuggade ärmar och mörkgröna kort inte äts),
// och allt annat som ligger mer än 3 px från skärmen får högst 0,02 grönt överskott (skyddet P). Det tar bort den mörka
// kontaktskuggan runt händer och manschetter och dess flimmer, rensar hårtopparna och gör grönaktiga detaljer inne i
// dealern (clownens tänder) hela i spelets oförändrade skuggning. Relingens mätkolumner lämnas orörda, så att relingens rad
// mäts som förut (klippkontrollen, inramningen och passningen).
// Gratis: ffmpeg och pixelräkning i py/gron_enhet.py, omkodat som kedjans övriga klipp (samma rutantal, 24 fps, H.264
// yuv420p crf 16, -bf 0, utan ljud). Spärrar per ruta (se skriptet): slår en till lämnas klippet oförändrat med en loggrad.
// Bara för nya dealers: steget dealer förarbetar blocken före split (och därmed VILA, REDO och fabrikens klipp) och sedan
// vilans och gestens kandidater; omgor förarbetar nya klipp bara för en dealer vars block är förarbetade.
// Leveransen: <dealer>/gron-enhet.json listar varje förarbetat klipp på sha256, och klippkartan får forarbetad: true per
// klipp (paket.mjs). Flaggan är en upplysning (vilka bytes som är förarbetade); spelet styrs inte av den.
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probe } from './matning.mjs';
import { copyInto, lastJson, layout, readJson, run, sha256File, writeJson } from './util.mjs';

export const GRON_ENHET_VERSION = 1;
export const GRON_ENHET_PY = fileURLToPath(new URL('./py/gron_enhet.py', import.meta.url));
export const GRON_ENHET_REGEL = 'löst grönt (g − max(r,b) > 0,04, g > 0,06) i komponenter som hänger ihop med skärmen eller bordet (minst 3000 px och dominans > 0,4, eller dominans > 0,5) '
  + 'blir klippets nyckelgröna inom 6 px från det spelets nyckel redan tar bort helt; allt annat mer än 3 px från skärmen får högst 0,02 grönt överskott (skyddet); '
  + 'relingens mätkolumner orörda. Spärrar: ingen omfärgad pixel mer än 8 px innanför dealerns kontur, och skyddet ändrar högst 20 000 px per ruta mer än 0,05; annars oförändrat klipp';

/**
 * Förarbetar ett klipp på plats. original: sökväg där det oförändrade klippet sparas (bara första gången). tidigare: en
 * tidigare rad för samma fil; är filen redan förarbetad med samma version görs inget. Svarar raden { fil, status
 * (forarbetad | oforandrad), orsak?, sha256, rutor, ms, msPerRuta, nyckel, skydd, … }. Ett fel i skriptet ger oförändrat
 * klipp (aldrig ett stopp i kedjan).
 */
export async function gronEnhet(ctx, fil, { skydd = true, original = null, tidigare = null } = {}) {
  if (tidigare?.status === 'forarbetad' && tidigare.version === GRON_ENHET_VERSION && tidigare.sha256 === sha256File(fil)) return tidigare;
  const info = await probe(ctx, fil);
  const tmp = `${fil}.gron.mp4`;
  const args = ['-I', GRON_ENHET_PY, ctx.tools.ffmpeg, fil, tmp, '--storlek', `${info.width}x${info.height}`, '--fps', String(Math.round(info.fps ?? 24)), '--rutor', String(info.frames ?? 0), ...(skydd ? [] : ['--utan-skydd'])];
  let rad;
  try {
    const r = await run(ctx.tools.python, args, { allowFail: true, env: { PYTHONIOENCODING: 'utf-8' } });
    rad = lastJson(r.stdout) ?? { status: 'oforandrad', orsak: `skriptet svarade inte (kod ${r.code}): ${r.stderr.slice(-300)}` };
  } catch (error) { rad = { status: 'oforandrad', orsak: `skriptet gick inte att starta: ${String(error?.message ?? error).slice(0, 200)}` }; }
  if (rad.status === 'forarbetad' && existsSync(tmp)) {
    if (original && !existsSync(original)) await copyInto(fil, original);
    await rename(tmp, fil);
  } else {
    if (existsSync(tmp)) await rm(tmp, { force: true });
    if (rad.status === 'forarbetad') rad = { ...rad, status: 'oforandrad', orsak: 'skriptet skrev ingen fil' };
    ctx.log(`dealer: grön enhet lämnar ${basename(fil)} oförändrat: ${rad.orsak}`);
  }
  return { fil: basename(fil), ...rad, version: GRON_ENHET_VERSION, sha256: sha256File(fil) };
}

/** Dealerns förarbete ur delsteg.json: { skydd } när blocken är förarbetade (en ny dealer), annars null. */
export const gronLage = delsteg => (delsteg?.efterarbete?.gronEnhet?.forarbetade?.length ? { skydd: delsteg.efterarbete.gronEnhet.skydd !== false } : null);

/** Leveransens förteckning (<dealer>/gron-enhet.json): klipp på sha256. Raderna läggs till; gamla bytes står kvar ofarligt. */
export async function noteraGronEnhet(ctx, rader, { skydd } = {}) {
  const f = join(layout(ctx).dealer, 'gron-enhet.json');
  const doc = await readJson(f, { schemaVersion: 1, version: GRON_ENHET_VERSION, regel: GRON_ENHET_REGEL, klipp: {} });
  if (skydd !== undefined) doc.skydd = skydd;
  for (const r of rader) if (r?.sha256) doc.klipp[r.sha256] = { fil: r.fil, status: r.status, ...(r.orsak ? { orsak: r.orsak } : {}) };
  await writeJson(f, doc);
  return doc;
}

/** Klippkartan: forarbetad: true på klipp och slotrader vars sha256 är förarbetad, och en sammanfattning. Ändrar k på plats. */
export function markeraForarbetade(k, doc) {
  if (!doc?.klipp) return k;
  const klar = sha => doc.klipp[sha]?.status === 'forarbetad';
  for (const c of k.clips ?? []) if (c.sha256) c.forarbetad = klar(c.sha256);
  for (const rows of Object.values(k.bySlot ?? {})) for (const r of rows) if (r.sha256) r.forarbetad = klar(r.sha256);
  k.forarbete = { gronEnhet: { version: doc.version, skydd: doc.skydd !== false, regel: doc.regel,
    note: 'Upplysning: klipp med forarbetad: true har gått genom grön enhet i snabbkedjan (studio-worker lib/gronenhet.mjs). Spelets skuggning styrs inte av flaggan.' } };
  return k;
}
