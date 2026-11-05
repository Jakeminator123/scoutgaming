// V3-manifest (<fil>.v3.json) med videostudions egen kod (lib/v3/manifest.mjs + measure.mjs, produktens kontrakt
// media-standard-v3.mjs). Samma som robot/skript/write_v3.mjs, 38-nordisk-stol/skript/v3.mjs och entre-utgang/write_v3_full.mjs.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeJson } from './util.mjs';

async function mods(ctx) {
  const app = ctx.roots.studioApp;
  const m = await import(pathToFileURL(join(app, 'lib', 'v3', 'manifest.mjs')).href);
  const s = await import(pathToFileURL(join(app, 'lib', 'v3', 'measure.mjs')).href);
  return { ...m, ...s };
}

/** Skriver <file>.v3.json och returnerar { manifest, check }. Kastar om kontrollen har ett "failed". */
export async function skrivV3(ctx, { kind, file, assetVersion, recipeId, sourceSha256 = null, binding = {}, requireSilent = false }) {
  const { buildManifestV3, checkManifestV3, measureFile } = await mods(ctx);
  const { measured } = await measureFile(file, { ffprobe: ctx.tools.ffprobe });
  const manifest = buildManifestV3({ kind, measured, assetVersion: assetVersion ?? `${recipeId}-${measured.sha256.slice(0, 12)}`, binding,
    provenance: { recipeId, recipeVersion: 1, ...(sourceSha256 ? { sourceSha256 } : {}) } });
  const check = checkManifestV3(manifest, measured, { requireSilent });
  const failed = check.checks.filter(c => c.status === 'failed');
  if (failed.length) throw new Error(`${file}: V3-kontrollen underkände ${failed.map(c => c.id ?? c.name).join(', ')}`);
  await writeJson(`${file}.v3.json`, manifest);
  return { manifest, check: { status: check.status, checks: check.checks.map(c => `${c.id ?? c.name}:${c.status}`) } };
}
