// Snabbjobbets leverans (steget klippkarta i kinds/snabb.mjs): det som importen till Admin läser, utan scenens
// material. Vilka filer det är avgör importens egen kravlista (snabbLeveransFiles i
// apps/studio/lib/dealers/snabb-import-plan.mjs, samma källa som importen planerar med): klippkarta.json, vila.json,
// admin_export/filmed_profile.json och dealer_manifest.json, varje klipp som klippkartan pekar ut (admin_export/klipp,
// <folder>/, gesten och talfacken i gest/), vila.json-rader utanför klippkartan (vila/<fil>) och V3-manifesten.
// Leveransen prövas sedan med importens planSnabbImport innan den laddas upp, så kedjan når aldrig importsteget med en
// leverans som importen skulle neka. Workern laddar upp JSON-filerna med fasta namn och klippen som <sha256>.mp4.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { planSnabbImport, snabbLeveransFiles } from '../../../../../apps/studio/lib/dealers/snabb-import-plan.mjs';
import { layout, sha256File } from './util.mjs';
import { ramForRest, ramIdentitetSkal } from './inramning.mjs';

export const LEVERANS_SCHEMA = 'snabb-leverans/1';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
/**
 * {schema, namn, json:[{rel, path, artifact}], klipp:[{rel, path, sha256, size, artifact, v3?, v3Artifact?}]} för
 * klippkartan kk, prövad med importens plan för dealern {id, label}. Kastar med importens problem när något fattas.
 */
export function leveransFiler(ctx, kk, { label = ctx.namn } = {}) {
  const L = layout(ctx);
  const vilaPath = join(L.dealer, 'vila.json');
  const vila = existsSync(vilaPath) ? readJson(vilaPath) : null;
  const wanted = snabbLeveransFiles(kk, vila);
  const json = [];
  for (const row of wanted.json) {
    const path = join(L.dealer, ...row.rel.split('/'));
    if (existsSync(path)) json.push({ rel: row.rel, path, artifact: row.artifact });
    else if (row.required) throw new Error(`leverans: ${row.rel} saknas`);
  }
  const klipp = [];
  for (const row of wanted.clips) {
    const path = join(L.dealer, ...row.rel.split('/'));
    if (!existsSync(path)) throw new Error(`leverans: klippet ${row.rel} saknas`);
    const sha256 = sha256File(path), size = statSync(path).size;
    // Klippkartans v3Manifest krävs; annars följer <klipp>.v3.json med när den finns.
    const v3 = row.v3 ? join(L.dealer, ...row.v3.split('/')) : existsSync(`${path}.v3.json`) ? `${path}.v3.json` : null;
    if (row.v3 && !existsSync(v3)) throw new Error(`leverans: V3-manifestet ${row.v3} saknas`);
    klipp.push({ rel: row.rel, path, sha256, size, artifact: `${sha256}.mp4`, ...(v3 ? { v3, v3Artifact: `${sha256}.v3.json` } : {}) });
  }
  const leverans = { schema: LEVERANS_SCHEMA, namn: ctx.namn, prov: false, json: json.map(({ rel, artifact }) => ({ rel, artifact })),
    klipp: klipp.map(({ rel, sha256, size, artifact, v3Artifact }) => ({ rel, sha256, size, artifact, ...(v3Artifact ? { v3: v3Artifact } : {}) })) };
  // Samma prövning som importen gör i Admin: nekar den här, nekar den där.
  const byRel = new Map(json.map(row => [row.rel, readJson(row.path)]));
  try {
    planSnabbImport({ dealer: { id: ctx.adminId ?? ctx.namn, label }, leverans, klippkarta: byRel.get('klippkarta.json') ?? kk, vila: byRel.get('vila.json') ?? null,
      filmedProfile: byRel.get('admin_export/filmed_profile.json'), dealerManifest: byRel.get('dealer_manifest.json') ?? null });
  } catch (error) {
    throw new Error(`leverans: importen skulle neka leveransen: ${error?.detail ?? error?.message ?? error}`);
  }
  return { schema: LEVERANS_SCHEMA, namn: ctx.namn, json, klipp };
}

/**
 * Dealerns ram för leveransen: grundloopens lodräta rest mot filmbanken (delsteg.json grundloop, skriven av stegen dealer
 * och omgor) som en passning {s, tx, ty}. Bara när mätningen gäller exakt den grundloop som levereras; annars identitet.
 * Identitet också när VILA eller referensbilden klarade spärren (ramIdentitetSkal): grundloopen är låst mot VILA, så en
 * rest är då ett mätfel, och en ram efter den skulle flytta hela dealern och varje klipp utan passning.
 * Passningen mäts sedan i ramen (passning.mjs), så grundloopen och varje klipp hamnar på filmbankens bordskant.
 */
export async function leveransRam(ctx) {
  const L = layout(ctx), fil = join(L.dealer, 'vila', `${ctx.namn}_vila_andning_01.mp4`);
  const path = join(L.dealerSteg, 'delsteg.json');
  const delsteg = existsSync(path) ? readJson(path) : null, g = delsteg?.grundloop ?? null;
  if (!g || !existsSync(fil) || g.sha256 !== sha256File(fil)) return { s: 1, tx: 0, ty: 0, rest: null };
  const identitet = g.ramIdentitet || ramIdentitetSkal(delsteg, g.vilaInramning ?? null);
  return identitet ? { s: 1, tx: 0, ty: 0, rest: g.rest, identitet } : { ...ramForRest(g.rest), rest: g.rest };
}
