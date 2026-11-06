#!/usr/bin/env node
// Steg 1: förlustfria stillbilder ur videostudion för en dealers helscens-entré/utgång.
//
//   node stills.mjs --scene <scen-id> --vila-ms <ms> --out <mapp> [--port 64699] [--app <apps/video-studio>]
//
// Kräver en studio som redan kör (`next start`) på --port. Skriver:
//   vila.png          scenen vid --vila-ms (dealern i VILA), exakt den ruta scenen visar (CDP-skärmbild, PNG)
//   empty-render.png  samma scen utan dealer (en tillfällig kopia av scenfilen med dealer null, tas bort direkt)
//   meta.json         scen, dealer, dealerplanets placering i scenen, robotrutan, kontaktraden och sha256
// prep.py gör sedan empty.png (tom scen + det som ska stå kvar, t.ex. kortskon) ur de två.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((out, arg, i, all) => (arg.startsWith('--') ? [...out, [arg.slice(2), all[i + 1]]] : out), []));
// Linux (studio-workern): --app eller SNABBLAGE_STUDIO_APP i stället för den fasta worktree-sökvägen.
const APP = resolve(args.app ?? process.env.SNABBLAGE_STUDIO_APP ?? '.');
const PORT = Number(args.port ?? 64699), OUT = resolve(args.out), SCENE = args.scene, VILA_MS = Number(args['vila-ms'] ?? 0);
if (!SCENE || !args.out) { console.error('node stills.mjs --scene <id> --vila-ms <ms> --out <mapp> [--port N] [--app <dir>]'); process.exit(2); }
const imp = p => import(pathToFileURL(join(APP, p)).href);
const { launchBrowser, openExportPage } = await imp('lib/export/render.mjs');
const g = await imp('scene/geometry.mjs');
const read = async p => JSON.parse(await readFile(join(APP, 'coordinates', p), 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

const scene = await read(`scenes/${SCENE}.json`);
const dealer = await read(`dealers/${scene.dealer}.json`);
const table = await read(`tables/${scene.table}.json`);
const geo = g.getTableGeometry(table, 'desktop');
const fit = g.activeDealerFit(scene.dealerFit, 'desktop', scene.table, scene.dealer);
const p = g.dealerPlacement(dealer, table, geo, 'desktop', fit);
const crop = Math.min(dealer.body.cropHeight, dealer.plane.height) * p.s;
const meta = {
  scene: SCENE, dealer: scene.dealer, background: scene.background, table: scene.table, chair: scene.chair ?? null, vilaMs: VILA_MS,
  placement: { x: p.x, y: p.y, s: p.s, width: p.width, height: p.height, rule: p.rule, dealerFit: fit },
  robotBox: [Math.max(0, Math.round(p.x)), Math.max(0, Math.round(p.y)), Math.min(1920, Math.round(p.x + p.width)), Math.min(1080, Math.round(p.y + crop))],
  contactY: geo.contactY, plane: dealer.plane, propCut: dealer.chroma?.propCut ?? null,
};
await mkdir(OUT, { recursive: true });
const tmpId = `${SCENE}-tom-tmp`, tmpFile = join(APP, 'coordinates', 'scenes', `${tmpId}.json`);
const { browser } = await launchBrowser({ root: APP });
try {
  const shoot = async (sceneId, ms, file) => {
    const opened = await openExportPage(browser, { baseUrl: `http://127.0.0.1:${PORT}`, sceneId, view: 'desktop', width: 1920, height: 1080 });
    try {
      await opened.page.evaluate(t => window.__videoStudio.setTime(t), ms);
      const shot = await opened.capture('png');
      const state = await opened.check();
      if (state.count) throw new Error(`Exportläget rapporterar fel: ${state.errors.join(' | ')}`);
      await writeFile(join(OUT, file), shot);
      return { file, sha256: sha(shot), ms, durationMs: opened.info.durationMs };
    } finally { await opened.context.close(); }
  };
  meta.vila = await shoot(SCENE, VILA_MS, 'vila.png');
  const { dealerFit, ...rest } = scene;
  await writeFile(tmpFile, JSON.stringify({ ...rest, id: tmpId, label: `TILLFÄLLIG: ${SCENE} utan dealer`, dealer: null, sequence: [] }, null, 2) + '\n');
  meta.emptyRender = await shoot(tmpId, 0, 'empty-render.png');
} finally {
  await rm(tmpFile, { force: true });
  await browser.close();
}
await writeFile(join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(JSON.stringify(meta, null, 1));
