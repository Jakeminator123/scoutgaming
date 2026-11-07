// Grön enhet i snabbläget (lib/gronenhet.mjs, lib/py/gron_enhet.py): skärmens och bordets gröna blir exakt nyckelgrönt
// före spelets nyckel, och grönaktiga detaljer inne i dealern får högst 0,02 grönt överskott (skyddet). Rutorna är
// syntetiska (ffmpeg kodar rutor som provet ritar): grön skärm, en ljusare reling och bordsrand, en figur med en hand på
// bordet och en mörk kontaktskugga runt handen, och en liten grön ö (tänder) inne i figuren. Inget betalt, inga klipp i repot.
// Kräver ffmpeg och Python med numpy och scipy (workerns image har dem); utan dem hoppas proven över.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keyAlpha, measureFrame } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { GRON_ENHET_PY, gronEnhet, gronLage, markeraForarbetade, noteraGronEnhet } from '../pipelines/snabblage/lib/gronenhet.mjs';
import { relingAv } from '../pipelines/snabblage/lib/inramning.mjs';
import { kontrolleraKlipp } from '../pipelines/snabblage/lib/klippkontroll.mjs';
import { probe } from '../pipelines/snabblage/lib/matning.mjs';
import { indataSha, normaliseraIndata } from '../pipelines/snabblage/lib/planera.mjs';
import { readJson, sha256File } from '../pipelines/snabblage/lib/util.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const python = ['python3', 'python'].find(p => spawnSync(p, ['-c', 'import numpy, scipy'], { stdio: 'ignore' }).status === 0) ?? null;
const skip = !hasFfmpeg ? 'ffmpeg saknas' : !python ? 'Python med numpy och scipy saknas' : false;
const W = 1080, H = 1920;
const GRON = [40, 200, 70], BORD = [50, 215, 80], RELING = [90, 235, 110], TOPP = [100, 250, 120];
const SKJORTA = [150, 60, 60], HUD = [200, 150, 120], SKUGGA = [10, 45, 15], TAND = [136, 166, 121];
const PLAGG = [100, 150, 90], MORKGRONT = [15, 45, 18];
const FIGUR = { x0: 300, x1: 780, y0: 150, y1: 740 }, HAND = { x0: 460, x1: 600, y0: 758, y1: 816 }, KANT = 4, RAIL = 740;
const ON = { x0: 520, x1: 560, y0: 300, y1: 320 };

/**
 * En ruta: grön skärm, relingsband (18 rader från RAIL) och ljusare bord under det, en figur (skjorta) ovanför relingen, en
 * hand på bordet med en mörkgrön kontaktskugga (KANT px) runt sidorna och nederkanten, och en tandfärgad ö i figuren.
 * plagg: ett grönt plagg (inte nyckelgrönt, men mer än 0,05 över skyddets gräns) inne i figuren; mork: ett mörkgrönt plagg
 * längs figurens vänstra sida, i kontakt med skärmen.
 */
function ruta({ plagg = false, mork = false } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgb.set(c, (y * W + x) * 3); };
  fill(0, 0, W, H, GRON);
  fill(0, RAIL + 18, W, H, BORD);
  fill(0, RAIL, W, RAIL + 18, RELING);
  fill(0, RAIL + 3, W, RAIL + 6, TOPP);
  fill(FIGUR.x0, FIGUR.y0, FIGUR.x1, FIGUR.y1, SKJORTA);
  fill(ON.x0, ON.y0, ON.x1, ON.y1, TAND);
  if (plagg) fill(340, 450, 740, 700, PLAGG);
  if (mork) fill(FIGUR.x0, FIGUR.y0, FIGUR.x0 + 40, FIGUR.y1, MORKGRONT);
  fill(HAND.x0 - KANT, HAND.y0, HAND.x1 + KANT, HAND.y1 + KANT, SKUGGA);
  fill(HAND.x0, HAND.y0, HAND.x1, HAND.y1, HUD);
  return rgb;
}
/** Kodar rutorna som fabrikens klipp (24 fps, H.264 yuv420p, med B-rutor som aleph2-blocken). */
function klipp(file, n, opts) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '24', '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv420p', file],
    { input: Buffer.concat(Array.from({ length: n }, () => ruta(opts))), maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const avkoda = (file, n = 0) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n})`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, String(r.stderr));
  return r.stdout;
};
const px = (rgb, x, y) => [...rgb.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
const nara = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const overskott = ([r, g, b]) => (g - Math.max(r, b)) / 255;
const ctx = loggar => ({ tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python }, log: t => loggar.push(t) });
const skugga = (x, y) => y >= HAND.y0 && y < HAND.y1 + KANT && x >= HAND.x0 - KANT && x < HAND.x1 + KANT && !(y < HAND.y1 && x >= HAND.x0 && x < HAND.x1);
const iRekt = (r, x, y, m = 0) => x >= r.x0 - m && x < r.x1 + m && y >= r.y0 - m && y < r.y1 + m;

test('förarbetet: skuggan och relingens ljusa rand blir nyckelgröna, figuren och relingens rad är oförändrade, och formatet är kedjans', { skip, timeout: 300_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-gron-'));
  const orig = klipp(join(dir, 'orig.mp4'), 3);
  const fil = klipp(join(dir, 'pos1.mp4'), 3);
  const loggar = [];
  const rad = await gronEnhet(ctx(loggar), fil, { original: join(dir, 'original', 'pos1.mp4') });
  assert.equal(rad.status, 'forarbetad', rad.orsak);
  assert.equal(sha256File(join(dir, 'original', 'pos1.mp4')), sha256File(orig), 'originalet sparas oförändrat');
  assert.deepEqual(loggar, []);
  const fore = avkoda(orig), efter = avkoda(fil), key = rad.nyckel;
  assert.ok(nara(key, GRON, 3) || nara(key, BORD, 3), `nyckelgrönt ${key} (medianen av skärmen och bordet)`);
  // Kontaktskuggan: mörka pixlar som spelets nyckel visar (alfa > 0,3, luma < 0,25) runt handen, före och efter.
  const morka = rgb => { let n = 0; for (let y = HAND.y0; y < HAND.y1 + KANT; y++) for (let x = HAND.x0 - KANT; x < HAND.x1 + KANT; x++) if (skugga(x, y)) { const [r, g, b] = px(rgb, x, y); if (keyAlpha(r, g, b) > 0.3 && (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.25) n++; } return n; };
  assert.ok(morka(fore) > 800, `skuggan före ${morka(fore)}`);
  assert.ok(morka(efter) <= 10, `skuggan efter ${morka(efter)}`);
  assert.ok(nara(px(efter, HAND.x0 - 2, 790), key, 8) && nara(px(efter, 530, HAND.y1 + 2), key, 8), 'skuggan är nyckelgrön');
  // Relingens ljusa rand och bordet blir nyckelgröna utanför relingens mätkolumner; i kolumnerna är de orörda.
  assert.ok(nara(px(efter, 250, RAIL + 12), key, 6), `relingen vid x 250: ${px(efter, 250, RAIL + 12)}`);
  assert.ok(nara(px(efter, 250, 1200), key, 6), `bordet: ${px(efter, 250, 1200)}`);
  assert.ok(nara(px(efter, 80, RAIL + 12), px(fore, 80, RAIL + 12), 6) && !nara(px(efter, 80, RAIL + 12), key, 6), `vänster mätkolumn orörd: ${px(efter, 80, RAIL + 12)}`);
  assert.ok(nara(px(efter, 1000, RAIL + 12), px(fore, 1000, RAIL + 12), 6) && !nara(px(efter, 1000, RAIL + 12), key, 6), `höger mätkolumn orörd: ${px(efter, 1000, RAIL + 12)}`);
  // Relingens rad: samma före och efter, i relingAv (klippkontrollen och inramningen), measureFrame (passningen) och klippkontrollen.
  assert.equal(relingAv(efter).y, relingAv(fore).y);
  assert.ok(Math.abs(relingAv(fore).y - RAIL) <= 1, `relingAv ${relingAv(fore).y}`);
  assert.equal(measureFrame(efter).rail, measureFrame(fore).rail);
  const [kf, ke] = [await kontrolleraKlipp(ctx([]), orig), await kontrolleraKlipp(ctx([]), fil)];
  assert.deepEqual([ke.reling.min, ke.reling.max], [kf.reling.min, kf.reling.max]);
  assert.equal(ke.godkand, true, ke.fel?.join('; '));
  // Figurens kontur (spelets nyckel, alfa > 0,5): ingen ny opak pixel, och det som blev genomskinligt ligger i skuggan.
  let nya = 0, borta = 0, bortaUtanforSkugga = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = keyAlpha(...px(fore, x, y)) > 0.5, b = keyAlpha(...px(efter, x, y)) > 0.5;
    if (b && !a) nya++;
    if (a && !b) { borta++; if (!(skugga(x, y) || (iRekt(HAND, x, y, KANT + 2) && !iRekt(HAND, x, y, -2)))) bortaUtanforSkugga++; }
  }
  assert.equal(nya, 0, 'ingen ny opak pixel');
  assert.ok(borta > 800, `skuggan blev genomskinlig (${borta})`);
  assert.equal(bortaUtanforSkugga, 0, 'figuren och handen är oförändrade');
  // Ön (tänder, överskott 0,12): skyddet sänker den till högst 0,02 + kodningen, och R och B står kvar.
  const tand = px(efter, 540, 310);
  assert.ok(overskott(tand) <= 0.03, `tändernas överskott ${overskott(tand)}`);
  assert.ok(Math.abs(tand[0] - TAND[0]) <= 4 && Math.abs(tand[2] - TAND[2]) <= 4, `tänderna ${tand}`);
  assert.ok(nara(px(efter, 540, 600), px(fore, 540, 600), 2), 'skjortan orörd');
  // Formatet: samma rutantal, 24 fps, H.264 yuv420p utan B-rutor och utan ljud.
  const info = await probe({ tools: { ffprobe: 'ffprobe' } }, fil);
  assert.deepEqual([info.frames, info.fps, info.codec, info.pixFmt, info.audioStreams, info.width, info.height], [3, 24, 'h264', 'yuv420p', 0, W, H]);
  const bf = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=has_b_frames', '-of', 'csv=p=0', fil]).stdout.toString().trim();
  assert.equal(bf, '0');
  assert.ok(rad.msPerRuta > 0 && rad.rutor === 3);
  // Redan förarbetat (samma version och bytes): inget görs om.
  assert.equal(await gronEnhet(ctx([]), fil, { tidigare: rad }), rad);
});

test('utan skydd: den gröna ön inne i figuren lämnas orörd', { skip, timeout: 300_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-gron-utan-'));
  const orig = klipp(join(dir, 'orig.mp4'), 2), fil = klipp(join(dir, 'vila.mp4'), 2);
  const rad = await gronEnhet(ctx([]), fil, { skydd: false });
  assert.equal(rad.status, 'forarbetad', rad.orsak);
  assert.equal(rad.skydd, false);
  const fore = avkoda(orig), efter = avkoda(fil);
  for (const [x, y] of [[540, 310], [525, 303], [555, 317]]) assert.ok(nara(px(efter, x, y), px(fore, x, y), 3), `ön vid ${x},${y}: ${px(efter, x, y)} mot ${px(fore, x, y)}`);
  assert.ok(overskott(px(efter, 540, 310)) > 0.1, 'ön är kvar grönaktig');
  assert.ok(nara(px(efter, HAND.x0 - 2, 790), rad.nyckel, 8), 'skuggan är ändå nyckelgrön');
});

test('reservvägen: ett grönt plagg fäller skyddets spärr och klippet lämnas oförändrat med en loggrad; utan skydd förarbetas det', { skip, timeout: 300_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-gron-sparr-'));
  const fil = klipp(join(dir, 'pos2.mp4'), 2, { plagg: true });
  const fore = sha256File(fil), loggar = [];
  const rad = await gronEnhet(ctx(loggar), fil, { original: join(dir, 'original', 'pos2.mp4') });
  assert.equal(rad.status, 'oforandrad');
  assert.match(rad.orsak, /^spärren P: skyddet ändrar \d+ px mer än 0\.05 i ruta 0 \(högst 20000; ett grönt plagg\?\)$/);
  assert.equal(sha256File(fil), fore, 'klippet är oförändrat');
  assert.equal(rad.sha256, fore);
  assert.match(loggar.join('\n'), /^dealer: grön enhet lämnar pos2\.mp4 oförändrat: spärren P/);
  assert.equal(existsSync(join(dir, 'original', 'pos2.mp4')), false, 'inget original sparas när inget ändras');
  const utan = await gronEnhet(ctx([]), fil, { skydd: false });
  assert.equal(utan.status, 'forarbetad', utan.orsak);
});

test('reservvägen: A-spärren fäller ett mörkgrönt plagg om omfärgningen når djupare än kantzonen (skriptet med --nara 20)', { skip, timeout: 300_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-gron-nara-'));
  const fil = klipp(join(dir, 'pos3.mp4'), 2, { mork: true });
  const kor = extra => JSON.parse(spawnSync(python, ['-I', GRON_ENHET_PY, 'ffmpeg', fil, join(dir, 'ut.mp4'), '--rutor', '2', ...extra], { maxBuffer: 1 << 24 }).stdout.toString().trim().split('\n').pop());
  const djup = kor(['--nara', '20']);
  assert.equal(djup.status, 'oforandrad');
  assert.match(djup.orsak, /^spärren A: ruta 0 färgar om \d+ px innanför dealerns kantzon \(8 px från konturen\)$/);
  assert.equal(existsSync(join(dir, 'ut.mp4')), false, 'ingen fil skrivs');
  // Med kedjans gräns (6 px) förlorar plagget bara sina yttersta 6 px mot skärmen, och spärren håller.
  const kedjan = kor([]);
  assert.equal(kedjan.status, 'forarbetad', kedjan.orsak);
  const efter = avkoda(join(dir, 'ut.mp4'));
  assert.ok(nara(px(efter, FIGUR.x0 + 20, 400), MORKGRONT, 4), `plaggets mitt ${px(efter, FIGUR.x0 + 20, 400)}`);
  assert.ok(nara(px(efter, FIGUR.x0 + 1, 400), kedjan.nyckel, 10), `plaggets kant ${px(efter, FIGUR.x0 + 1, 400)}`);
});

test('leveransen: förteckningen på sha256, klippkartans forarbetad per klipp, dealerns läge och planens skydd', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-gron-lev-'));
  const c = { namn: 'kalle', roots: { nyDealer: dir }, log: () => {} };
  await noteraGronEnhet(c, [{ fil: 'admin_export/klipp/kalle_pos1.mp4', sha256: 'a'.repeat(64), status: 'forarbetad' }, { fil: 'admin_export/klipp/kalle_flip.mp4', sha256: 'b'.repeat(64), status: 'oforandrad', orsak: 'spärren P: …' }], { skydd: true });
  await noteraGronEnhet(c, [{ fil: 'kalle_vila_andning_01.mp4', sha256: 'c'.repeat(64), status: 'forarbetad' }]);
  const doc = await readJson(join(dir, 'kalle', 'gron-enhet.json'));
  assert.equal(Object.keys(doc.klipp).length, 3);
  assert.equal(doc.skydd, true);
  assert.equal(doc.klipp['b'.repeat(64)].orsak, 'spärren P: …');
  const k = { clips: [{ file: 'kalle_pos1.mp4', sha256: 'a'.repeat(64) }, { file: 'kalle_flip.mp4', sha256: 'b'.repeat(64) }, { file: 'kalle_vila_andning_01.mp4', sha256: 'c'.repeat(64) }, { file: 'x.mp4', sha256: 'd'.repeat(64) }],
    bySlot: { 'idle.ready/': [{ file: 'kalle_vila_andning_01.mp4', sha256: 'c'.repeat(64) }] } };
  markeraForarbetade(k, doc);
  assert.deepEqual(k.clips.map(x => x.forarbetad), [true, false, true, false]);
  assert.equal(k.bySlot['idle.ready/'][0].forarbetad, true);
  assert.equal(k.forarbete.gronEnhet.skydd, true);
  assert.match(k.forarbete.gronEnhet.note, /Spelets skuggning styrs inte av flaggan/);
  // Dealerns läge: bara när blocken är förarbetade (nya dealers); befintliga dealers får inga förarbetade klipp inblandade.
  assert.equal(gronLage({}), null);
  assert.equal(gronLage({ efterarbete: { blockSig: 'x' } }), null);
  assert.equal(gronLage({ efterarbete: { gronEnhet: { version: 1, forarbetade: [] } } }), null);
  assert.deepEqual(gronLage({ efterarbete: { gronEnhet: { version: 1, skydd: false, forarbetade: ['block_01'] } } }), { skydd: false });
  // Planen: skyddet är på som standard och fältet finns bara när det stängs av (indata-sha oförändrad för alla andra).
  const bas = { namn: 'kalle', rum: 'r', bord: 'b', stol: 's', dealer: 'd' };
  assert.equal('gronSkydd' in normaliseraIndata(bas), false);
  assert.equal(normaliseraIndata({ ...bas, gronSkydd: false }).gronSkydd, false);
  assert.equal(indataSha(normaliseraIndata({ ...bas, gronSkydd: true })), indataSha(normaliseraIndata(bas)));
});

test('dealersteget kör grön enhet före split och före mätningarna, och omgor bara för förarbetade dealers', async () => {
  const src = (await readFile(new URL('../pipelines/snabblage/lib/dealer.mjs', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  const i = s => { const at = src.indexOf(s); assert.ok(at >= 0, s); return at; };
  assert.ok(i('gron[b.block] = await gronEnhet(') < i("await F.cli(['split', '--name', n])"), 'blocken före split');
  assert.ok(i("await F.cli(['split', '--name', n])") < i('const fabrikKontroll = await klippkontroll('), 'split före klippkontrollen');
  for (const [fore, efter] of [['const gronRad = await gronKandidat(ctx, fil, gron);', 'const m = await dealerklipp(ctx, fil, vila'], ['const gronRad = await gronKandidat(ctx, fil, gronDealer);', 'const m = await dealerklipp(ctx, fil, vila, { regions: { [region'],
    ['const gronRad = await gronKandidat(ctx, fil, gron);\n    // Samma väg', 'const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, refK);\n    const rad = { status'],
    // Korrigeringen (klippkontroll.mjs korrigeraKlipp) efter grön enhet och före mätningarna, så att de mäter levererade bytes.
    ['const korr = await korrigeraKandidat(ctx, fil, refK);', 'const a = await dealerklipp(ctx, fil, s.startBild)'],
    ['const korr = await korrigeraKandidat(ctx, fil, ref);\n    const m = await dealerklipp(ctx, fil, vila, { regions: { hander', 'const inr = await matKlipp(ctx, fil, 120, bank);']]) assert.ok(i(fore) < i(efter), fore);
  assert.ok(i("await F.cli(['split', '--name', n])") < i('await korrigeraFabriken(ctx, { F, ind, ref });'), 'split före korrigeringen');
  assert.ok(i('await korrigeraFabriken(ctx, { F, ind, ref });') < i('const fabrikKontroll = await klippkontroll('), 'korrigeringen före klippkontrollen');
  assert.match(src, /const gron = gronLage\(st\);/);
});

// Renders Standard har en CPU och 2 GB: antalet bildprocesser följer containerns CPU-kvot (cgroup cpu.max), inte värdens
// kärnor, och är högst 4, så att åtta processer med numpy och scipy inte tar workerns minne mitt i ett betalt jobb.
test('bildprocesserna följer CPU-kvoten och är högst fyra', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gron-cpu-')), { writeFile } = await import('node:fs/promises');
  const svar = async innehall => {
    const f = join(dir, 'cpu.max'); await writeFile(f, innehall);
    const r = spawnSync(python, ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(join(GRON_ENHET_PY, '..'))}); import gron_enhet; print(gron_enhet.arbetare(${JSON.stringify(f)}))`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); return Number(r.stdout.trim());
  };
  assert.equal(await svar('100000 100000\n'), 1);
  assert.equal(await svar('250000 100000\n'), 2);
  assert.ok((await svar('max 100000\n')) <= 4);
  assert.ok((await svar('trasig')) <= 4);
});
