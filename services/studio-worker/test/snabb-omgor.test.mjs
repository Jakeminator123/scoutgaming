// Steget omgor för blockklipp: Runway tar ingen aleph2-källa under 2 s (HTTP 400 "Asset duration must be at least 2
// seconds", Arga Clownens pos5 och pos6 2026-11-06). Källan förlängs med blockets följande rutor, kostnaden följer det
// som skickas, en för kort källa stoppas i planeringen, och en avvisad omgörning spärrar inte en ny med andra klipp.
// Inga betalda anrop: bara send:false (planering) och syntetiska klipp (ffmpeg lavfi); proven hoppas över utan ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normaliseraIndata, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { probe } from '../pipelines/snabblage/lib/matning.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';
// Hela modulen (inte namngivna importer), så att proven körs och faller på beteendet också mot koden före rättelsen.
import * as dealer from '../pipelines/snabblage/lib/dealer.mjs';
import { defaultRoots } from '../kinds/snabblage.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const skip = !hasFfmpeg && 'ffmpeg saknas';
const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
const indata = { rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö', bord: 'ask och salvia, bricka',
  stol: 'rostfärgad ull', dealer: 'man 40 år, ljust kort hår, ljusblå randig skjorta, leende' };
const namn = 'arga-clownen';

// Varje ruta har sin egen ljusnivå (ruta n = 20 + 3n), så att en ruta i källan går att känna igen.
const rampa = (file, frames) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'nullsrc=s=96x160:r=24', '-vf', "geq=lum='20+3*N':cb=128:cr=128",
  '-frames:v', String(frames), '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', '-bf', '0', file]);
/** Medelljuset per ruta. */
function ljus(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', 'extractplanes=y,scale=4:4', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 });
  assert.equal(r.status, 0, String(r.stderr));
  const out = [];
  for (let i = 0; i + 16 <= r.stdout.length; i += 16) out.push(r.stdout.subarray(i, i + 16).reduce((a, v) => a + v, 0) / 16);
  return out;
}
/** Medelavvikelse mellan klippets rutor och förlagans rutor från `fran`: under 1 när klippet är just de rutorna. */
const avvikelse = (klipp, forlaga, fran) => klipp.reduce((a, v, i) => a + Math.abs(v - forlaga[fran + i]), 0) / klipp.length;
/** Klippet är förlagans rutor fran … fran + längd − 1 (och inte en ruta förskjutet). */
function arRutorna(klipp, forlaga, fran, text) {
  assert.ok(avvikelse(klipp, forlaga, fran) < 1, `${text}: avviker ${avvikelse(klipp, forlaga, fran)} från rutorna ${fran}–`);
  if (fran + klipp.length < forlaga.length) assert.ok(avvikelse(klipp, forlaga, fran + 1) > 2, `${text}: förskjutet en ruta`);
  if (fran > 0) assert.ok(avvikelse(klipp, forlaga, fran - 1) > 2, `${text}: förskjutet en ruta bakåt`);
}

// block_03 som i PAOW-banken (pos5 21–60, pos5-i 0–60), förkortat till 70 rutor: pos5 förlängd till 49 rutor slutar
// precis vid blockets slut, och pos6 40–79 får inte rum (bara 30 rutor från segmentets start).
const PLAN = { bankId: 'paow-motion-reference-v1', fps: 24, blocks: [{ block: 'block_03', sourcePath: 'motion_blocks/block_03.mp4', frames: 70, segments: [
  { name: 'pos5-i', startFrame: 0, endFrameExclusive: 60, poses: 'VILA→REDO' },
  { name: 'pos5', startFrame: 21, endFrameExclusive: 60, poses: 'REDO→REDO' },
  { name: 'pos6', startFrame: 40, endFrameExclusive: 79, poses: 'REDO→REDO' }] }] };

async function dealerOchBank({ plan = PLAN } = {}) {
  const state = await mkdtemp(join(tmpdir(), 'snabb-omgor-')), roots = defaultRoots({ state });
  const dealer = join(roots.nyDealer, namn);
  await mkdir(join(dealer, 'generated', 'pose'), { recursive: true }); await mkdir(join(dealer, 'admin_export'), { recursive: true });
  for (const pose of ['vila', 'redo']) {
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '1', join(dealer, 'generated', 'pose', `${namn}_${pose}.png`)]);
  }
  await writeFile(join(dealer, 'admin_export', 'filmed_profile.json'), '{}');
  await mkdir(join(roots.bank, 'motion_blocks'), { recursive: true });
  await writeFile(join(roots.bank, 'plan.json'), JSON.stringify(plan));
  await rampa(join(roots.bank, 'motion_blocks', 'block_03.mp4'), plan.blocks[0].frames ?? 70);
  const logs = [];
  const ctx = klipp => ({ namn, roots, tools, send: false, klipp, log: text => logs.push(text) });
  const jobb = id => join(dealer, 'snabblage', 'jobb', id);
  const delsteg = async () => JSON.parse(await readFile(join(dealer, 'snabblage', '05-dealer', 'delsteg.json'), 'utf8').catch(() => '{}'));
  return { roots, dealer, ctx, jobb, delsteg, logs, plan: planera(normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' })) };
}

test('a pos clip shorter than 2 s is sent with the block\'s following frames to 49 frames, and the cost is what is sent', { skip }, async () => {
  // Arga Clownen: pos5 och pos6 är 39 rutor (1,625 s). Förut skickades bara segmentet (avvisat av Runway) för 46/28.
  const t = await dealerOchBank();
  // Förlagan: hela blocket genom samma skärning (klipp skalar till 1080×1920 och ändrar ljusskalan något).
  const blocket = ljus(await dealer._intern.klipp({ tools }, join(t.roots.bank, 'motion_blocks', 'block_03.mp4'), join(t.roots.bank, 'hela.mp4'), 0, 70));
  assert.equal(blocket.length, 70);
  const status = await dealer.omgor(t.ctx(['pos5', 'pos5-i']), { plan: t.plan });
  assert.equal(status.status, 'planerad');
  // pos5 (REDO→REDO, 39 rutor): 49 rutor ur blocket, nyckelbilder REDO vid 0 och 38/24 s (ryms i 2 s). pos5-i (VILA→REDO, 60
  // rutor): REDO-gränsen i ruta 59 = 2,46 s ryms inte i 60 rutor (2 hela sekunder), så källan förlängs till 72 rutor (3 s):
  // blockets 70 rutor och sista rutan två gånger till (nyckelbilder.mjs).
  for (const [id, rutor, forsta, credits, kf, fran] of [['omgor1-pos5', 49, 21, { ovre: 58, forvantat: 56 }, [['redo', 0], ['redo', 0.7917], ['redo', 1.5833]], 49],
    ['omgor1-pos5-i', 72, 0, { ovre: 84, forvantat: 84 }, [['vila', 0], ['redo', 0.875], ['redo', 1.6667], ['redo', 2.4583]], 70]]) {
    const request = JSON.parse(await readFile(join(t.jobb(id), 'request.json'), 'utf8'));
    assert.deepEqual([request.endpoint, request.body.videoUri.$ref, request.body.keyframes.map(k => [k.uri.$ref, k.seconds])], ['/v1/video_to_video', 'video', kf]);
    const info = await probe({ tools }, request.refs.video.path);
    assert.ok(info.durationMs >= 2000, `${id}: källan är ${info.durationMs} ms (${info.frames} rutor), Runway kräver minst 2 s`);
    assert.equal(info.frames, rutor, `${id}: källans rutor`);
    // Varje nyckelbild ryms inom källans längd i hela sekunder (Runway: HTTP 400 annars).
    assert.ok(request.body.keyframes.every(k => k.seconds <= Math.floor(rutor / 24)), id);
    // Klippets rutor är källans första och oförändrade, och förlängningen är blockets följande rutor (sedan sista rutan).
    arRutorna(ljus(request.refs.video.path).slice(0, fran - forsta), blocket, forsta, id);
    // Kostnaden är den för källan som skickas (aleph2 28 credits/s): 49 rutor = 2,04 s ger högst 58, förväntat 56.
    assert.deepEqual(request.credits, credits, id);
    assert.match(request.text, /nyckelbilder (VILA|REDO) 0 s/);
  }
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['pos5', 'aleph2', 58, 56], ['pos5-i', 'aleph2', 84, 84]]);
  assert.deepEqual(dealer.omgorKostnad({ klipp: ['pos5', 'pos5-i'], kandidater: 2, rutor: { pos5: 39, 'pos5-i': 60 } }).map(r => [r.klipp, r.ovre, r.forvantat]),
    [['pos5', 58, 56], ['pos5-i', 70, 56]]);
  assert.deepEqual(dealer.omgorKalla(PLAN.blocks[0], PLAN.blocks[0].segments[1]), { start: 21, rutor: dealer.ALEPH2_MIN_RUTOR, klipp: 39 });
  assert.equal(JSON.parse(await readFile(join(t.jobb('omgor1-pos5'), 'request.json'), 'utf8')).refs.redo.file, `${namn}_redo.png`, 'pos5 börjar i REDO');
  // send:false spärrar ingenting: ingen pågående omgörning sparas av en planering.
  assert.equal((await t.delsteg()).omgor?.pagaende ?? null, null);
});

test('a source under Runway\'s minimum stops in planning with a readable line, before any job is planned', { skip }, async () => {
  const t = await dealerOchBank();
  await assert.rejects(dealer.omgor(t.ctx(['pos5', 'pos6']), { plan: t.plan }), /pos6 \(39 rutor = 1\.625 s\) är kortare än Runways minsta längd 2 s för aleph2.*30 rutor.*inget skickat/);
  assert.equal(existsSync(t.jobb('omgor1-pos5')), false, 'inget jobb planerat');
  assert.equal(existsSync(t.jobb('omgor1-pos6')), false);
  assert.equal((await t.delsteg()).omgor?.pagaende ?? null, null, 'en stoppad planering spärrar ingen ny omgörning');
  // Utan blockets längd i plan.json mäts den skurna källan: blocket ger bara 30 rutor.
  const { frames: _bort, ...utanLangd } = PLAN.blocks[0];
  const u = await dealerOchBank({ plan: { ...PLAN, blocks: [utanLangd] } });
  await assert.rejects(dealer.omgor(u.ctx(['pos6']), { plan: u.plan }), /källan för pos6 blev 30 rutor \(1\.25 s\), under Runways minsta längd 2 s.*inget skickat/);
  assert.equal(existsSync(u.jobb('omgor1-pos6')), false);
});

test('a rejected omgörning does not block a new one with other clips, but one with a job that may be sent does', { skip }, async () => {
  // Läget i Arga Clownen 2026-11-06: omgörning 1 (grundloop, pos5, pos6), grundloopen klar, pos5 och pos6 avvisade (4xx).
  const t = await dealerOchBank();
  const skriv = async (id, status) => { await mkdir(t.jobb(id), { recursive: true }); await writeFile(join(t.jobb(id), 'status.json'), JSON.stringify(status)); };
  await mkdir(join(t.dealer, 'snabblage', '05-dealer'), { recursive: true });
  const korning = { nr: 1, klipp: ['grundloop', 'pos5', 'pos6'], at: '2026-11-06T21:00:00.000Z' };
  await writeFile(join(t.dealer, 'snabblage', '05-dealer', 'delsteg.json'), JSON.stringify({ omgor: { pagaende: korning, senaste: { ...korning, resultat: { pos5: { status: 'rejected' } } } } }));
  for (const c of ['a', 'b']) await skriv(`omgor1-andning-${c}`, { status: 'done' });
  await skriv('omgor1-pos5', { status: 'rejected', avvisningar: 1 });
  // Ett jobb som kan vara skickat och inte hämtat: den gamla omgörningen måste återupptas först.
  await skriv('omgor1-pos6', { status: 'submitted', taskId: 'task-1' });
  await assert.rejects(dealer.omgor(t.ctx(['pos5']), { plan: t.plan }), /omgörning 1 \(grundloop, pos5, pos6\) har jobb som kan vara skickade \(omgor1-pos6 submitted\)/);
  // Avvisat (inget startat, inget debiterat): den gamla avslutas och den nya får nummer 2.
  await skriv('omgor1-pos6', { status: 'rejected', avvisningar: 1 });
  const status = await dealer.omgor(t.ctx(['pos5']), { plan: t.plan });
  assert.deepEqual([status.status, status.nr], ['planerad', 2]);
  assert.equal(JSON.parse(await readFile(join(t.jobb('omgor2-pos5'), 'status.json'), 'utf8')).status, 'planned');
  const d = await t.delsteg();
  assert.equal(d.omgor.pagaende, null);
  assert.deepEqual(d.omgor.klara.map(k => [k.nr, k.klipp.join(',')]), [[1, 'grundloop,pos5,pos6']]);
  assert.match(d.omgor.klara[0].avslutad, /ny omgörning \(pos5\)/);
  assert.deepEqual(d.omgor.klara[0].resultat, { pos5: { status: 'rejected' } });
  assert.ok(t.logs.some(line => /omgörning 1 .* avslutad utan fler anrop/.test(line)));
  // Jobben som hör till en omgörning (de som prövas innan den lämnas).
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['grundloop', 'pos5', 'tillbord'], ['a', 'b'], ['a']), ['omgor1-andning-a', 'omgor1-andning-b', 'omgor1-pos5', 'omgor1-helfigur-a', 'omgor1-tillbord-a-1', 'omgor1-tillbord-a-2', 'omgor1-franbord-a-1', 'omgor1-franbord-a-2']);
});

test('a behaviour clip (beteende:<namn>) is planned as one wan3 candidate from VILA to VILA, also one the dealer does not have yet', { skip }, async () => {
  const t = await dealerOchBank();
  const status = await dealer.omgor(t.ctx(['beteende:nickar', 'pos5']), { plan: t.plan });
  assert.equal(status.status, 'planerad');
  const request = JSON.parse(await readFile(join(t.jobb('omgor1-beteende-nickar'), 'request.json'), 'utf8'));
  assert.deepEqual([request.endpoint, request.body.model, request.body.duration, request.body.promptImage.map(row => row.position)], ['/v1/image_to_video', 'wan3', 5, ['first', 'last']]);
  assert.equal(request.refs.vila.file, `${namn}_vila.png`);
  assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre]), [['beteende:nickar', 'wan3', 100], ['pos5', 'aleph2', 58]]);
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['beteende:nickar', 'pos5'], ['a', 'b'], ['a']), ['omgor1-pos5', 'omgor1-beteende-nickar']);
  // Bara kända vilovarianter; den tysta gesten är inget beteende här.
  assert.equal(dealer.OMGOR_KLIPP.test('beteende:gest'), false);
  assert.equal(dealer.OMGOR_KLIPP.test('beteende:dansar'), false);
});

test('till24 cuts the clip from the start of a longer answer instead of squeezing the whole answer into the clip', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-omgor-till24-')), raw = join(dir, 'svar.mp4'), out = join(dir, 'klipp.mp4');
  await rampa(raw, 49);
  await dealer._intern.till24({ tools }, raw, out, { frames: 39, kalla: 49, w: 96, h: 160 });
  const l = ljus(out);
  assert.equal(l.length, 39);
  arRutorna(l, ljus(raw), 0, 'svarets första 39 rutor');
  // Utan kalla (källan lika lång som klippet) är det som förut: alla svarets rutor.
  await dealer._intern.till24({ tools }, raw, out, { frames: 49, w: 96, h: 160 });
  assert.equal(ljus(out).length, 49);
});

// Hela blocket (Empa 2026-11-07: block_03 växte 4–7 %, alla åtta klipp underkända): block:block_03 planeras som Dealer
// Factory gör blocket (filmbankens källa, referensbilden vid 0 s, samma prompt) med ett nytt seed per omgörning, till
// blockets pris i kostnad.mjs BLOCK; inget av blockets egna klipp får stå i samma omgörning.
test('a whole block (block:block_03) is planned as Dealer Factory makes it, with a new seed and the block price', { skip }, async () => {
  const t = await dealerOchBank();
  const keyframe = join(t.roots.dealerFactory, 'dealer_outputs', namn, 'generated', 'dealer_keyframe.png');
  await mkdir(join(t.roots.dealerFactory, 'dealer_outputs', namn, 'generated'), { recursive: true });
  // Utan referensbild planeras inget.
  await assert.rejects(dealer.omgor(t.ctx(['block:block_03']), { plan: t.plan }), /dealerns referensbild saknas/);
  await writeFile(keyframe, await readFile(join(t.dealer, 'generated', 'pose', `${namn}_vila.png`)));
  const status = await dealer.omgor(t.ctx(['block:block_03']), { plan: t.plan });
  assert.equal(status.status, 'planerad');
  const request = JSON.parse(await readFile(join(t.jobb('omgor1-block_03'), 'request.json'), 'utf8'));
  assert.deepEqual([request.endpoint, request.model, request.body.videoUri.$ref, request.body.keyframes.map(k => [k.uri.$ref, k.seconds]), request.body.outputFormat, request.body.seed],
    ['/v1/video_to_video', 'aleph2', 'video', [['keyframe', 0], ['redo', 0.875], ['redo', 1.6667], ['redo', 2.4583]], 'mp4', 7001]);
  // Referensbilden vid 0 s och dealerns REDO vid blockets REDO-gränser (21, 40, 59); den sista ryms inte i 70 rutor (2 hela
  // sekunder), så blocket skickas förlängt med sin sista ruta till 72 rutor (3 s) och svaret skärs tillbaka i bytBlock.
  assert.deepEqual([request.refs.video.file, request.refs.keyframe.file, request.refs.redo.file], ['omgor1-block_03-kalla.mp4', 'dealer_keyframe.png', `${namn}_redo.png`]);
  assert.equal((await probe({ tools }, request.refs.video.path)).frames, 72);
  assert.match(request.text, /nyckelbilder VILA 0 s, REDO 0,875 s, REDO 1,6667 s, REDO 2,4583 s \(källan förlängd 2 rutor till hela sekunder\)/);
  // Dealer Factorys prompt ordagrant (pipeline.py VIDEO_PROMPT_TEMPLATE, som de omgjorda klippen).
  assert.match(request.body.promptText, /^Replace only the dealer with the exact fictional dealer shown in the keyframe image/);
  // Priset är källan som skickas (granskningen av #1172): här provbankens 70 rutor förlängda till 72 = 3 s. Utan känd
  // källa gäller bankens tabell (PAOW block_03 184 rutor → 192 = 8 s), som är samma tal för de riktiga bankerna.
  assert.deepEqual(request.credits, { ovre: 84, forvantat: 84 });
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['block:block_03', 'aleph2', 84, 84]]);
  assert.deepEqual(dealer.omgorKostnad({ klipp: ['block:block_03'], kandidater: 2 }).map(r => [r.ovre, r.forvantat]), [[224, 224]]);
  assert.deepEqual(dealer.omgorKostnad({ klipp: ['block:block_01', 'block:block_05'], kandidater: 2 }).map(r => [r.klipp, r.ovre, r.forvantat]), [['block:block_01', 280, 280], ['block:block_05', 196, 196]]);
  // Ett nytt seed för varje omgörning; jobbet hör till omgörningen (prövas innan den lämnas, och för om den är klar).
  assert.equal(dealer.blockSeed(2), 7002);
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['pos5', 'block:block_03'], ['a', 'b'], ['a']), ['omgor1-pos5', 'omgor1-block_03']);
  assert.equal(dealer.omgorBlock('block:block_03'), 'block_03'); assert.equal(dealer.omgorBlock('pos5'), null);
  for (const k of ['block:block_01', 'block:block_05']) assert.ok(dealer.OMGOR_KLIPP.test(k), k);
  // block_06–block_10 finns bara i Standard 2 (mönstret tar dem, kedjans banktabell avgör); fel form nekas alltid.
  for (const k of ['block:block_3', 'block_03', 'block:block_100', 'block:block_00']) assert.equal(dealer.OMGOR_KLIPP.test(k), false, k);
  // Ett av blockets klipp i samma omgörning: stoppas i planeringen, inget planerat.
  const u = await dealerOchBank();
  await mkdir(join(u.roots.dealerFactory, 'dealer_outputs', namn, 'generated'), { recursive: true });
  await writeFile(join(u.roots.dealerFactory, 'dealer_outputs', namn, 'generated', 'dealer_keyframe.png'), await readFile(keyframe));
  await assert.rejects(dealer.omgor(u.ctx(['block:block_03', 'pos5']), { plan: u.plan }), /pos5 ingår i block:block_03; ange antingen hela blocket eller klippen/);
  assert.equal(existsSync(u.jobb('omgor1-block_03')), false);
});

// Ett grönt plan med relingsband och en mörk kropp (som klippkontrollens prov), och valfritt draperier i vänster kant.
const W = 1080, H = 1920;
function plan1080({ draperi = false } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (x0, y0, x1, y1, c) => { const rad = Buffer.alloc((x1 - x0) * 3); for (let x = 0; x < x1 - x0; x++) rad.set(c, x * 3); for (let y = y0; y < y1; y++) rad.copy(rgb, (y * W + x0) * 3); };
  fill(0, 0, W, H, [40, 200, 70]); fill(0, 740, W, 758, [90, 235, 110]); fill(0, 743, W, 746, [100, 250, 120]); fill(300, 150, 780, 740, [30, 30, 30]);
  if (draperi) { fill(0, 0, 200, 560, [170, 30, 40]); fill(0, 1040, 200, H, [170, 30, 40]); }
  return rgb;
}
const koda = (file, rutor) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '24', '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-bf', '0', file],
  { input: Buffer.concat(rutor.map(o => plan1080(o))), maxBuffer: 1 << 27 }); assert.equal(r.status, 0, String(r.stderr)); return file; };
const shaAv = async file => createHash('sha256').update(await readFile(file)).digest('hex');

// Det nya blocket in i dealern: fabrikens split (här en ffmpeg-skärning med samma state.json-fält), varje klipp med
// klippkontrollen, ett underkänt klipp får tillbaka det gamla, och utan ett enda godkänt klipp får blocket tillbaka det gamla.
test('a new block replaces the old clip by clip: a passing clip is replaced, a failing one keeps the old, and with none passing the old block stays', { skip, timeout: 240_000 }, async () => {
  const t = await dealerOchBank();
  const out = join(t.roots.dealerFactory, 'dealer_outputs', namn), blocks = join(out, 'generated', 'blocks'), assets = join(out, 'generated', 'assets');
  await mkdir(blocks, { recursive: true }); await mkdir(assets, { recursive: true }); await mkdir(join(t.dealer, 'snabblage', '05-dealer'), { recursive: true });
  const SEG = { 'pos5-i': [0, 8], pos6: [8, 16] };
  const ctx = { namn, roots: t.roots, tools, log: () => {} };
  const F = {
    out,
    state: async () => JSON.parse(await readFile(join(out, 'state.json'), 'utf8').catch(() => '{}')),
    // Fabrikens split --blocks block_03: segmenten ur blockfilen, och assets[seg].sourceBlockSha256 = blockets sha256.
    cli: async args => {
      assert.deepEqual(args, ['split', '--name', namn, '--blocks', 'block_03']);
      const blockFil = join(blocks, 'block_03.mp4'), sha = await shaAv(blockFil), st = await F.state();
      st.assets = st.assets ?? {};
      for (const [seg, [a, b]] of Object.entries(SEG)) {
        await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', blockFil, '-vf', `trim=start_frame=${a}:end_frame=${b},setpts=PTS-STARTPTS`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-bf', '0', join(assets, `${namn}_${seg}.mp4`)]);
        st.assets[seg] = { sourceBlockSha256: sha };
      }
      await writeFile(join(out, 'state.json'), JSON.stringify(st));
    },
  };
  // Det gamla: blocket och två klipp (med draperier, så att de går att känna igen och skilja från de nya).
  const gammalt = koda(join(blocks, 'block_03.mp4'), Array(16).fill({ draperi: true }));
  for (const seg of Object.keys(SEG)) koda(join(assets, `${namn}_${seg}.mp4`), Array(8).fill({ draperi: true }));
  const gamla = { block: await shaAv(gammalt), 'pos5-i': await shaAv(join(assets, `${namn}_pos5-i.mp4`)), pos6: await shaAv(join(assets, `${namn}_pos6.mp4`)) };
  // Filmbankens block (källan) med samma rutantal; svaret: rent i pos5-i, draperier i pos6.
  koda(join(t.roots.bank, 'motion_blocks', 'block_03.mp4'), Array(16).fill({}));
  const svar = koda(join(t.dealer, 'svar.mp4'), [...Array(8).fill({}), ...Array(8).fill({ draperi: true })]);
  const vilaPng = join(t.dealer, 'generated', 'pose', `${namn}_vila.png`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', vilaPng], { input: plan1080() }); assert.equal(r.status, 0);
  const { vilaReferens } = await import('../pipelines/snabblage/lib/klippkontroll.mjs');
  const ref = await vilaReferens(ctx, vilaPng);
  const ersatt = join(t.dealer, 'snabblage', '05-dealer', 'ersatt', 'omgor1');
  await mkdir(ersatt, { recursive: true });
  const s = { block: 'block_03', segment: Object.keys(SEG), kalla: join(t.roots.bank, 'motion_blocks', 'block_03.mp4'), seed: 7001 };
  const efterarbeta = async () => ({ golv: 0, gronRad: null });
  const a = await dealer._intern.bytBlock(ctx, { F, s, j: { output: svar, taskId: 'task-ny' }, pfx: 'omgor1', ersatt, ref, gron: null, efterarbeta });
  assert.deepEqual([a.ersatta, a.nekade, a.godkand], [['pos5-i'], ['pos6'], false]);
  assert.match(a.klipp.pos6.klippkontroll.fel.join('; '), /bakgrunden är inte grön/);
  assert.notEqual(await shaAv(join(assets, `${namn}_pos5-i.mp4`)), gamla['pos5-i'], 'pos5-i är det nya klippet');
  assert.equal(await shaAv(join(assets, `${namn}_pos6.mp4`)), gamla.pos6, 'pos6 har fått tillbaka det gamla');
  assert.notEqual(await shaAv(join(blocks, 'block_03.mp4')), gamla.block, 'blocket är det nya när ett klipp ersattes');
  for (const [fil, sha] of [['block_03.mp4', gamla.block], [`${namn}_pos5-i.mp4`, gamla['pos5-i']], [`${namn}_pos6.mp4`, gamla.pos6]]) assert.equal(await shaAv(join(ersatt, fil)), sha, `ersatt/${fil}`);
  // Ett svar där inget klipp håller: allt det gamla tillbaka, också blocket (säkerhetskopiorna skrivs inte över).
  const daligt = koda(join(t.dealer, 'daligt.mp4'), Array(16).fill({ draperi: true }));
  await writeFile(join(assets, `${namn}_pos5-i.mp4`), await readFile(join(ersatt, `${namn}_pos5-i.mp4`)));
  await writeFile(join(blocks, 'block_03.mp4'), await readFile(join(ersatt, 'block_03.mp4')));
  const b = await dealer._intern.bytBlock(ctx, { F, s, j: { output: daligt, taskId: 'task-2' }, pfx: 'omgor1', ersatt, ref, gron: null, efterarbeta });
  assert.deepEqual([b.ersatta, b.nekade, b.godkand], [[], ['pos5-i', 'pos6'], false]);
  for (const [fil, sha] of [[join(blocks, 'block_03.mp4'), gamla.block], [join(assets, `${namn}_pos5-i.mp4`), gamla['pos5-i']], [join(assets, `${namn}_pos6.mp4`), gamla.pos6]]) assert.equal(await shaAv(fil), sha, fil);
  // Ett svar med fel rutantal ersätter ingenting och klipper inget.
  const kort = koda(join(t.dealer, 'kort.mp4'), Array(12).fill({}));
  const c = await dealer._intern.bytBlock(ctx, { F: { ...F, cli: async () => assert.fail('ingen split') }, s, j: { output: kort, taskId: 'task-3' }, pfx: 'omgor1', ersatt, ref, gron: null, efterarbeta });
  assert.deepEqual([c.ersatta, c.godkand], [[], false]); assert.match(c.orsak, /12 rutor .* filmbankens 16 rutor/);

  // Inramningen som en enskild omgörning (relingen mot filmbanken i dealerns ram, iRam): ett klipp vars bordskant ligger
  // 20 px från ramens rad fälls, och ett underkänt klipp utan gammal kopia (segmentet saknades förut) tas bort i stället
  // för att exporteras med de godkända.
  const ersatt2 = join(t.dealer, 'snabblage', '05-dealer', 'ersatt', 'omgor2');
  await mkdir(ersatt2, { recursive: true });
  await rm(join(assets, `${namn}_pos6.mp4`), { force: true });
  const d = await dealer._intern.bytBlock(ctx, { F, s, j: { output: svar, taskId: 'task-4' }, pfx: 'omgor2', ersatt: ersatt2, ref, gron: null, efterarbeta, iRam: { bordskant: 760, sko: null } });
  assert.deepEqual([d.ersatta, d.nekade], [[], ['pos5-i', 'pos6']]);
  assert.equal(d.klipp['pos5-i'].klippkontroll.godkand, true, 'klippkontrollen godkände, inramningen fällde');
  assert.match(d.klipp['pos5-i'].inramning.fel.join('; '), /bordskanten .* mot filmbankens 760 ± 4/);
  assert.equal(existsSync(join(assets, `${namn}_pos6.mp4`)), false, 'ett underkänt klipp utan gammal kopia tas bort');
  assert.equal(await shaAv(join(assets, `${namn}_pos5-i.mp4`)), gamla['pos5-i']);
  assert.equal(await shaAv(join(blocks, 'block_03.mp4')), gamla.block);
  // I dealerns ram (relingen 740) klarar det rena klippet också inramningen.
  const e = await dealer._intern.bytBlock(ctx, { F, s, j: { output: svar, taskId: 'task-5' }, pfx: 'omgor2', ersatt: ersatt2, ref, gron: null, efterarbeta, iRam: { bordskant: 740, sko: null } });
  assert.deepEqual([e.ersatta, e.nekade], [['pos5-i'], ['pos6']]);
  assert.equal(e.klipp['pos5-i'].inramning.godkand, true, e.klipp['pos5-i'].inramning.fel.join('; '));
  assert.equal(existsSync(join(assets, `${namn}_pos6.mp4`)), false);
});

// Efter ett nytt block: grön enhet-kartan och listan över förarbetade block följer varandra (gronLage, fabrikensGronRader).
test('a new block keeps the green-unity block map and the list of processed blocks in step', async () => {
  const t = await dealerOchBank();
  const steg = join(t.dealer, 'snabblage', '05-dealer');
  await mkdir(steg, { recursive: true });
  await writeFile(join(steg, 'delsteg.json'), JSON.stringify({ efterarbete: { blockSig: 'x', gronEnhet: { skydd: true, block: { block_01: { status: 'forarbetad' }, block_03: { status: 'oforandrad' } }, forarbetade: ['block_01'] } } }));
  const F = { out: join(t.roots.dealerFactory, 'dealer_outputs', namn) };
  await dealer._intern.noteraNyaBlock({ namn, roots: t.roots, tools, log: () => {} }, { F, block: [{ block: 'block_03', ersatta: [], nekade: [], gronRad: { status: 'forarbetad' }, taskId: 't', seed: 7002, sha256: 'a' }] });
  const ea = (await t.delsteg()).efterarbete;
  assert.deepEqual(ea.gronEnhet.forarbetade.sort(), ['block_01', 'block_03']);
  assert.equal(ea.gronEnhet.block.block_03.status, 'forarbetad');
  assert.equal(ea.blockSig, ea.blockSigUt);
  assert.deepEqual(ea.omgjordaBlock.block_03.seed, 7002);
});

// Underlaget för slutposkravet: bara fabrikens egna klipp (inte de som en tidigare omgörning ersatt, annars sänks kravet
// med marginalen vid varje omgörning), och mätningen sparas per klipp och återanvänds när klippet och posebilderna är desamma.
test('the pose requirement uses only the factory\'s own clips and caches each clip\'s measurement by sha256', { skip, timeout: 120_000 }, async () => {
  const t = await dealerOchBank();
  const klipp = join(t.dealer, 'admin_export', 'klipp');
  await mkdir(klipp, { recursive: true });
  for (const seg of ['pos5-i', 'pos5']) await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '4', '-pix_fmt', 'yuv420p', join(klipp, `${namn}_${seg}.mp4`)]);
  const steg = join(t.dealer, 'snabblage', '05-dealer');
  await mkdir(steg, { recursive: true });
  // pos5 ersattes av omgörning 1: det är inget underlag.
  await writeFile(join(steg, 'delsteg.json'), JSON.stringify({ omgor: { klara: [{ nr: 1, ersatt: [`${namn}_pos5.mp4`] }] } }));
  assert.deepEqual(dealer.omgjordaKlipp({ omgor: { klara: [{ ersatt: [`${namn}_pos5.mp4`] }], senaste: { ersatt: [`${namn}_pos6.mp4`] } }, efterarbete: { omgjordaBlock: { block_04: { ersatta: ['pos7'] } } } }, namn).sort(), ['pos5', 'pos6', 'pos7']);
  const ctx = { namn, roots: t.roots, tools, log: () => {} };
  const bankPlan = JSON.parse(await readFile(join(t.roots.bank, 'plan.json'), 'utf8'));
  const bild = { VILA: join(t.dealer, 'generated', 'pose', `${namn}_vila.png`), REDO: join(t.dealer, 'generated', 'pose', `${namn}_redo.png`) };
  const a = await dealer._intern.levereradePosIou(ctx, { bankPlan, bild });
  assert.deepEqual(a.map(r => [r.klipp, r.pose]), [['pos5-i', 'VILA'], ['pos5-i', 'REDO']]);
  assert.ok(a.every(r => r.iou > 0.95), JSON.stringify(a));
  const rel = `admin_export/klipp/${namn}_pos5-i.mp4`, cache = (await t.delsteg()).posIou;
  assert.deepEqual(Object.keys(cache), [rel]);
  // Samma bytes: den sparade mätningen används (här ändrad för hand, så att en ny mätning skulle synas).
  const d = await t.delsteg();
  d.posIou[rel].andar = d.posIou[rel].andar.map(r => ({ ...r, iou: 0.5 }));
  await writeFile(join(steg, 'delsteg.json'), JSON.stringify(d));
  assert.deepEqual((await dealer._intern.levereradePosIou(ctx, { bankPlan, bild })).map(r => r.iou), [0.5, 0.5]);
  // Nya bytes: mäts om.
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '5', '-pix_fmt', 'yuv420p', join(klipp, `${namn}_pos5-i.mp4`)]);
  assert.ok((await dealer._intern.levereradePosIou(ctx, { bankPlan, bild })).every(r => r.iou > 0.95));
});

// Omgörningens slutposkrav: relativt dealerns egna godkända fabriksklipp (dealer.mjs posKrav). Empas mätta ändar
// (dealerklipp-IoU mot posebilden, 2026-11-07): VILA 0,888–0,954 och REDO 0,851–0,941 i de levererade klippen; de omgjorda
// klippen slutade på 0,79 (pos5-v, VILA), 0,878 (pos5, REDO), 0,922 (pos6-iv, VILA) och 0,78 (pos6-v, VILA).
test('the pose requirement of a redone clip follows the dealer\'s own approved factory clips, between 0.82 and 0.94', () => {
  const empa = [0.985, 0.978, 0.888, 0.953, 0.954, 0.984, 0.893, 0.911, 0.917, 0.92].map(iou => ({ pose: 'VILA', iou }))
    .concat([0.984, 0.941, 0.931, 0.851, 0.857].map(iou => ({ pose: 'REDO', iou })));
  const krav = dealer.posKrav(empa);
  assert.deepEqual([krav.VILA, krav.REDO], [0.868, 0.831]);
  assert.deepEqual(krav.underlag, { VILA: { min: 0.888, antal: 10 }, REDO: { min: 0.851, antal: 5 } });
  // Empas omgjorda klipp: pos5 (REDO 0,878) och pos6-iv (VILA 0,922) når kravet, pos5-v och pos6-v (0,79 och 0,78) inte.
  assert.deepEqual([0.79, 0.922, 0.78].map(v => v >= krav.VILA), [false, true, false]);
  assert.equal(0.878 >= krav.REDO, true);
  // Gränserna: aldrig över det gamla kravet 0,94, aldrig under 0,82 (en fel pose ger 0,59–0,80), och utan underlag 0,94.
  assert.equal(dealer.posKrav([{ pose: 'VILA', iou: 0.99 }]).VILA, dealer.POS_IOU_TAK);
  assert.equal(dealer.posKrav([{ pose: 'REDO', iou: 0.6 }]).REDO, dealer.POS_IOU_GOLV);
  assert.deepEqual([dealer.posKrav([]).VILA, dealer.posKrav([]).REDO], [0.94, 0.94]);
  assert.deepEqual([dealer.POS_IOU_TAK, dealer.POS_IOU_GOLV, dealer.POS_IOU_MARGINAL], [0.94, 0.82, 0.02]);
});

// Gesten (Empa 2026-11-07): den tysta gesten i alla tio talfack var ett pekfinger mot läpparna ("sch"). Den görs nu om med
// omgor (klipp ['gest'], wan3, VILA först och sist, en kandidat, 100 credits), med en lugn liten handrörelse vid bordet.
test('the silent gesture is redone with omgor as one wan3 candidate from VILA to VILA, and never points at the mouth', { skip }, async () => {
  const t = await dealerOchBank();
  const status = await dealer.omgor(t.ctx(['gest']), { plan: t.plan });
  assert.equal(status.status, 'planerad');
  const request = JSON.parse(await readFile(join(t.jobb('omgor1-gest'), 'request.json'), 'utf8'));
  assert.deepEqual([request.endpoint, request.body.model, request.body.duration, request.body.promptImage.map(row => row.position)], ['/v1/image_to_video', 'wan3', 5, ['first', 'last']]);
  assert.equal(request.refs.vila.file, `${namn}_vila.png`);
  assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  assert.match(request.body.promptText, /open-palm gesture .* above the table/);
  assert.match(request.body.promptText, /never comes near the face, no finger to the lips/);
  assert.doesNotMatch(request.body.promptText, /points at their own mouth/);
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre]), [['gest', 'wan3', 100]]);
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['gest', 'pos5'], ['a', 'b'], ['a']), ['omgor1-pos5', 'omgor1-gest']);
  assert.ok(dealer.OMGOR_KLIPP.test('gest'));
  assert.equal(dealer.OMGOR_KLIPP.test('beteende:gest'), false);
});

// Granskningen av #1172: gesten och vilovarianterna görs ur VILA med wan3 och behöver ingen filmbank, och ett helt block för
// en dealer utan REDO-bild får inga REDO-nyckelbilder (ett jobb med en saknad referens stod annars i väntar-på-indata).
test('a gesture redo needs no film bank, and a whole block without a REDO image gets no REDO keyframes', { skip }, async () => {
  const t = await dealerOchBank();
  await writeFile(join(t.roots.bank, 'plan.json'), JSON.stringify({ ...PLAN, bankId: 'en-annan-bank' }));
  assert.equal((await dealer.omgor(t.ctx(['gest']), { plan: t.plan })).status, 'planerad');
  await assert.rejects(dealer.omgor(t.ctx(['pos5']), { plan: t.plan }), /filmbank/);
  const u = await dealerOchBank();
  await mkdir(join(u.roots.dealerFactory, 'dealer_outputs', namn, 'generated'), { recursive: true });
  await writeFile(join(u.roots.dealerFactory, 'dealer_outputs', namn, 'generated', 'dealer_keyframe.png'), await readFile(join(u.dealer, 'generated', 'pose', `${namn}_vila.png`)));
  await rm(join(u.dealer, 'generated', 'pose', `${namn}_redo.png`));
  assert.equal((await dealer.omgor(u.ctx(['block:block_03']), { plan: u.plan })).status, 'planerad');
  const request = JSON.parse(await readFile(join(u.jobb('omgor1-block_03'), 'request.json'), 'utf8'));
  assert.deepEqual(request.body.keyframes.map(k => [k.uri.$ref, k.seconds]), [['keyframe', 0]]);
  assert.deepEqual(request.pendingRefs, []);
  assert.equal(JSON.parse(await readFile(join(u.jobb('omgor1-block_03'), 'status.json'), 'utf8')).status, 'planned');
  // Utan förlängning (sista nyckelbilden i ruta 0): blocket ur banken som det är, och priset för dess 70 rutor.
  assert.equal(request.refs.video.file, 'block_03.mp4');
});

// Render 2026-11-07 (Empa, jobben 4535d071 och 4a3e9454): gestens omgörning betalades (wan3 a8e56098, BETALT när svaret
// hämtats) och containern dog sedan i efterarbetet. En ny körning med samma klipp skickar ingenting: jobbet står done med
// svaret på disken, och efterarbetet (till 24 fps, korrigering, IoU och klippkontrollen) går hela vägen till ett avslut.
test('a paid gesture redo whose answer is on disk is finished by the next run without any Runway call', { skip }, async () => {
  const t = await dealerOchBank();
  assert.equal((await dealer.omgor(t.ctx(['gest']), { plan: t.plan })).status, 'planerad');
  // Det betalda svaret som hamtaJobb lämnade det: 30 fps, 150 rutor, VILA hela vägen (en gest utan rörelse räcker här).
  const vila = join(t.dealer, 'generated', 'pose', `${namn}_vila.png`), svar = join(t.jobb('omgor1-gest'), 'output.mp4');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', '30', '-i', vila, '-frames:v', '150', '-vf', 'scale=270:480', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', svar]);
  const status = JSON.parse(await readFile(join(t.jobb('omgor1-gest'), 'status.json'), 'utf8'));
  await writeFile(join(t.jobb('omgor1-gest'), 'status.json'), JSON.stringify({ ...status, status: 'done', taskId: 'a8e56098-a13f-43c2-b3b8-2016302823a5', credits: 100, output: svar }));
  const anrop = [];
  const ctx = { ...t.ctx(['gest']), send: true, runway: { client: async () => { anrop.push('client'); throw new Error('inget anrop till Runway'); } },
    journal: { betalt: async rad => anrop.push(['betalt', rad.jobb]), plan: async rad => anrop.push(['plan', rad.jobb]) } };
  const steg = await dealer.omgor(ctx, { plan: t.plan });
  assert.deepEqual(anrop, [], 'no Runway client, no new PLAN or BETALT');
  assert.ok(['klar', 'delvis'].includes(steg.status), JSON.stringify(steg));
  const delsteg = await t.delsteg();
  const rad = delsteg.omgor.senaste.resultat.gest;
  assert.equal(rad.status, 'done');
  assert.equal((await probe({ tools }, rad.fil)).frames, 120, 'the answer is 24 fps, 120 frames');
  assert.equal(typeof rad.klippkontroll?.godkand, 'boolean', 'the clip check ran');
  assert.equal(delsteg.omgor.pagaende, null, 'the redo is finished and blocks nothing');
});

// Väntbitarna (2026-11-07): facket vantbit:<n> görs om eller läggs till som en wan3-kandidat från VILA till VILA (100
// credits), och biten är kandidatens rutor 0–12 och tillbaka, så att den börjar och slutar i samma ruta.
test('a wait piece (vantbit:<n>) is planned as one wan3 candidate from VILA to VILA, and its cut runs frames 0–12 and back', { skip }, async () => {
  const t = await dealerOchBank();
  const status = await dealer.omgor(t.ctx(['vantbit:2']), { plan: t.plan });
  assert.equal(status.status, 'planerad');
  const request = JSON.parse(await readFile(join(t.jobb('omgor1-vantbit-2'), 'request.json'), 'utf8'));
  assert.deepEqual([request.endpoint, request.body.model, request.body.duration, request.body.promptImage.map(row => row.position)], ['/v1/image_to_video', 'wan3', 5, ['first', 'last']]);
  assert.equal(request.body.promptText, dealer.VANTBITAR[2].prompt);
  assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre]), [['vantbit:2', 'wan3', 100]]);
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['vantbit:2', 'pos5'], ['a', 'b'], ['a']), ['omgor1-pos5', 'omgor1-vantbit-2']);
  for (const k of ['vantbit:1', 'vantbit:3']) assert.ok(dealer.OMGOR_KLIPP.test(k), k);
  for (const k of ['vantbit:0', 'vantbit:4', 'vantbit:']) assert.equal(dealer.OMGOR_KLIPP.test(k), false, k);
  // Biten: 25 rutor, rutorna 0–12 och sedan 11–0 ur kandidaten (ruta n har ljuset 20 + 3n i rampan).
  const dir = await mkdtemp(join(tmpdir(), 'snabb-vantbit-')), raw = join(dir, 'kandidat.mp4'), out = join(dir, 'bit.mp4');
  await rampa(raw, 120);
  await dealer._intern.vantbitKlipp({ tools }, raw, out, { w: 96, h: 160 });
  const l = ljus(out), kalla = ljus(raw);
  assert.equal(l.length, dealer.VANTBIT_RUTOR); assert.equal(dealer.VANTBIT_RUTOR, 25);
  const ordning = [...Array(13).keys(), ...[11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
  for (const [i, r] of ordning.entries()) assert.ok(Math.abs(l[i] - kalla[r]) < 2, `ruta ${i} ska vara kandidatens ruta ${r} (${l[i]} mot ${kalla[r]})`);
  assert.ok(Math.abs(l[0] - l.at(-1)) < 1, 'biten börjar och slutar i samma ruta');
});

test('the omgörning page lists the wait pieces under Vila with plain names and prices them as one wan3 candidate', async () => {
  const sida = await import('../../../packages/studio-registry/server/snabb-omgor.mjs');
  assert.deepEqual(sida.OMGOR_FACK.filter(row => row.klipp.startsWith('vantbit:')).map(row => [row.klipp, row.grupp, row.rubrik]),
    [['vantbit:1', 'vila', 'Väntar: andas djupt'], ['vantbit:2', 'vila', 'Väntar: lutar huvudet'], ['vantbit:3', 'vila', 'Väntar: rör fingrarna']]);
  assert.deepEqual([sida.omgorKostnad(['vantbit:1', 'vantbit:3']).hogst, sida.omgorKostnad(['vantbit:1']).forvantat], [200, 100]);
  assert.deepEqual(sida.omgorKlipp(['vantbit:2', 'beteende:blinkar']), ['vantbit:2', 'beteende:blinkar']);
  assert.equal(sida.omgorKlipp(['vantbit:4']), null);
});
