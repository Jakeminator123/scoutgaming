// Steg 7: videostudions koordinatfiler (bakgrund, bord, stol, dealer, scen) för dealern i sin miljö, validerade med studions
// validateCoordinate och buildTimeline. Filerna byggs alltid i 07-scen/koordinater/ (stage). Med worktree: true (CLI:t
// --worktree, ingår i --kör) läggs de i en egen worktree på jakob/claude-<namn>-koordinater-<mmdd> från origin/main,
// där studion kan köra media:import, stillbilder (steg 8) och export (steg 10). Inget committas eller pushas här.
// Förlagor: mk-nordisk-coords.mjs (39-nordisk-miljo), agent-v:s build-robot.mjs (dealerfilen ur klippkartan).
import { existsSync, readdirSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { byggKlippkarta } from './paket.mjs';
import { probe } from './matning.mjs';
import { clone, ensureDir, layout, mmdd, r6, readJson, run, runNpm, setStep, sha256File, writeJson } from './util.mjs';
import { TABLE_STANDARD } from '../../../../../packages/presentation/contracts/table-standard.mjs';
import { filmbankAv } from './kostnad.mjs';

const MALL = name => fileURLToPath(new URL(`../mallar/${name}`, import.meta.url));
const SLOT_ORDER = ['idle.ready/', 'transition.shoe/to-shoe', 'transition.shoe/from-shoe', 'deal.player.left/box0', 'deal.player.left/box1', 'deal.player.centre/box2', 'deal.player.centre/box3', 'deal.player.centre/box4',
  'deal.player.right/box5', 'deal.player.right/box6', 'deal.dealer/dealer-up', 'deal.dealer/dealer-hole', 'reveal.dealer/dealer-hole', 'transition.scene/enter', 'transition.scene/exit'];
const SPEECH = ['speak.goodluck/goodluck', 'speak.insurance/insurance', 'speak.double/double', 'speak.other/placebets', 'speak.other/dealerblackjack', 'speak.other/blackjack', 'speak.other/dealerbust', 'speak.other/win', 'speak.other/push', 'speak.other/lose'];

export const ids = n => ({ bakgrund: `${n}-bakgrund-v1`, bord: `${n}-bord-v1`, stol: `${n}-stol-v1`, dealer: n, scen: `${n}-snabblage` });
export const worktreeNamn = (n, d = new Date()) => `${n}-koordinater-${mmdd(d)}`;

/**
 * Bordsstandardens bord (J3, bord A, table-standard.mjs) som videostudions bordsfil, ur steget placerings placering-v3.json:
 * bordets plan och blackjackTables-radens ankare (samma som Admin lägger på miljön), mobilens tre rutor (3–5) ur de sju och
 * kontaktraden där dealern delas (delningen genom bordsrektangeln). Dealerns plan per layout blir scenens dealerFit.
 * Null när placeringen saknar raden (en äldre körning): då gäller mallen för bord-3d-v2 som förut.
 */
export function standardbordsfil(pl, { id, label, media, origin }) {
  const v = pl?.variants?.snabblage, comp = v?.composition, rad = v?.blackjackTablesRad, b = v?.berakning?.desktop;
  if (!comp || !rad || !b) return null;
  const anchors = l => { const g = rad[l], seats = l === 'mobile' && g.seats.length === TABLE_STANDARD.seats ? TABLE_STANDARD.legacyMobileBoxes.map(i => g.seats[i]) : g.seats;
    return { cardWidth: g.cardWidth, dealer: { ...g.dealer }, seats: seats.map(s => ({ card: { ...s.card }, bet: { ...s.bet } })) }; };
  // Kontaktraden: dealerns delning genom bordsbilden; utan delning konturens rad i mitten (relingen vid midjan).
  const middle = TABLE_STANDARD.contour.reduce((best, p) => (Math.abs(p[0] - .5) < Math.abs(best[0] - .5) ? p : best))[1];
  const contactFraction = Number.isFinite(b.delningPx) ? (b.delningPx - b.tableRectPx[1]) / b.tableRectPx[3] : middle;
  return { schemaVersion: 1, kind: 'table', id, label, media, pivot: { x: 0.5, y: 0 }, contactFraction: r6(contactFraction),
    layouts: Object.fromEntries(['desktop', 'mobile'].map(l => [l, { placement: { ...comp[l].table }, anchors: anchors(l) }])),
    calibration: { status: 'standard', description: 'Bordsstandarden (packages/presentation/contracts/table-standard.mjs): bildens uppmätta placering för filmbanken, samma rad som Admin.' },
    dealerFit: { desktop: { ...comp.desktop.dealer }, mobile: { ...comp.mobile.dealer } }, origin };
}

export async function byggKoordinater(ctx, { plan }) {
  const L = layout(ctx), n = ctx.namn, I = ids(n), app = ctx.roots.studioApp, rel = f => `nydealer:${relative(ctx.roots.nyDealer, f).replace(/\\/g, '/')}`;
  const v = await import(pathToFileURL(join(app, 'lib', 'coordinates', 'validate.mjs')).href);
  const { buildTimeline } = await import(pathToFileURL(join(app, 'lib', 'clipmap', 'timeline.mjs')).href);
  const g = await import(pathToFileURL(join(app, 'scene', 'geometry.mjs')).href);
  const out = {}, put = (dir, doc) => { v.validateCoordinate(dir.replace(/s$/, ''), doc); out[`${dir}/${doc.id}.json`] = doc; return doc; };
  const val = await readJson(join(L.bakgrund, 'val.json'), {});
  // Bakgrund
  const bgFile = join(L.bakgrund, 'bakgrund.png');
  put('backgrounds', { schemaVersion: 1, kind: 'background', id: I.bakgrund, label: `${plan.indata.etikett} · bakgrund (snabbläget)`, renderer: 'image',
    media: { source: rel(bgFile), path: `backgrounds/${I.bakgrund}.png`, sha256: sha256File(bgFile) }, frame: { width: 1920, height: 1080 }, anchors: {},
    origin: `Snabbläget: ${plan.indata.rum}. Kandidat ${val.vald ?? '?'} (02-bakgrund/val.json). Zonerna står i 02-bakgrund/zoner-forslag.json.` });
  // Bord: Bordsstandardens bord med dess placering (placering-v3.json); en äldre placering utan rad får bord-3d-v2-mallen.
  const bordFile = join(L.bord, 'bord.png'), pl = await readJson(join(L.dealer, 'placering-v3.json'));
  const bordLabel = `${plan.indata.etikett} · bord (${plan.tolkning.bord.tra}, ${plan.tolkning.bord.filt})`;
  const bordMan = await readJson(`${bordFile}.v3.json`, null);
  const standard = bordMan && standardbordsfil(pl, { id: I.bord, label: bordLabel,
    media: { source: rel(bordFile), path: `tables/${I.bord}.png`, sha256: sha256File(bordFile), width: bordMan.width, height: bordMan.height },
    origin: `Snabbläget: ${plan.indata.bord}. Bordsstandardens bord och placering (03-bord/val.json, 05-dealer/placering-v3.json).` });
  const { dealerFit: standardFit = null, ...standardDoc } = standard ?? {};
  let tdoc;
  if (standard) tdoc = standardDoc;
  else {
    tdoc = clone(await readJson(MALL('bord-3d-v2-n2.table.json')));
    Object.assign(tdoc, { id: I.bord, label: bordLabel, media: { ...tdoc.media, source: rel(bordFile), path: `tables/${I.bord}.png`, sha256: sha256File(bordFile) },
      origin: `Snabbläget: ${plan.indata.bord}. bord-3d-v2:s geometri och kamera (03-bord/val.json).` });
  }
  put('tables', tdoc);
  // Stol: layouten ur placeringen (ryggen mitt bakom dealern).
  const stolFile = join(L.stol, 'stol-alfa.png');
  const cdoc = clone(await readJson(MALL('stol-sn4.chair.json')));
  Object.assign(cdoc, { id: I.stol, label: `${plan.indata.etikett} · stol (${plan.indata.stol})`, media: { source: rel(stolFile), path: `chairs/${I.stol}.png`, sha256: sha256File(stolFile), width: pl.chair.media.width, height: pl.chair.media.height },
    layouts: { desktop: pl.chair.studioLayout, mobile: pl.chair.studioLayoutMobile }, origin: `Snabbläget: ${plan.indata.stol} (04-stol/val.json).` });
  put('chairs', cdoc);
  // Dealer ur klippkartan.
  const kk = existsSync(join(L.dealer, 'klippkarta.json')) ? await readJson(join(L.dealer, 'klippkarta.json')) : await byggKlippkarta(ctx);
  const prof = await readJson(join(L.dealer, 'filmed_profile.json'));
  const kropp = (await readJson(join(L.dealerSteg, 'delsteg.json'))).kropp;
  const clipPath = c => (c.folder ? join(L.dealer, c.folder, c.file) : join(L.dealer, 'admin_export', 'klipp', c.file));
  const entry = async (c, slot, extra = {}) => { const f = clipPath(c), i = await probe(ctx, f);
    return { slot, path: `dealers/${n}/clips/${c.file}`, source: rel(f), sha256: i.sha256, frames: i.frames, fps: 24, durationMs: Math.round(i.frames * 1000 / 24), hasAudio: false, width: i.width, height: i.height,
      variant: slot.startsWith('deal.') ? (c.variant ?? 'base') : null, role: c.role ?? 'standard', ...(c.behaviour ? { behaviour: true } : {}), poses: { start: c.startPose ?? 'VILA', end: c.endPose ?? 'VILA' }, confirmed: true,
      evidence: `Snabbläget: klippkarta.json (fack ${slot}, role ${c.role ?? 'standard'}), samma sha256; ffprobe ${i.frames} rutor.`, sourceFit: null, ...extra }; };
  const clips = [];
  const ordered = kk.clips.filter(c => c.slotId && !c.slotId.startsWith('transition.scene')).sort((a, b) => SLOT_ORDER.indexOf(a.slotId) - SLOT_ORDER.indexOf(b.slotId) || (a.role === 'variant') - (b.role === 'variant'));
  for (const c of ordered) clips.push(await entry(c, c.slotId));
  if (kk.gesture) { const ge = await entry({ ...kk.gesture, folder: 'gest' }, SPEECH[0]); for (const slot of SPEECH) clips.push({ ...ge, slot, silentGesture: true, variant: null }); }
  for (const [slot, rel2] of Object.entries({ 'transition.scene/enter': kk.sceneTransitions?.enter, 'transition.scene/exit': kk.sceneTransitions?.exit })) {
    if (!rel2) continue;
    const f = join(L.dealer, rel2), i = await probe(ctx, f);
    clips.push({ slot, path: `dealers/${n}/clips/${rel2.split('/').pop()}`, source: rel(f), sha256: i.sha256, frames: i.frames, fps: 24, durationMs: Math.round(i.frames * 1000 / 24), hasAudio: false, width: 1920, height: 1080,
      variant: null, role: 'standard', poses: null, fullScene: true, confirmed: true, evidence: 'Snabbläget: helscen v46 (skript/entre-utgang finish.py), mätning i scen/*.measure.json.', sourceFit: null });
  }
  const vila = join(L.dealer, 'generated', 'pose', `${n}_vila.png`), redo = join(L.dealer, 'generated', 'pose', `${n}_redo.png`);
  const ddoc = { schemaVersion: 1, kind: 'dealer', id: I.dealer, label: `${plan.indata.etikett} · Dealer Factory (snabbläget)`,
    origin: { source: `nydealer:${n}`, tool: `Dealer Factory v1.7.0 (aleph2 på ${filmbankAv(plan.indata).namn}); standardvila, varianter och gest wan3 med VILA först och sist`, adminDealerId: plan.indata.adminId, notes: ['Byggt av snabbläget ur klippkarta.json; ingen visuell acceptans.'] },
    plane: { width: 1080, height: 1920, fps: 24 },
    chroma: { color: '#00FF00', threshold: 0.23, softness: 0.15, despill: 0, propCut: { x: 0.745, y: 0.425 }, from: 'standardnyckeln (05-dealer/delsteg.json nyckelprov)', propCutEstimated: true },
    body: { crownY: kropp.crownY, handY: kropp.handY, waistY: kropp.waistY, cropHeight: kropp.cropHeight, estimated: true, method: 'snabbläget: översta/nedersta icke-gröna rad (x < 756, y < 1400, ≥ 3 px) i VILA-bilden med studions nyckel; waistY = handY − 100, cropHeight = handY + 75 (som vera och robot).' },
    card: { width: prof.card.width, height: prof.card.height }, positions: prof.positions,
    filmedProfile: { id: prof.id, derivedFrom: prof.derivedFrom, timingEvidence: prof.timingEvidence, takes: prof.takes.length, file: rel(join(L.dealer, 'filmed_profile.json')), fileSha256: sha256File(join(L.dealer, 'filmed_profile.json')), note: `${filmbankAv(plan.indata).namn}s geometri med fabrikens sha256.` },
    reference: { path: `dealers/${n}/reference/vila.png`, source: rel(vila), sha256: sha256File(vila), width: 1080, height: 1920 },
    ...(existsSync(redo) ? { redoReference: { path: `dealers/${n}/reference/redo.png`, source: rel(redo), sha256: sha256File(redo), width: 1080, height: 1920 } } : {}),
    clips };
  put('dealers', ddoc);
  // Scenen: Vera-loungens sekvens utan låsta klipp (studion väljer standardklippen), dealerFit identitet.
  const sdoc = clone(await readJson(MALL('scen-nordisk-vera.scene.json')));
  const residual = {};
  const fit = l => standardFit?.[l] ?? { scale: 1, x: 0, y: 0 };
  for (const l of ['desktop', 'mobile']) { const geo = g.getTableGeometry(tdoc, l); const p = g.dealerPlacement(ddoc, tdoc, geo, l, fit(l)); const d = g.placementDeviations(p, g.calibrationPairs(ddoc, geo)); residual[l] = { rms: r6(d.rms), max: r6(d.max), points: d.rows.length }; }
  const enter = clips.some(c => c.slot === 'transition.scene/enter'), exit = clips.some(c => c.slot === 'transition.scene/exit');
  Object.assign(sdoc, { id: I.scen, label: `${plan.indata.etikett} i sin miljö (snabbläget)`, background: I.bakgrund, table: I.bord, chair: I.stol, dealer: I.dealer, events: { auto: true, pace: 'calm', ids: [] },
    sequence: [...(enter ? [{ slot: 'transition.scene/enter' }] : []), ...sdoc.sequence.map(({ clip, variant, ...rest }) => rest), ...(exit ? [{ slot: 'transition.scene/exit' }] : [])],
    dealerFit: { table: I.bord, dealer: I.dealer, desktop: fit('desktop'), mobile: fit('mobile'), residualPx: residual,
      method: standardFit ? 'Bordsstandardens dealerplan för bordet (placering-v3.json) och PAOW-landningarna.' : 'Identitet: bord-3d-v2-geometrin och PAOW-landningarna.', fittedAt: new Date().toISOString() } });
  put('scenes', sdoc);
  const tl = buildTimeline(sdoc, ddoc);
  const stage = await ensureDir(join(L.scen, 'koordinater'));
  for (const [p, doc] of Object.entries(out)) await writeJson(join(stage, p), doc);
  return { ids: I, residual, timeline: { durationMs: tl.durationMs, frames: tl.durationFrames, warnings: tl.warnings }, filer: Object.keys(out) };
}

/** Skapar (eller återanvänder) worktreen och kopierar in koordinatfilerna + studio.local.json. Kör media:import. */
export async function worktree(ctx, { stage }) {
  const repo = ctx.roots.repo, name = worktreeNamn(ctx.namn), dir = join(repo, '.worktrees', name), branch = `jakob/claude-${name}`;
  if (!existsSync(dir)) {
    await run('git', ['-C', repo, 'fetch', 'origin', 'main'], { log: ctx.log });
    await run('git', ['-C', repo, 'worktree', 'add', '-b', branch, dir, 'origin/main'], { log: ctx.log });
  }
  const app = join(dir, 'apps', 'video-studio');
  await cp(stage, join(app, 'coordinates'), { recursive: true, force: true });
  const local = join(ctx.roots.studioApp, 'studio.local.json');
  if (existsSync(local) && !existsSync(join(app, 'studio.local.json'))) await cp(local, join(app, 'studio.local.json'));
  if (!existsSync(join(app, 'node_modules'))) await runNpm(['ci'], { cwd: app, log: ctx.log });
  await runNpm(['run', 'media:import'], { cwd: app, log: ctx.log });
  return { dir, app, branch };
}

export async function scen(ctx, { plan }) {
  const L = layout(ctx);
  const r = await byggKoordinater(ctx, { plan });
  await writeJson(join(L.scen, 'koordinater.json'), r);
  ctx.log(`scen: ${r.filer.length} koordinatfiler i 07-scen/koordinater; RMS dator ${r.residual.desktop.rms} px; tidslinjen ${r.timeline.frames} rutor, ${r.timeline.warnings.length} varningar`);
  if (!ctx.worktree) return setStep(ctx, 'scen', { status: 'stage', note: 'filerna ligger i 07-scen/koordinater; --worktree lägger dem i en worktree', ...r.ids });
  const wt = await worktree(ctx, { stage: join(L.scen, 'koordinater') });
  await writeJson(join(L.scen, 'worktree.json'), wt);
  return setStep(ctx, 'scen', { status: 'klar', worktree: wt.dir, branch: wt.branch, app: wt.app, ...r.ids, filer: readdirSync(join(L.scen, 'koordinater')).length });
}
