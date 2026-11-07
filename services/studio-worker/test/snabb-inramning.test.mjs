// Spärren i snabbläget: referensbildens inramning mot filmbanken före blocken (bordskant ± 4 px, skons ände ± 16 px),
// omförsök med en ny bild i stället för block på en felaktig bild, relingen mätt med bandets överkant (samma bild ger
// alltid samma rad), dealerns ram för en kvarvarande lodrät rest (identitet när VILA eller referensbilden klarade
// spärren) och passningens rimlighetsgränser. Bilderna är syntetiska (ffmpeg kodar dem); inget betalt, ingen Dealer Factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AXEL_RAD, BORDSKANT_TOLERANS, FILMBANK_BORDSKANT, HJASSA_GRANS, KORRIGERING_TAK, PASSNING_SKALA, REFERENS_FORSOK, SKALA_GRANS, SKO_TOLERANS, andeMot, bankensRelingsrad, bedomInramning, cropUttryck, filmbankensLage, fyllReling, inramningAv, kroppsbredd, matBild, passningSkala, placeringMedRest, ramForRest, ramIdentitetSkal, relingAv, relingsKorrigering, skalaMot } from '../pipelines/snabblage/lib/inramning.mjs';
import { _intern as dealerIntern } from '../pipelines/snabblage/lib/dealer.mjs';
import { leveransRam } from '../pipelines/snabblage/lib/leverans.mjs';
import { measureFrame } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { matPassning, PASSNING_GRANS } from '../pipelines/snabblage/lib/passning.mjs';
import { planSnabbImport, snabbPassningFits } from '../../../apps/admin/lib/dealers/snabb-import-plan.mjs';
import { syntheticSnabbDelivery } from '../../../test/fixtures/snabb-delivery.mjs';

const W = 1080, H = 1920;
/** En grönskärmsbild i filmbankens pose: reling (ljusare grön rad) på rail, mörk kropp ovanför och skon som slutar på sko. */
function pose({ rail = 740, sko = 768, dy = 0, railColor = [90, 250, 110] } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  // dy flyttar hela bilden (dealer, reling och sko) lodrätt, som en tagning som glidit.
  const fill = (x0, y0, x1, y1, c) => { for (let y = Math.max(0, y0 + dy); y < Math.min(H, y1 + dy); y++) for (let x = x0; x < x1; x++) rgb.set(c, (y * W + x) * 3); };
  fill(0, -Math.abs(dy), W, H + Math.abs(dy), [40, 200, 70]);
  fill(0, rail - 1, W, rail + 2, railColor);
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
  // Ett givklipp (omgor): skon prövas bara i ändarna, där dealern sitter i VILA eller REDO. Mitt i given läses ärmen vid skon
  // som skons ände (Empas godkända pos7: 797/861/796 mot 794 ± 16).
  const mitt = { sko: { y: 861 } }, ande = sko => ({ bordskant: bank.bordskant, sko: { y: sko } });
  const pos7 = [{ ruta: 0, ...ande(797) }, { ruta: 19, ...ande(861), ...mitt }, { ruta: 38, ...ande(796) }];
  const empaBank = { bordskant: bank.bordskant, sko: { y: 794 } };
  assert.equal(bedomInramning(pos7, empaBank).godkand, false);
  assert.equal(bedomInramning(pos7, empaBank, { skoBaraAndar: true }).godkand, true);
  assert.match(bedomInramning([{ ruta: 0, ...ande(815) }, ...pos7.slice(1)], empaBank, { skoBaraAndar: true }).fel.join('; '), /skons ände 815\/796 mot filmbankens 794 ± 16/);
  // Filmbankens läge ur bankens VILA-bild, och FILMBANK_BORDSKANT när bilden saknas.
  const ctx = ctxFor(dir);
  assert.deepEqual((await filmbankensLage(ctx)).bordskant, FILMBANK_BORDSKANT);
  await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
  await png(join(ctx.roots.bank, 'pose_references', 'VILA.png'), { rail: 741 });
  const b = await filmbankensLage(ctx);
  assert.ok(Math.abs(b.bordskant - 741) <= 1); assert.equal(b.sko.y, 768);
  assert.equal((await matBild(ctx, await png(join(dir, 'a.png'), { rail: 804, sko: 832 }), b)).godkand, false);
});

test('Standard 2: relingsraden är en bankparameter (plan.json reling.rad), och en grön reling mäts som ett ljusare grönt band', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-inramning-bank-'));
  const ctx = ctxFor(dir);
  // paow-v1 har inget reling-fält: FILMBANK_BORDSKANT som förut, även utan plan.json.
  assert.equal(await bankensRelingsrad(ctx), FILMBANK_BORDSKANT);
  await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
  await writeFile(join(ctx.roots.bank, 'plan.json'), JSON.stringify({ bankId: 'paow-motion-reference-v1', blocks: [] }));
  assert.equal(await bankensRelingsrad(ctx), FILMBANK_BORDSKANT);
  // En bank som anger sin rad: VILA söks närmast den, och utan VILA är det bankens rad som gäller.
  await writeFile(join(ctx.roots.bank, 'plan.json'), JSON.stringify({ reling: { rad: 760 } }));
  assert.equal(await bankensRelingsrad(ctx), 760);
  assert.deepEqual(await filmbankensLage(ctx), { bordskant: 760, sko: null, kalla: 'bankens plan.json reling.rad (bankens VILA.png saknas)' });
  await png(join(ctx.roots.bank, 'pose_references', 'VILA.png'), { rail: 761 });
  const b = await filmbankensLage(ctx);
  assert.ok(Math.abs(b.bordskant - 761) <= 1, String(b.bordskant)); assert.equal(b.kalla, 'pose_references/VILA.png');
  // En rad utanför relingens sökfönster är inget mått: FILMBANK_BORDSKANT.
  await writeFile(join(ctx.roots.bank, 'plan.json'), JSON.stringify({ reling: { rad: 2000 } }));
  assert.equal(await bankensRelingsrad(ctx), FILMBANK_BORDSKANT);
  // Astrid 2.0:s reling är grön och nycklas bort i spelet, men ljusare än duken: bandet mäts som PAOW:s vita (Standard 2:s
  // VILA 737, styrka 20; varje 4:e ruta i blocken 737–738, styrka minst 15 mot RELING_MIN 12).
  const gron = relingAv(pose({ rail: 737, railColor: [55, 222, 85] }));
  assert.ok(gron.y !== null && Math.abs(gron.y - 737) <= 1 && gron.styrka >= 12, JSON.stringify(gron));
});

test('skons tolerans är 16 px: Vera (+7) och Orbit (+10) klarar spärren, Kevin V3 (+40) och Arga Clownen (+96) faller', () => {
  assert.equal(SKO_TOLERANS, 16);
  // Filmbankens sko slutar på 794 (bankens VILA.png); relingen ligger rätt i alla fall.
  const bank = { bordskant: 739, sko: { y: 794 } };
  for (const [sko, ok] of [[801, true], [804, true], [810, true], [811, false], [834, false], [890, false]]) {
    const b = bedomInramning([inramningAv(pose({ rail: 740, sko }))], bank);
    assert.equal(b.godkand, ok, `skon ${sko}: ${b.fel.join('; ')}`);
  }
});

/** En ruta med vänster sidokolumns relingsband: [{överkant, rader, G, topp (rad i bandet och G för den ljusaste raden)}]. */
function band(rader) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (y0, y1, c) => { for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) rgb.set(c, (y * W + x) * 3); };
  fill(0, H, [40, 200, 70]);
  for (const b of rader) {
    fill(b.y, b.y + b.n, [70, b.g, 90]);
    if (b.topp) fill(b.y + b.topp.rad, b.y + b.topp.rad + 2, [80, b.topp.g, 100]);
  }
  return rgb;
}

test('relingen mäts med bandets överkant: två nästan lika starka band och en ljusaste rad som flyttar sig ger samma rad', () => {
  // Filmbankens VILA: band kring 707 och 737, toppar som skiljer en nivå. Vilket som är ljusast avgör kodningen ensam.
  const a = band([{ y: 707, n: 8, g: 222 }, { y: 737, n: 14, g: 221 }]), b = band([{ y: 707, n: 8, g: 221 }, { y: 737, n: 14, g: 222 }]);
  assert.ok(Math.abs(measureFrame(a).rail - measureFrame(b).rail) > 20, 'den ljusaste raden (measureFrame) slår om mellan banden');
  for (const rgb of [a, b]) assert.equal(relingAv(rgb, { nara: 737 }).y, 737);
  assert.equal(relingAv(a, { nara: 707 }).y, 707, 'närmast den väntade raden');
  // Ett klart starkare band vinner oavsett den väntade raden (inget lika starkt band att välja).
  assert.equal(relingAv(band([{ y: 707, n: 8, g: 212 }, { y: 801, n: 18, g: 245 }]), { nara: 737 }).y, 801);
  // Arga Clownen: ett brett band (801–818) där den ljusaste raden låg på 804 i VILA och 814 i grundloopen.
  const vila = band([{ y: 801, n: 18, g: 235, topp: { rad: 3, g: 250 } }]), grund = band([{ y: 801, n: 18, g: 235, topp: { rad: 13, g: 250 } }]);
  assert.ok(Math.abs(measureFrame(vila).rail - measureFrame(grund).rail) >= 8, 'measureFrame flyttar sig inom bandet');
  assert.equal(relingAv(vila).y, 801); assert.equal(relingAv(grund).y, 801);
  // Inget band: ingen reling.
  assert.equal(relingAv(band([])).y, null);
  // Ett utsnitt som täcker fönstret ger samma rad som hela rutan.
  const ut = vila.subarray(560 * W * 3, 1040 * W * 3);
  assert.equal(relingAv(ut, { forsta: 560 }).y, 801);
  assert.throws(() => relingAv(vila.subarray(700 * W * 3, 1040 * W * 3), { forsta: 700 }), /täcker inte fönstret/);
});

test('dealerns ram är identitet när VILA eller referensbilden klarade spärren, annars bär den grundloopens rest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-ram-'));
  const ctx = ctxFor(dir), steg = join(ctx.roots.nyDealer, 'kalle', 'snabblage', '05-dealer'), vila = join(ctx.roots.nyDealer, 'kalle', 'vila');
  await mkdir(steg, { recursive: true }); await mkdir(vila, { recursive: true });
  const fil = join(vila, 'kalle_vila_andning_01.mp4'); await writeFile(fil, 'grundloop');
  const sha256 = createHash('sha256').update('grundloop').digest('hex');
  const delsteg = async d => { await writeFile(join(steg, 'delsteg.json'), JSON.stringify(d)); return leveransRam(ctx); };
  const forsok = godkand => ({ referensbild: { forsok: [{ inramning: { godkand: false } }, { inramning: { godkand } }] } });
  // Ett relingsomslag på 33 px i grundloopen fast referensbilden klarade spärren: identitet, inte en ram på 33 px.
  assert.deepEqual(await delsteg({ ...forsok(true), grundloop: { sha256, rest: 33 } }), { s: 1, tx: 0, ty: 0, rest: 33, identitet: 'referensbilden klarade spärren mot filmbanken' });
  assert.deepEqual(await delsteg({ ...forsok(false), grundloop: { sha256, rest: 33, ramIdentitet: 'VILA klarar spärren mot filmbanken' } }), { s: 1, tx: 0, ty: 0, rest: 33, identitet: 'VILA klarar spärren mot filmbanken' });
  // Arga Clownen: referensbilden låg fel och blocken var redan beställda, VILA likaså: ramen bär resten.
  assert.deepEqual(await delsteg({ ...forsok(false), grundloop: { sha256, rest: 64, ramIdentitet: null } }), { s: 1, tx: 0, ty: -64, rest: 64 });
  assert.equal(ramIdentitetSkal({}, { godkand: true }), 'VILA klarar spärren mot filmbanken');
  assert.equal(ramIdentitetSkal({}, { godkand: false }), null);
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

/**
 * Dealer Factory som fake: keyframe skriver nästa bild ur listan och sätter state.keyframe som fabriken gör; split
 * --keyframe läser in en färdig bild (use_keyframe) utan beställning. calls: beställda bilder, installs: inlästa.
 */
function fakeFactory(dir, rails, { blocks = {} } = {}) {
  const out = join(dir, 'df', 'kalle'), state = { keyframe: {}, blocks }, calls = [], installs = [];
  return { out, calls, installs, state: async () => structuredClone(state), set: keyframe => { state.keyframe = keyframe; },
    async cli(args) {
      if (args[0] === 'split') {
        const src = args[args.indexOf('--keyframe') + 1], file = join(out, 'generated', 'dealer_keyframe.png');
        installs.push(src);
        await mkdir(join(out, 'generated'), { recursive: true });
        await writeFile(file, await readFile(src));
        state.keyframe = { source: 'provided', providedFrom: src, sha256: createHash('sha256').update(await readFile(file)).digest('hex'), file };
        return;
      }
      calls.push(args[0]);
      assert.equal(args[0], 'keyframe');
      assert.ok(!args.includes('--keyframe'), 'keyframe --keyframe beställer också en ny bild');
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
  // Två bilder med figuren drygt 25 % för lång (skalan under 0,85: ingen korrigering), sedan rätt (740): tre bilder,
  // var och en med sitt eget jobb-id i journalen.
  const a = await run([{ rail: 900, sko: 928 }, { rail: 895, sko: 923 }, { rail: 740, sko: 768 }]);
  assert.ok(a.out.sha256, JSON.stringify(a.out));
  assert.deepEqual(a.ctx.journal.rows.filter(row => row.typ === 'BETALT').map(row => row.jobb), ['dealer-referensbild', 'dealer-referensbild-2', 'dealer-referensbild-3']);
  assert.deepEqual(a.delsteg.referensbild.forsok.map(row => row.godkand), [false, false, true]);
  assert.ok(Math.abs(a.delsteg.referensbild.forsok[0].inramning.rest - 160) <= 1);
  assert.match(a.delsteg.referensbild.forsok[0].korrigering.orsak, /skalan 0,78\d ligger utanför 0,85–1,15/);
  assert.equal(a.F.installs.length, 0);
  // Alla sex fel och ingen går att korrigera: stopp med en begriplig mening och varför, inga fler bilder och inga block.
  const b = await run(Array.from({ length: REFERENS_FORSOK }, () => ({ rail: 900, sko: 928 })));
  assert.equal(b.out.stopp.status, 'stoppad');
  assert.match(b.out.stopp.note, /hamnade fel mot bordet i alla 6 försök.*Inga block är beställda\. Korrigeringen gick inte \(1: skalan 0,78\d ligger utanför/);
  assert.equal(b.F.calls.length, REFERENS_FORSOK); assert.equal(b.F.installs.length, 0);
  // Skon fel men relingen, hjässan och fingertopparna rätt: inget att korrigera, en ny bild.
  const c = await run([{ rail: 740, sko: 800 }, { rail: 741, sko: 769 }]);
  assert.ok(c.out.sha256); assert.equal(c.F.calls.length, 2);
  // Blocken är redan beställda (en levererad dealer): ingen ny bild, resten bärs av dealerns ram.
  const d = await run([{ rail: 804, sko: 832 }], { blocks: { block_01: { taskId: 'task-b1', status: 'SUCCEEDED' } }, forbestalld: true });
  assert.ok(d.out.sha256); assert.equal(d.F.calls.length, 1); assert.equal(d.F.installs.length, 0, 'blocken finns: ingen korrigering');
  // Utan send: en underkänd bild som inte går att korrigera planerar nästa, inget skickas.
  const e = await run([{ rail: 900, sko: 928 }], { forbestalld: true, ctx: { send: false } });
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

test('bordsstandarden äger filmbankens reling: FILMBANK_BORDSKANT är standardens rad 737 av 1920', async () => {
  const { TABLE_STANDARD } = await import('../../../packages/presentation/contracts/table-standard.mjs');
  assert.equal(FILMBANK_BORDSKANT, TABLE_STANDARD.rail.row);
  assert.equal(TABLE_STANDARD.rail.rows, 1920);
  assert.ok(Math.abs(TABLE_STANDARD.rail.y - 737 / 1920) < 1e-6);
});

// Korrigera före neka (Jakob 7 nov 2026): en glidning eller förskjutning inom taket flyttas bort ruta för ruta.
test('korrigeringen: inom toleransen ingenting, en förskjutning eller glidning upp till 24 px flyttas ruta för ruta, längre nekas', () => {
  const rel = ys => ys.map((y, i) => ({ ruta: i * 4, y }));
  assert.equal(KORRIGERING_TAK, 24);
  assert.equal(SKALA_GRANS, 0.025);
  // Inom 4 px mot VILA och 4 px spännvidd: ingen flytt (Orbits kliar-huvud 738–742 mot VILA 738).
  assert.deepEqual(relingsKorrigering(rel([738, 742, 740]), 738, 9), { atgard: 'ingen' });
  // 9 px fel mot VILA i hela klippet: flyttas 9 px upp i varje ruta.
  const nio = relingsKorrigering(rel([749, 749, 749]), 740, 9);
  assert.equal(nio.atgard, 'flytta'); assert.deepEqual(nio.ty, Array(9).fill(-9));
  // Clownens pos3-i: 801 → 777 (24 px, precis på taket) mot VILA 801; mellan mätpunkterna interpoleras flytten.
  const pos3 = relingsKorrigering(rel([801, 799, 790, 777, 777]), 801, 17);
  assert.equal(pos3.atgard, 'flytta'); assert.equal(pos3.min, 0); assert.equal(pos3.max, 24);
  assert.deepEqual(pos3.ty.slice(0, 5), [0, 1, 1, 2, 2]);
  assert.equal(pos3.ty[16], 24);
  // pos4-i: stilla på 777, 24 px från VILA: flyttas 24 px ned.
  assert.deepEqual(relingsKorrigering(rel([777, 777, 777]), 801, 9).ty, Array(9).fill(24));
  // Över taket (Palma Man 823 mot 740) och en ruta utan reling nekas.
  assert.match(relingsKorrigering(rel([801, 790, 770]), 801, 9).orsak, /upp till 31 px från VILA:s 801 \(högst 24 korrigeras\)/);
  assert.match(relingsKorrigering([{ ruta: 0, y: 801 }, { ruta: 4, y: null }], 801, 5).orsak, /ingen bordskant i ruta 4/);
  // En felläst mätpunkt (ett relingsomslag på 30 px mitt i ett stilla klipp) flyttar inga pixlar: medianen över tre punkter.
  const omslag = relingsKorrigering(rel([749, 749, 719, 749, 749]), 740, 17);
  assert.deepEqual([...new Set(omslag.ty)], [-9]);
});

test('korrigeringens ffmpeg-uttryck: förskjutningen per ruta som steg, och skalan mot VILA och REDO där rutan ligger närmast', () => {
  assert.equal(cropUttryck([3, 3, 4, 4, 2], 8), '8-(3+gte(n,2)*1-gte(n,4)*2)');
  assert.equal(cropUttryck([-9, -9], 12), '12-(-9)');
  // Skalan: spelets scaleBetween (median av hjässa→reling, huvudbredd, huvudhöjd); bästa rutan och referensen räknas.
  const vila = { crownToRail: 590, headWidth: 160, headHeight: 220 }, redo = { crownToRail: 560, headWidth: 150, headHeight: 220 };
  const skala = f => ({ crownToRail: 590 / f, headWidth: 160 / f, headHeight: 220 / f });
  assert.equal(skalaMot([vila], [skala(1.02)]).skala, 1.02);
  assert.equal(skalaMot([vila], [skala(1.04), skala(1.03)]).avvikelse, 0.03);
  // En ruta vid skon (REDO) mäts mot REDO och inte som en skalskillnad mot VILA.
  assert.equal(skalaMot([vila, redo], [redo]).skala, 1);
  assert.equal(skalaMot([], [skala(1)]), null);
  assert.equal(skalaMot([vila], [null]), null);
  // Hjässa→reling räknas också (den större avvikelsen): Empas block_03 ruta 59 (REDO, huvudet vridet mot skon) ger spelets
  // median 0,991 mot REDO (hjässa→reling 0,949, huvudbredden 1,063, huvudhöjden 0,991), men dealern når 32 px högre över
  // bordet än i REDO (626 mot 594). Utan reling i rutan räknas spelets median ensam.
  const empaVila = { crownToRail: 595, headWidth: 205, headHeight: 202 }, empaRedo = { crownToRail: 594, headWidth: 201, headHeight: 210 };
  const r59 = skalaMot([empaVila, empaRedo], [{ crownToRail: 626, headWidth: 189, headHeight: 212 }]);
  assert.ok(r59.avvikelse > 0.045 && r59.hjassaReling < 0.952, JSON.stringify(r59));
  const utanReling = skalaMot([empaVila, empaRedo], [{ crownToRail: null, headWidth: 189, headHeight: 212 }]);
  assert.ok(utanReling.avvikelse < 0.025 && !('hjassaReling' in utanReling), JSON.stringify(utanReling));
  // Filmbankens PAOW i REDO (block_03 ruta 59) mot VILA.png och REDO (block_01 ruta 60): 1,000.
  const paow = skalaMot([{ crownToRail: 585, headWidth: 217.8, headHeight: 256 }, { crownToRail: 583, headWidth: 215, headHeight: 246 }], [{ crownToRail: 583, headWidth: 215, headHeight: 245 }]);
  assert.ok(paow.avvikelse <= 0.005, JSON.stringify(paow));
});

test('en mätpunkt utan bordskant mellan två mätta fylls, och korrigeringen nekar den inte längre', () => {
  const rel = ys => ys.map((y, i) => ({ ruta: i * 4, y }));
  // Empas omgjorda pos6-iv: ruta 12 utan band, 738 i ruta 8 och 16.
  const a = fyllReling(rel([739, 738, 738, null, 738]));
  assert.deepEqual(a.fyllda, [12]); assert.deepEqual(a.saknas, []); assert.deepEqual(a.reling[3], { ruta: 12, y: 738, fylld: true });
  // Mellan två olika grannar interpoleras raden; två i rad, en ände och grannar längre isär än toleransen fylls inte.
  assert.equal(fyllReling(rel([740, null, 744])).reling[1].y, 742);
  assert.deepEqual(fyllReling(rel([738, null, null, 738])).saknas, [4, 8]);
  assert.deepEqual(fyllReling(rel([null, 738])).saknas, [0]);
  assert.deepEqual(fyllReling(rel([738, null, 750])).saknas, [4]);
  // Korrigeringen: ett hål mitt i en förskjutning på 9 px flyttas som resten, ett hål i änden nekas som förut.
  const nio = relingsKorrigering(rel([749, 749, null, 749, 749]), 740, 17);
  assert.equal(nio.atgard, 'flytta'); assert.deepEqual([...new Set(nio.ty)], [-9]);
  assert.match(relingsKorrigering(rel([749, 749, null]), 740, 9).orsak, /ingen bordskant i ruta 8/);
});

test('passningen efter korrigeringen: ett klipp som låg 9 px fel mäts som identitet mot grundloopen, samma referens för hela serien', { skip: spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0 && 'ffmpeg saknas', timeout: 180_000 }, async () => {
  const { korrigeraKlipp, vilaReferens } = await import('../pipelines/snabblage/lib/klippkontroll.mjs');
  const { measureClipFitFiles } = await import('../../../packages/presentation/server/clip-fit-measurement.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'snabb-korr-passning-')), ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }, log: () => {} };
  const mp4 = (file, opts, n = 6) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '24', '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-bf', '0', file],
    { input: Buffer.concat(Array.from({ length: n }, () => pose(opts))), maxBuffer: 1 << 27 }); assert.equal(r.status, 0, String(r.stderr)); return file; };
  const ref = await vilaReferens(ctx, await png(join(dir, 'kalle_vila.png'), {}));
  const bas = mp4(join(dir, 'grundloop.mp4'), {}), variant = mp4(join(dir, 'variant.mp4'), { dy: 9 }), original = join(dir, 'original.mp4');
  const mat = clipPath => measureClipFitFiles({ clipPath, referencePath: bas, frame: { s: 1, tx: 0, ty: 0 }, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe',
    clip: { metadata: { kind: 'action', eventId: 'deal.seat1', startPose: 'VILA', endPose: 'VILA', label: 'variant' }, timing: { fps: 24, frameCount: 6 }, isReference: false } });
  const k = await korrigeraKlipp(ctx, variant, { ...ref, original });
  assert.equal(k.status, 'korrigerad', k.orsak); assert.equal(k.px.max, -9);
  const [, , fore] = (await mat(original)).sourceFit.fits[0], efter = (await mat(variant)).sourceFit.fits[0];
  assert.ok(Math.abs(fore) >= 6, `före: ty ${fore}`);
  assert.deepEqual(efter, [1, 0, 0]);
});

// Klippkontroll v4: kroppens bredd (upplysning), spelets passning och en klippände efter den (Empa 2026-11-07).
test('the body width, the game\'s clip fit and an end after it: crown→rail and the crown row count, the shoulders are information', () => {
  const W = 1080, H = 1920, rgb = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) rgb.set([40, 200, 70], i * 3);
  // En mörk kropp x 300–779 från rad 150; en arm (x 780–799) med ett glapp på 2 px räknas med, ett glapp på 10 px inte.
  for (let y = 150; y < 740; y++) for (let x = 300; x < 780; x++) rgb.set([30, 30, 30], (y * W + x) * 3);
  for (let y = 470; y < 490; y++) for (let x = 782; x < 800; x++) rgb.set([30, 30, 30], (y * W + x) * 3);
  for (let y = 600; y < 620; y++) for (let x = 790; x < 820; x++) rgb.set([30, 30, 30], (y * W + x) * 3);
  assert.equal(kroppsbredd(rgb, 400), 479);
  assert.equal(kroppsbredd(rgb, 480), 499);
  assert.equal(kroppsbredd(rgb, 610), 479);
  assert.equal(kroppsbredd(rgb, 3), null);
  assert.deepEqual([AXEL_RAD, HJASSA_GRANS, [...PASSNING_SKALA]], [330, 10, [0.95, 1.05]]);
  const vila = { crown: 144, crownToRail: 595, headWidth: 205, headHeight: 202, axlar: 494.4 };
  // Passningen: identitet inom dödzonen, Empas första block_03 (0,9535) rättas, under 0,95 omätt.
  assert.deepEqual(passningSkala(vila, { crownToRail: 596, headWidth: 207, headHeight: 203 }), { matt: 0.9951, skala: 1, omatt: false });
  assert.deepEqual(passningSkala(vila, { crownToRail: 624, headWidth: 194.6, headHeight: 216 }), { matt: 0.9535, skala: 0.9535, omatt: false });
  assert.equal(passningSkala(vila, { crownToRail: 640, headWidth: 215, headHeight: 220 }).omatt, true);
  assert.deepEqual(passningSkala(null, null), { matt: null, skala: 1, omatt: false });
  // Empas pos5-iv slut: inom gränserna (hjässan 7 px, hjässa→reling 1,2 %); axlarna 0,9118 står som upplysning.
  const slut = andeMot(vila, { crown: 150, crownToRail: 588, headWidth: 184.6, headHeight: 210, axlar: 450.8 }, 'VILA');
  assert.deepEqual([slut.axlar, slut.hjassaPx, slut.fel], [0.9118, 7, []]);
  // Efter passningen 0,9535 ligger hennes första block_03:s slut rätt; utan den 5 % och 29 px fel.
  const b03 = { crown: 114, crownToRail: 624, headWidth: 194.6, headHeight: 216 };
  assert.deepEqual(andeMot(vila, b03, 'VILA', { skala: 0.9535 }).fel, []);
  assert.deepEqual(andeMot(vila, b03, 'VILA').fel.map(t => t.split(' ')[0]), ['hjässa→reling', 'hjässan']);
  // REDO: bara hjässa→reling (huvudet vridet mot skon, armen vid axelraden).
  assert.deepEqual(andeMot(vila, { crown: 160, crownToRail: 582, headWidth: 185, headHeight: 222 }, 'REDO').fel, []);
  assert.match(andeMot(vila, { crown: 120, crownToRail: 620, headWidth: 205, headHeight: 202, axlar: 494 }, 'REDO').fel[0], /^hjässa→reling 0\.9597 efter passningen/);
  // En lodrät förskjutning (relingen och hjässan lika långt) är ingen hjässavvikelse: hjässans rad mäts mot relingen.
  assert.equal(andeMot(vila, { ...vila, crown: 153 }, 'VILA').hjassaPx, 0);
  assert.equal(andeMot(vila, null, 'VILA'), null);
});

test('the clip check simulates the same clip-fit limits as the delivery fit (passning.mjs)', async () => {
  const { PASSNING_GRANS } = await import('../pipelines/snabblage/lib/passning.mjs');
  const { FIT_DEAD_ZONE } = await import('../../../packages/presentation/contracts/clip-fit-measure.mjs');
  assert.deepEqual([...PASSNING_SKALA], PASSNING_GRANS.skala);
  assert.equal(SKALA_GRANS, FIT_DEAD_ZONE.scale);
});
