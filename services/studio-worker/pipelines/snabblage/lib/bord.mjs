// Steg 3: bordet. Filmbankens Standardbord ur registret (packages/presentation/contracts/filmed-profiles/registry.mjs,
// registeredTableStandard för standardbanken), aldrig ett eget bord och aldrig Runway. Registret pekar ut bordets bild med
// exakt sha256; hur bilden placeras för banken står i bildens eget V3-manifest (placements, tablePlacementFor), som
// steget placering läser. Bilden och manifestet hämtas ur materialbanken (roots.material, snabblage-material i Blob):
// den fil vars bytes har standardens sha256 och som har ett manifest med en placering för banken. Bordsstandarden är ett
// bord (Jakob 7 nov 2026: bord A, inga alternativ; registret och validateTableStandard nekar alternativ). --bord-fil
// (indata.bordFil) pekar ut samma bild direkt och prövas med samma krav. Saknas bilden stannar steget (gratis) med besked
// om vilken fil som ska läggas i materialbanken.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FILMBANKER, filmbankAv } from './kostnad.mjs';
import { copyInto, layout, readJson, setStep, sha256File, writeJson } from './util.mjs';

/** PAOW-bankens profil-id (registrets INHERITED_FILM_BANK_ID, fryst): förvalet för en plan utan filmbank. */
export const FILMBANK = FILMBANKER.paow.profil;
/**
 * Kedjans banks profil-id (planens indata filmbank): banken vars placering stegen bord och placering läser ur
 * Standardbordets V3-manifest. Standard 2 har samma bord A, men manifestet måste ha en placering uppmätt för just den banken.
 */
export const filmbankProfil = plan => FILMBANKER[filmbankAv(plan?.indata).bank].profil;

/** Bildfiler under dir (högst fyra nivåer), som [sökväg]. */
function bilder(dir, djup = 4) {
  if (!dir || !existsSync(dir) || djup < 0) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? bilder(join(dir, entry.name), djup - 1)
    : /\.(png|webp)$/i.test(entry.name) ? [join(dir, entry.name)] : []));
}

/** Registrets standard för banken: [{sha256, label}] (ett bord), eller []. */
export async function standardbord(ctx, bank = FILMBANK) {
  const { registeredTableStandard } = await import(pathToFileURL(join(ctx.roots.repo, 'packages', 'presentation', 'contracts', 'filmed-profiles', 'registry.mjs')).href);
  const s = registeredTableStandard(bank);
  return s ? [{ sha256: s.tableSha256, label: s.label }] : [];
}

/** Bilden och manifestet för en rad: filen med exakt de bytes och ett manifest med placering för banken, eller null. */
async function hitta(ctx, rad, filer, bank) {
  const { tablePlacementFor, validateMediaStandardV3 } = await import(pathToFileURL(join(ctx.roots.repo, 'packages', 'presentation', 'contracts', 'media-standard-v3.mjs')).href);
  for (const fil of filer) {
    if (!existsSync(`${fil}.v3.json`)) continue;
    let manifest;
    try { manifest = validateMediaStandardV3(await readJson(`${fil}.v3.json`)); } catch { continue; }
    if (manifest.kind !== 'table' || manifest.sha256 !== rad.sha256 || !tablePlacementFor(manifest, bank) || sha256File(fil) !== rad.sha256) continue;
    return { fil, manifest };
  }
  return null;
}

export async function bord(ctx, { plan }) {
  const L = layout(ctx), ind = plan.indata, FILMBANK = filmbankProfil(plan);
  const rader = await standardbord(ctx, FILMBANK);
  if (!rader.length) throw new Error(`bord: filmbanken ${FILMBANK} har inget Standardbord i registret`);
  let val = null;
  if (ind.bordFil) {
    if (!existsSync(ind.bordFil)) throw new Error(`bord: ${ind.bordFil} finns inte`);
    const sha = sha256File(ind.bordFil), rad = rader.find(row => row.sha256 === sha);
    if (!rad) throw new Error(`bord: --bord-fil ${ind.bordFil} är inte filmbankens Standardbord (sha256 ${sha.slice(0, 12)})`);
    val = await hitta(ctx, rad, [ind.bordFil], FILMBANK);
    if (!val) throw new Error(`bord: --bord-fil ${ind.bordFil} saknar ett V3-manifest (<fil>.v3.json) med placering för ${FILMBANK}`);
    val.rad = rad;
  } else {
    const filer = bilder(ctx.roots.material);
    const rad = rader[0];
    const hit = await hitta(ctx, rad, filer, FILMBANK);
    if (hit) val = { ...hit, rad };
  }
  if (!val) {
    const note = `Standardbordet "${rader[0].label}" (sha256 ${rader[0].sha256.slice(0, 12)}) finns inte i materialbanken med ett V3-manifest som har placering för ${FILMBANK}. Lägg bilden och <bild>.v3.json i snabblage-material, eller ange --bord-fil.`;
    ctx.log(`bord: ${note}`);
    return setStep(ctx, 'bord', { status: 'stoppad', note });
  }
  const out = await copyInto(val.fil, join(L.bord, 'bord.png'));
  await writeJson(`${out}.v3.json`, val.manifest);
  await writeJson(join(L.bord, 'val.json'), { kalla: val.fil, standard: val.rad, sha256: val.manifest.sha256, assetVersion: val.manifest.assetVersion, filmBank: FILMBANK,
    geometri: 'bildens V3-manifest (placements för filmbanken); steget placering läser placeringen därifrån' });
  ctx.log(`bord: ${val.rad.label} (${val.manifest.assetVersion})`);
  return setStep(ctx, 'bord', { status: 'klar', sha256: val.manifest.sha256, kalla: val.fil, standard: val.rad.label });
}
