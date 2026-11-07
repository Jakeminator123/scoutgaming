// Steget omgor för blockklipp: Runway tar ingen aleph2-källa under 2 s (HTTP 400 "Asset duration must be at least 2
// seconds", Arga Clownens pos5 och pos6 2026-11-06). Källan förlängs med blockets följande rutor, kostnaden följer det
// som skickas, en för kort källa stoppas i planeringen, och en avvisad omgörning spärrar inte en ny med andra klipp.
// Inga betalda anrop: bara send:false (planering) och syntetiska klipp (ffmpeg lavfi); proven hoppas över utan ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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
  for (const [id, rutor, forsta, credits] of [['omgor1-pos5', 49, 21, { ovre: 58, forvantat: 56 }], ['omgor1-pos5-i', 60, 0, { ovre: 70, forvantat: 56 }]]) {
    const request = JSON.parse(await readFile(join(t.jobb(id), 'request.json'), 'utf8'));
    assert.deepEqual([request.endpoint, request.body.videoUri.$ref, request.body.keyframes[0].seconds], ['/v1/video_to_video', 'video', 0]);
    const info = await probe({ tools }, request.refs.video.path);
    assert.ok(info.durationMs >= 2000, `${id}: källan är ${info.durationMs} ms (${info.frames} rutor), Runway kräver minst 2 s`);
    assert.equal(info.frames, rutor, `${id}: källans rutor`);
    // Klippets rutor är källans första och oförändrade, och förlängningen är blockets följande rutor.
    arRutorna(ljus(request.refs.video.path), blocket, forsta, id);
    // Kostnaden är den för källan som skickas (aleph2 28 credits/s): 49 rutor = 2,04 s ger högst 58, förväntat 56.
    assert.deepEqual(request.credits, credits, id);
  }
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['pos5', 'aleph2', 58, 56], ['pos5-i', 'aleph2', 70, 56]]);
  assert.deepEqual(dealer.omgorKostnad({ klipp: ['pos5', 'pos5-i'], kandidater: 2, rutor: { pos5: 39, 'pos5-i': 60 } }).map(r => [r.klipp, r.ovre, r.forvantat]),
    [['pos5', 58, 56], ['pos5-i', 70, 56]]);
  assert.deepEqual(dealer.omgorKalla(PLAN.blocks[0], PLAN.blocks[0].segments[1]), { start: 21, rutor: dealer.ALEPH2_MIN_RUTOR, klipp: 39 });
  assert.equal(JSON.parse(await readFile(join(t.jobb('omgor1-pos5'), 'request.json'), 'utf8')).refs.keyframe.file, `${namn}_redo.png`, 'pos5 börjar i REDO');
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
  assert.deepEqual(dealer._intern.omgorJobb('omgor1', ['grundloop', 'pos5', 'tillbord'], ['a', 'b'], ['a']), ['omgor1-andning-a', 'omgor1-andning-b', 'omgor1-pos5', 'omgor1-tillbord-a', 'omgor1-franbord-a']);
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
