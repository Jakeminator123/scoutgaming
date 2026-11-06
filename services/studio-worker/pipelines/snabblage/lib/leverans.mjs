// Snabbjobbets leverans (steget klippkarta i kinds/snabb.mjs): det som importen till Admin läser, utan scenens
// material. Samma filer som robot-import.mjs läser i dealerns del (dealers, clips, timing, bindings, fit):
// klippkarta.json, vila.json, admin_export/filmed_profile.json och dealer_manifest.json, och varje klipp som
// klippkartan pekar ut (admin_export/klipp/<fil>, <folder>/<fil> och gesten gest/<fil>) med sin <fil>.v3.json.
// Workern laddar upp dem i jobbets mapp: JSON-filerna med fasta namn och klippen som <sha256>.mp4.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { layout, sha256File } from './util.mjs';

export const LEVERANS_SCHEMA = 'snabb-leverans/1';
/** JSON-filerna: relativ sökväg i dealerns mapp → namn i jobbets mapp. */
export const LEVERANS_JSON = Object.freeze({
  'klippkarta.json': 'klippkarta.json', 'vila.json': 'vila.json', 'admin_export/filmed_profile.json': 'filmed-profile.json', 'dealer_manifest.json': 'dealer-manifest.json',
});

/** {schema, namn, json:[{rel, path, artifact}], klipp:[{rel, path, sha256, size, artifact, v3?}]} för klippkartan kk. */
export function leveransFiler(ctx, kk) {
  const L = layout(ctx);
  const json = Object.entries(LEVERANS_JSON).filter(([rel]) => existsSync(join(L.dealer, rel))).map(([rel, artifact]) => ({ rel, path: join(L.dealer, rel), artifact }));
  for (const required of ['klippkarta.json', 'admin_export/filmed_profile.json']) if (!json.some(row => row.rel === required)) throw new Error(`leverans: ${required} saknas`);
  const rels = new Set();
  for (const clip of kk.clips ?? []) rels.add(clip.folder ? `${clip.folder}/${clip.file}` : `admin_export/klipp/${clip.file}`);
  if (kk.gesture?.file) rels.add(`gest/${kk.gesture.file}`);
  for (const slot of kk.speechSlots ?? []) if (slot?.file) rels.add(String(slot.file).includes('/') ? slot.file : `gest/${slot.file}`);
  const klipp = [];
  for (const rel of [...rels].sort()) {
    const path = join(L.dealer, ...rel.split('/'));
    if (!existsSync(path)) throw new Error(`leverans: klippet ${rel} saknas`);
    const sha256 = sha256File(path), size = statSync(path).size, v3 = existsSync(`${path}.v3.json`) ? `${path}.v3.json` : null;
    klipp.push({ rel, path, sha256, size, artifact: `${sha256}.mp4`, ...(v3 ? { v3, v3Artifact: `${sha256}.v3.json` } : {}) });
  }
  return { schema: LEVERANS_SCHEMA, namn: ctx.namn, json, klipp };
}
