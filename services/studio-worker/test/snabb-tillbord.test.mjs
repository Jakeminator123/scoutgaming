// Till bord och från bord (tillbord.mjs): planens jobb och kostnad, den tomma bilden, urvalet och ankaret. Inga betalda
// anrop: klippen är syntetiska (ffmpeg lavfi), och provet med ffmpeg hoppas över där ffmpeg saknas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normaliseraIndata, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { TILLBORD, ankra, tillBordJobb, tillBordMatt, tillBordPrompt, tomBild, tomRgba, valjTillBord, vidga } from '../pipelines/snabblage/lib/tillbord.mjs';
import { decode, image } from '../pipelines/snabblage/lib/matning.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';

const indata = { rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö', bord: 'ask och salvia, bricka',
  stol: 'rostfärgad ull', dealer: 'man 40 år, ljust kort hår, ljusblå randig skjorta, leende' };
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } };

test('the dealer step plans till bord and från bord as wan3 green-screen clips, two candidates each, within the 2 500 cap', () => {
  const plan = planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' }));
  const dealer = plan.steg.find(s => s.id === 'dealer');
  const tb = dealer.jobb.filter(j => /^dealer-(tillbord|franbord)-/.test(j.id));
  assert.deepEqual(tb.map(j => [j.id, j.modell, j.endpoint, j.ovre, j.forvantat]), [
    ['dealer-tillbord-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100], ['dealer-tillbord-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100],
    ['dealer-franbord-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100], ['dealer-franbord-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100]]);
  assert.deepEqual([dealer.ovre, dealer.forvantat], [2330, 2242]);
  // Kedjans betalda steg (porträtt med foto är gratis): högst 2 330 ≤ taket 2 500.
  assert.ok(plan.steg.filter(s => ['portratt', 'dealer'].includes(s.id)).reduce((sum, s) => sum + s.ovre, 0) <= 2500);
  assert.ok(plan.antaganden.some(text => /grön skärm/.test(text)));
  // En indata från före ändringen (utan fältet) behåller sin plan och sin kostnad.
  const { tillBord: _bort, ...gammal } = normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' });
  const old = planera(gammal).steg.find(s => s.id === 'dealer');
  assert.equal(old.jobb.some(j => /tillbord|franbord/.test(j.id)), false);
  assert.equal(old.ovre, 1930);
  assert.equal(planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg', tillBord: false })).steg.find(s => s.id === 'dealer').ovre, 1930);
});

test('each direction locks the VILA end and the empty green end, and the prompt keeps the green background', () => {
  const jobb = tillBordJobb(['a', 'b']);
  assert.deepEqual(jobb.map(j => [j.id, j.riktning.forsta, j.riktning.sista]), [
    ['dealer-tillbord-a', 'tom', 'vila'], ['dealer-tillbord-b', 'tom', 'vila'], ['dealer-franbord-a', 'vila', 'tom'], ['dealer-franbord-b', 'vila', 'tom']]);
  for (const situation of ['enter', 'exit']) {
    const text = tillBordPrompt(situation, 'a calm dealer');
    assert.match(text, /green chroma-key background/); assert.match(text, /left edge/); assert.match(text, /a calm dealer/);
    assert.doesNotMatch(text, /room|scene|window/i, 'no environment is baked in');
  }
});

test('the empty frame removes the dealer and keeps the card in the shoe; dilation covers the fringe', () => {
  const w = 1080, h = 1920, data = Buffer.alloc(w * h * 4);
  for (let k = 0; k < w * h; k++) data.set([20, 210, 40, 255], k * 4);
  const fill = ([x0, y0, x1, y1], rgb) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * w + x) * 4); };
  fill([300, 200, 700, 900], [60, 40, 30]);   // dealern
  fill([820, 720, 880, 800], [10, 10, 10]);   // kortet i skon
  const out = tomRgba(image(data, w, h));
  const at = (x, y) => [...out.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
  assert.deepEqual(at(500, 500), [20, 210, 40], 'the dealer is green');
  assert.deepEqual(at(300 - 4, 500), [20, 210, 40], 'the fringe too');
  assert.deepEqual(at(850, 760), [10, 10, 10], 'the card stays');
  assert.ok(out.borttagetPct > 13 && out.borttagetPct < 15, String(out.borttagetPct));
  const m = new Uint8Array(25); m[12] = 1;
  assert.equal(vidga(m, 5, 5, 1).reduce((a, b) => a + b, 0), 9);
});

test('the choice takes the approved candidate with the closest VILA end, and none when none is approved', () => {
  const rader = [{ kandidat: 'a', status: 'done', godkand: true, iouVila: 0.95, tomPct: 0.1 }, { kandidat: 'b', status: 'done', godkand: true, iouVila: 0.97, tomPct: 0.3 },
    { kandidat: 'c', status: 'failed' }];
  assert.equal(valjTillBord(rader).kandidat, 'b');
  assert.equal(valjTillBord([{ kandidat: 'a', status: 'done', godkand: false, iouVila: 0.99 }]), null, 'an unapproved clip never fills the slot');
});

test('a synthetic entry is measured, approved and anchored to exactly VILA in its last frame', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillbord-'));
  const green = 'color=c=0x14D228:s=1080x1920:r=24:d=5';
  const vila = join(dir, 'vila.png'), clip = join(dir, 'enter.mp4'), tom = join(dir, 'tom.png');
  // VILA: en mörk "dealer" mitt i planet och kortet i skon. Klippet: dealern går in från vänsterkanten och stannar där.
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `${green},drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill,drawbox=x=820:y=720:w=60:h=80:color=black:t=fill`, '-frames:v', '1', vila]);
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_complex',
    `${green},drawbox=x=820:y=720:w=60:h=80:color=black:t=fill[bg];color=c=0x3C281E:s=360x700:r=24:d=5[d];[bg][d]overlay=x='-360+700*min(1\\,t/3.5)':y=300:eof_action=pass[v]`,
    '-map', '[v]', '-frames:v', '120', '-pix_fmt', 'yuv420p', '-bf', '0', clip]);
  const t = await tomBild(ctx, vila, tom);
  assert.ok(t.borttagetPct > 12, String(t.borttagetPct));
  const raw = await tillBordMatt(ctx, clip, { situation: 'enter', vilaPng: vila, tomPng: tom });
  assert.equal(raw.rutor, 120);
  assert.ok(raw.iouVila >= 0.94, JSON.stringify(raw)); assert.ok(raw.tomPct <= 0.5, JSON.stringify(raw)); assert.ok(raw.kantRutor > 0, JSON.stringify(raw));
  assert.equal(raw.godkand, true);
  // Utgången åt fel håll (in i stället för ut) underkänns: den tomma änden har dealern kvar.
  assert.equal((await tillBordMatt(ctx, clip, { situation: 'exit', vilaPng: vila, tomPng: tom })).godkand, false);
  // Ankaret: ett klipp som slutar 40 px fel möter ändå VILA exakt i sista rutan (kodningens golv), och bara de 8 sista tonas.
  const fel = join(dir, 'fel.mp4');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_complex', `${green}[bg];color=c=0x3C281E:s=360x700:r=24:d=5[d];[bg][d]overlay=x=380:y=300[v]`,
    '-map', '[v]', '-frames:v', '120', '-pix_fmt', 'yuv420p', fel]);
  const ankrad = await ankra(ctx, fel, vila, join(dir, 'enter-ankrad.mp4'), 'enter');
  const V = await decode(ctx, vila, { width: 270, height: 480 });
  const diff = async (file, frame) => { const F = await decode(ctx, file, { width: 270, height: 480, frame }); let s = 0; for (let i = 0; i < V.data.length; i += 4) s += Math.abs(V.data[i] - F.data[i]); return s / (V.data.length / 4); };
  assert.ok(await diff(fel, 119) > 3, 'the clip itself misses VILA');
  assert.ok(await diff(ankrad, 119) < 1.5, 'the anchored last frame is VILA');
  const [a100, f100] = [await diff(ankrad, 100), await diff(fel, 100)];
  assert.ok(Math.abs(a100 - f100) < 0.5, `frames before the anchor are untouched (${a100} vs ${f100})`);
  const slut = await tillBordMatt(ctx, ankrad, { situation: 'enter', vilaPng: vila, tomPng: tom });
  assert.equal(slut.rutor, TILLBORD.rutor);
  assert.ok(slut.iouVila >= raw.iouVila, JSON.stringify(slut));
});

test('the klippkarta lists till and från bord as optional dealer-plane clips in their slots, once', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const { laggTillBord } = await import('../pipelines/snabblage/lib/paket.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const state = await mkdtemp(join(tmpdir(), 'tillbord-kk-')), roots = { ...defaultRoots({ state }), repo: join(process.cwd(), '..', '..') }, namn = 'snabb';
  const scen = join(roots.nyDealer, namn, 'scen');
  await mkdir(scen, { recursive: true });
  for (const situation of ['enter', 'exit']) {
    const file = join(scen, `${namn}_scen_${situation}_01.mp4`);
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920:r=24:d=5', '-frames:v', '120', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', file]);
    await writeFile(`${file}.v3.json`, '{}');
  }
  const k = { clips: [{ file: 'snabb_idle.mp4', kind: 'idle', eventId: 'idle.ready' }], bySlot: { 'idle.ready/': [{ file: 'snabb_idle.mp4' }] }, counts: { clips: 1 } };
  await laggTillBord({ namn, roots }, k);
  const rows = k.clips.filter(c => c.eventId === 'transition.scene');
  assert.deepEqual(rows.map(c => [c.slotId, c.folder, c.startPose, c.endPose, c.plane, c.width, c.height, c.fullScene, c.frivillig, c.frames, c.fps]), [
    ['transition.scene/enter', 'scen', 'TOM', 'VILA', 'dealer', 1080, 1920, false, true, 120, 24], ['transition.scene/exit', 'scen', 'VILA', 'TOM', 'dealer', 1080, 1920, false, true, 120, 24]]);
  assert.deepEqual(Object.keys(k.bySlot).sort(), ['idle.ready/', 'transition.scene/enter', 'transition.scene/exit']);
  assert.equal(k.counts.clips, 3); assert.equal(k.counts.sceneTransitions, 2);
  assert.equal(k.sceneTransitions.frivillig, true);
  // Igen: samma rader ersätts, inga dubbletter.
  await laggTillBord({ namn, roots }, k);
  assert.equal(k.clips.length, 3);
});

test('omgor tillbord plans one candidate pair (200 credits) for a dealer that already exists, also with a plan from before till bord', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const { omgor, omgorKostnad, OMGOR_KLIPP } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { validateStudioJobRequest } = await import('../../../packages/studio-registry/server/studio-jobs-contract.mjs');
  assert.ok(OMGOR_KLIPP.test('tillbord'));
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'arga-clownen', steg: 'omgor', send: true, klipp: ['tillbord'] } }).payload.klipp, ['tillbord']);
  assert.deepEqual(omgorKostnad({ klipp: ['tillbord'], kandidater: 2 }).map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['tillbord', 'wan3', 200, 200]]);
  const state = await mkdtemp(join(tmpdir(), 'tillbord-omgor-')), roots = defaultRoots({ state }), namn = 'arga-clownen';
  const dealer = join(roots.nyDealer, namn);
  await mkdir(join(dealer, 'generated', 'pose'), { recursive: true }); await mkdir(join(dealer, 'admin_export'), { recursive: true });
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '1', join(dealer, 'generated', 'pose', `${namn}_vila.png`)]);
  await writeFile(join(dealer, 'admin_export', 'filmed_profile.json'), '{}');
  const { tillBord: _bort, ...gammal } = normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' });
  const plan = planera(gammal), logs = [];
  const status = await omgor({ namn, roots, tools: ctx.tools, send: false, klipp: ['tillbord'], log: text => logs.push(text) }, { plan });
  assert.equal(status.status, 'planerad'); assert.deepEqual(status.kostnad.map(r => r.ovre), [200]);
  const { readFile } = await import('node:fs/promises');
  for (const [id, first, last] of [['omgor1-tillbord-a', 'tom', 'vila'], ['omgor1-franbord-a', 'vila', 'tom']]) {
    const dir = join(dealer, 'snabblage', 'jobb', id), request = JSON.parse(await readFile(join(dir, 'request.json'), 'utf8'));
    assert.equal(JSON.parse(await readFile(join(dir, 'status.json'), 'utf8')).status, 'planned', id);
    assert.deepEqual([request.model, request.body.ratio, request.body.duration, request.body.audio], ['wan3', 'auto_1080p', 5, false]);
    assert.deepEqual(request.body.promptImage.map(row => [row.uri.$ref, row.position]), [[first, 'first'], [last, 'last']]);
    assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  }
});
