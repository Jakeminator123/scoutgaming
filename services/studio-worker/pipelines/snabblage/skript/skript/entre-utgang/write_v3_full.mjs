// Agent AG: V3-manifest för helscensklippen (kind dealer-video, opak 1920x1080, utan ljud) och för bord-3d-v2.
//   node write_v3_full.mjs video <klipp.mp4> <källans sha256> [recipeId, förval studio-scene-composite]
//   node write_v3_full.mjs table <bord.png> <ut/manifest.v3.json> <assetVersion>
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Linux (studio-workern): videostudions lib ur SNABBLAGE_STUDIO_APP och ffprobe ur FFPROBE eller PATH,
// i stället för den fasta worktree-sökvägen och studio.local.json.
const APP = process.env.SNABBLAGE_STUDIO_APP;
if (!APP) throw new Error('SNABBLAGE_STUDIO_APP saknas (videostudions mapp)');
const { buildManifestV3, checkManifestV3 } = await import(pathToFileURL(`${APP}/lib/v3/manifest.mjs`).href);
const { measureFile } = await import(pathToFileURL(`${APP}/lib/v3/measure.mjs`).href);
const tools = { ffprobe: process.env.FFPROBE || 'ffprobe' };
const [mode, file, a, b] = process.argv.slice(2);
const RECIPE = mode === 'video' && b ? b : 'studio-scene-composite';
const { measured } = await measureFile(file, { ffprobe: tools.ffprobe });
let manifest, out, check;
if (mode === 'video') {
  manifest = buildManifestV3({ kind: 'dealer-video', measured, assetVersion: `scene-transition-${measured.sha256.slice(0, 12)}`,
    provenance: { recipeId: RECIPE, recipeVersion: 1, sourceSha256: a } });
  check = checkManifestV3(manifest, measured, { requireSilent: true });
  out = `${file}.v3.json`;
} else {
  manifest = buildManifestV3({ kind: 'table', measured, assetVersion: b, provenance: { recipeId: 'three-render-table', recipeVersion: 1 } });
  check = checkManifestV3(manifest, measured, {});
  out = a;
}
writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ out, size: [measured.width, measured.height], video: measured.video ?? null, status: check.status, checks: check.checks.map(c => `${c.id ?? c.name}:${c.status}`) }));
