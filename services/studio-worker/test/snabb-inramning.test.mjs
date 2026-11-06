// Spärren i snabbläget: referensbildens inramning mot filmbanken före blocken (bordskant ± 4 px, skons ände ± 8 px),
// omförsök med en ny bild i stället för block på en felaktig bild, dealerns ram för en kvarvarande lodrät rest och
// passningens rimlighetsgränser. Bilderna är syntetiska (ffmpeg kodar dem); inget betalt, ingen Dealer Factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BORDSKANT_TOLERANS, FILMBANK_BORDSKANT, REFERENS_FORSOK, bedomInramning, filmbankensLage, inramningAv, matBild, placeringMedRest, ramForRest } from '../pipelines/snabblage/lib/inramning.mjs';
import { _intern as dealerIntern } from '../pipelines/snabblage/lib/dealer.mjs';
import { matPassning, PASSNING_GRANS } from '../pipelines/snabblage/lib/passning.mjs';
import { planSnabbImport, snabbPassningFits } from '../../../apps/studio/lib/dealers/snabb-import-plan.mjs';
import { syntheticSnabbDelivery } from '../../../test/fixtures/snabb-delivery.mjs';

const W = 1080, H = 1920;
/** En grönskärmsbild i filmbankens pose: reling (ljusare grön rad) på rail, mörk kropp ovanför och skon som slutar på sko. */
function pose({ rail = 740, sko = 768 } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.set(c, (y * W + x) * 3); };
  fill(0, 0, W, H, [40, 200, 70]);
  fill(0, rail - 1, W, rail + 2, [90, 250, 110]);
  fill(460, 150, 620, 370, [70, 45, 35]);   // huvudet
  fill(510, 370, 570, 400, [70, 45, 35]);   // halsen
  fill(300, 400, 780, rail - 2, [30, 30, 30]);   // kroppen ned till relingen
  if (sko !== null) fill(860, sko - 50, 960, sko + 1, [20, 20, 20]);
  return rgb;
}
async function png(file, opts) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', file], { input: pose(opts) });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const ctxFor = (dir, extra = {}) => ({ namn: 'kalle', roots: { nyDealer: join(dir, 'state'), bank: join(dir, 'bank') }, tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
  send: true, tvinga: [], log: () => {}, journal: { rows: [], plan(row) { this.rows.push({ typ: 'PLAN', ...row }); }, betalt(row) { this.rows.push({ typ: 'BETALT', ...row }); } }, ...extra });

test('inramningen mäts med spelets mätning: relingen, skon och vandringen mot filmbanken', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-inramning-'));
  const m = inramningAv(pose({ rail: 804, sko: 811 }));
  assert.ok(Math.abs(m.bordskant - 804) <= 1, `relingen ${m.bordskant}`);
  assert.equal(m.sko.y, 811);
  assert.equal(inramningAv(pose({ sko: null })).sko, null, 'ingen sko: bara relingen prövas');
  const bank = { bordskant: 740, sko: { y: 768 } };
  const ok = bedomInramning([{ ...inramningAv(pose()) }], bank);
  assert.equal(ok.godkand, true, ok.fel.join('; '));
  const lag = bedomInramning([{ ...m }], bank);
  assert.equal(lag.godkand, false); assert.ok(Math.abs(lag.rest - 64) <= 1);
  // Relingen vandrar 20 px inom klippet: underkänt, även om varje ruta för sig ligger nära.
  const vandrar = bedomInramning([0, 1, 2].map(ruta => ({ ruta, ...inramningAv(pose({ rail: [740, 750, 760][ruta], sko: 768 })) })), { bordskant: 750, sko: null });
  assert.equal(vandrar.godkand, false); assert.ok(vandrar.fel.some(text => /vandrar/.test(text)));
  // Skon ligger 30 px fel fast relingen stämmer: underkänt.
  assert.equal(bedomInramning([inramningAv(pose({ sko: 798 }))], bank).godkand, false);
  // Filmbankens läge ur bankens VILA-bild, och FILMBANK_BORDSKANT när bilden saknas.
  const ctx = ctxFor(dir);
  assert.deepEqual((await filmbankensLage(ctx)).bordskant, FILMBANK_BORDSKANT);
  await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
  await png(join(ctx.roots.bank, 'pose_references', 'VILA.png'), { rail: 741 });
  const b = await filmbankensLage(ctx);
  assert.ok(Math.abs(b.bordskant - 741) <= 1); assert.equal(b.sko.y, 768);
  assert.equal((await matBild(ctx, await png(join(dir, 'a.png'), { rail: 804, sko: 832 }), b)).godkand, false);
});

test('dealerns ram bär en lodrät rest, och samma rest som miljöplacering ger bordssessionens tal för Arga Clownen', () => {
  assert.deepEqual(ramForRest(3), { s: 1, tx: 0, ty: 0 }, 'inom toleransen: identitet');
  assert.deepEqual(ramForRest(60), { s: 1, tx: 0, ty: -60 });
  assert.deepEqual(ramForRest(-12), { s: 1, tx: 0, ty: 12 });
  assert.deepEqual(ramForRest(400), { s: 1, tx: 0, ty: 0 }, 'orimligt stor: ingen ram');
  assert.deepEqual(ramForRest(null), { s: 1, tx: 0, ty: 0 });
  // Bord J3/bord A (PAOW): dator dealer {1,1, 0, 0,105256}, mobil identitet, dealerSplit 0,3925. Clownen ligger 53 källpx lägre.
  const j3 = { desktop: { dealer: { scale: 1.1, x: 0, y: 0.105256 } }, mobile: { dealer: { scale: 1, x: 0, y: 0 } }, dealerSplit: { y: 0.3925 } };
  const p = placeringMedRest(j3, 53);
  assert.ok(Math.abs(p.desktop.dealer.y - 0.074856) < 1e-4, String(p.desktop.dealer.y));
  assert.ok(Math.abs(p.mobile.dealer.y - -0.0276) < 1e-4, String(p.mobile.dealer.y));
  assert.ok(Math.abs(p.dealerSplit.y - 0.42) < 1e-3, String(p.dealerSplit.y));
});

/** Dealer Factory som fake: keyframe skriver nästa bild ur listan och sätter state.keyframe som fabriken gör. */
function fakeFactory(dir, rails, { blocks = {} } = {}) {
  const out = join(dir, 'df', 'kalle'), state = { keyframe: {}, blocks }, calls = [];
  return { out, calls, state: async () => structuredClone(state),
    async cli(args) {
      calls.push(args[0]);
      assert.equal(args[0], 'keyframe');
      const next = rails[calls.length - 1];
      assert.ok(next, 'fler bilder än planerat');
      const file = join(out, 'generated', 'dealer_keyframe.png');
      await mkdir(join(out, 'generated'), { recursive: true });
      await png(file, next);
      state.keyframe = { taskId: `task-${calls.length}`, credits: 6, sha256: createHash('sha256').update(await readFile(file)).digest('hex'), file };
    } };
}
const plan = { tolkning: { dealer: { klader: 'white shirt and black vest' } } };

test('spärren: en referensbild som hamnar fel mot bordet görs om före blocken, högst sex bilder, annars stopp utan block', async () => {
  const run = async (rails, opts = {}) => {
    const dir = await mkdtemp(join(tmpdir(), 'snabb-sparr-'));
    const ctx = ctxFor(dir, opts.ctx), F = fakeFactory(dir, rails, opts);
    // Filmbankens VILA: relingen på 740 och skons ände på 768, som Kevins PAOW.
    await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
    await png(join(ctx.roots.bank, 'pose_references', 'VILA.png'));
    if (opts.forbestalld) await F.cli(['keyframe']);
    const out = await dealerIntern.referensbild(ctx, { F, n: 'kalle', portratt: join(dir, 'portratt.png'), plan });
    const delsteg = JSON.parse(await readFile(join(ctx.roots.nyDealer, 'kalle', 'snabblage', '05-dealer', 'delsteg.json'), 'utf8'));
    return { out, F, ctx, delsteg };
  };
  // Clownen (804), sedan 790, sedan rätt (740): tre bilder, var och en med sitt eget jobb-id i journalen.
  const a = await run([{ rail: 804, sko: 832 }, { rail: 790, sko: 818 }, { rail: 740, sko: 768 }]);
  assert.ok(a.out.sha256, JSON.stringify(a.out));
  assert.deepEqual(a.ctx.journal.rows.filter(row => row.typ === 'BETALT').map(row => row.jobb), ['dealer-referensbild', 'dealer-referensbild-2', 'dealer-referensbild-3']);
  assert.deepEqual(a.delsteg.referensbild.forsok.map(row => row.godkand), [false, false, true]);
  assert.ok(Math.abs(a.delsteg.referensbild.forsok[0].inramning.rest - 64) <= 1);
  // Alla sex fel: stopp med en begriplig mening, inga fler bilder och inga block.
  const b = await run(Array.from({ length: REFERENS_FORSOK }, () => ({ rail: 823, sko: 851 })));
  assert.equal(b.out.stopp.status, 'stoppad');
  assert.match(b.out.stopp.note, /hamnade fel mot bordet i alla 6 försök.*Inga block är beställda/);
  assert.equal(b.F.calls.length, REFERENS_FORSOK);
  // Skon fel men relingen rätt: också en ny bild.
  const c = await run([{ rail: 740, sko: 800 }, { rail: 741, sko: 769 }]);
  assert.ok(c.out.sha256); assert.equal(c.F.calls.length, 2);
  // Blocken är redan beställda (en levererad dealer): ingen ny bild, resten bärs av dealerns ram.
  const d = await run([{ rail: 804, sko: 832 }], { blocks: { block_01: { taskId: 'task-b1', status: 'SUCCEEDED' } }, forbestalld: true });
  assert.ok(d.out.sha256); assert.equal(d.F.calls.length, 1);
  // Utan send: en underkänd bild planerar nästa, inget skickas.
  const e = await run([{ rail: 804, sko: 832 }], { forbestalld: true, ctx: { send: false } });
  assert.equal(e.out.stopp.status, 'planerad'); assert.equal(e.F.calls.length, 1);
  assert.equal(BORDSKANT_TOLERANS, 4);
});

test('passningen mäts i dealerns ram, och en orimlig skala eller förskjutning blir inte mätt', async () => {
  const DEALER = { id: 'snabbtest', label: 'Snabbtest' }, d = syntheticSnabbDelivery(DEALER);
  const p = planSnabbImport({ dealer: DEALER, leverans: d.leverans, klippkarta: d.klippkarta, vila: d.vila, filmedProfile: d.filmedProfile, dealerManifest: d.dealerManifest });
  const ram = { s: 1, tx: 0, ty: -60 }, frames = [];
  const fit = (s, tx, ty) => ({ schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [], fits: [[s, tx, ty]] });
  const measure = async ({ clip, clipPath, frame }) => {
    frames.push(frame);
    if (clip.isReference) return { sourceFit: fit(1, 0, -60), asBase: true, cuts: [], lead: 0, segments: [{ fit: { s: 1, tx: 0, ty: 0 }, source: 'referens' }], warnings: [] };
    // Clownens hår: huvudbredden ger skalan 1,18 i ett klipp.
    if (clipPath.includes('pos5') || clipPath.endsWith('snabb_1_base.mp4')) return { sourceFit: fit(1.18, 0, -60), asBase: false, cuts: [], lead: 0, segments: [{ fit: { s: 1.18, tx: -90, ty: -150 }, source: 'VILA ruta 0' }], warnings: [] };
    return { sourceFit: fit(1.01, 2, -63), asBase: false, cuts: [], lead: 0, segments: [{ fit: { s: 1.01, tx: 2, ty: -3 }, source: 'VILA ruta 0' }], warnings: [] };
  };
  const out = await matPassning({ plan: p, pathOf: rel => `/l/${rel}`, frame: ram, measure });
  assert.ok(frames.every(f => f.ty === -60), 'varje mätning görs i ramen');
  assert.deepEqual(out.ram, ram);
  assert.ok(out.omatta.some(row => row.code === 'clip_fit_implausible'));
  assert.ok(out.klipp.length > 0 && out.klipp.every(row => row.sourceFit.fits[0][0] !== 1.18));
  assert.deepEqual(PASSNING_GRANS, { skala: [0.95, 1.05], px: 40 });
  const read = snabbPassningFits(JSON.parse(JSON.stringify(out)), p);
  assert.deepEqual(read.ram, ram); assert.equal(read.fits.size, out.klipp.length);
});
