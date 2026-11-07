// Ankarbilderna (lib/ankare.mjs, Jakob 2026-11-07): toningen mot ankaret i klippets ändar (ruta 0 och sista rutan är
// ankaret, inre rutor orörda, kortens landningsrutor orörda, täckning och färg tonade i spelets nyckel), REDO-ankarets
// ruta, nyckelbilderna med båda ankarna, klippkartans markering och det fasta seedet per dealer. Inga betalda anrop:
// klippen är syntetiska (ffmpeg lavfi), och proven med ffmpeg eller python hoppas över där verktyget saknas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyAlpha } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { ANKARE_RUTOR, STANDARD_LANDNINGAR, SWS, ankarVagar, ankarVikt, ankraKlipp, dealerSeed, kortskydd, markeraAnkrade, noteraAnkrad, tonaRuta, valjRedoRuta } from '../pipelines/snabblage/lib/ankare.mjs';
import { blockNyckelbilder, nyckelbilder, posgranser } from '../pipelines/snabblage/lib/nyckelbilder.mjs';
import { probe } from '../pipelines/snabblage/lib/matning.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';
import { PLAN_ASTRID2 } from './fixtures/filmbank-planer.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } };
const GRONT = [20, 210, 40], DEALER = [200, 150, 120];

test('the anchor weight is 1 in frame 0 and in the last frame and 0 from ANKARE_RUTOR frames in', () => {
  const n = 40;
  assert.equal(ankarVikt(0, n, { start: true }), 1);
  assert.equal(ankarVikt(n - 1, n, { slut: true }), 1);
  assert.equal(ankarVikt(ANKARE_RUTOR, n, { start: true, slut: true }), 0);
  assert.equal(ankarVikt(n - 1 - ANKARE_RUTOR, n, { start: true, slut: true }), 0);
  assert.equal(ankarVikt(0, n, { slut: true }), 0, 'utan startankare tonas inte början');
  for (let i = 1; i < ANKARE_RUTOR; i++) assert.ok(ankarVikt(i, n, { start: true }) < ankarVikt(i - 1, n, { start: true }));
});

test('a frame toned at weight 1 is the anchor, at 0 the frame, and in between coverage and colour move together in the game\'s key', () => {
  const px = (...rgb) => Buffer.from(rgb.flat());
  // Tre pixlar: grönt i båda, dealer i ankaret och grönt i rutan, dealer i båda (olika färg).
  const ruta = px(GRONT, GRONT, [100, 90, 80]), ankare = px([24, 205, 50], DEALER, DEALER);
  assert.deepEqual([...tonaRuta(ruta, ankare, 1)], [...ankare]);
  assert.deepEqual([...tonaRuta(ruta, ankare, 0)], [...ruta]);
  const a = (b, i) => keyAlpha(b[i * 3], b[i * 3 + 1], b[i * 3 + 2]);
  for (const w of [0.25, 0.5, 0.75]) {
    const ut = tonaRuta(ruta, ankare, w);
    assert.equal(a(ut, 0), 0, 'grönt mot grönt förblir nyckelgrönt');
    // Dealern tonar in: nyckelns täckning följer vikten (inte grönaktig hud, inte borta förrän vid 0).
    assert.ok(Math.abs(a(ut, 1) - w) < 0.06, `täckningen ${a(ut, 1)} vid vikten ${w}`);
    assert.equal(a(ut, 2), 1, 'dealer mot dealer är ogenomskinlig');
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(ut[6 + c] - (ruta[6 + c] + (ankare[6 + c] - ruta[6 + c]) * w)) <= 1);
  }
  // Skyddet: en pixel med skydd 0 lämnas som rutan, också vid vikten 1.
  const skydd = Float32Array.from([1, 0, 1]);
  assert.deepEqual([...tonaRuta(ruta, ankare, 1, { skydd }).subarray(3, 6)], [...ruta.subarray(3, 6)]);
});

test('the card protection is 0 on every landing (with margin), ramps up outside and is 1 elsewhere', () => {
  const m = kortskydd(1080, 1920);
  const at = (x, y) => m[y * 1080 + x];
  for (const p of Object.values(STANDARD_LANDNINGAR.positions)) assert.equal(at(p.cx, p.cy), 0);
  // Dealerns kort (540, 895), 78 × 106 + 24 px: noll till 53 + 24 = 77 px ovanför mitten, full 12 px längre ut.
  assert.equal(at(540, 895 - 77), 0);
  assert.ok(at(540, 895 - 83) > 0 && at(540, 895 - 83) < 1);
  assert.equal(at(540, 895 - 90), 1);
  assert.equal(at(540, 300), 1, 'dealerns ansikte snäpps');
  assert.equal(at(540, 760), 1, 'relingen och händerna i VILA snäpps');
});

/** Ett syntetiskt dealerplansklipp i 270 × 480 (en fjärdedel): grönt, en kropp vid x och ett vitt kort på plats 4 i ruta ≥ kortFran. */
const syntetiskt = (fil, { x, kortFran = 999, rutor = 30 }) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x14D228:s=270x480:r=24:d=${rutor / 24}`, '-vf',
  `drawbox=x=${x}:y=60:w=90:h=150:color=0xC89678:t=fill,drawbox=x=125:y=269:w=20:h=19:color=white:t=fill:enable='gte(n\\,${kortFran})'`,
  '-frames:v', String(rutor), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-bf', '0', fil]);
const bild = (fil, x) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=270x480', '-vf', `drawbox=x=${x}:y=60:w=90:h=150:color=0xC89678:t=fill`, '-frames:v', '1', fil]);
// Avkodningen med exakt avrundning (ankare.mjs SWS), så att måttet inte får ffmpegs förvalda färgfel (cirka 2 steg).
const rgb = async (fil, ruta) => (await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', fil, '-vf', `select=eq(n\\,${ruta})`, '-fps_mode', 'passthrough', '-frames:v', '1', '-sws_flags', SWS, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true })).stdout;
const mad = (a, b, [x0, y0, x1, y1] = [0, 0, 270, 480]) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) { const i = (y * 270 + x) * 3 + c; s += Math.abs(a[i] - b[i]); n++; } return s / n; };

test('a clip snapped to its anchors starts and ends in the anchor, keeps its inner frames and the dealt card, and stays keyable, 24 fps without B-frames', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ankare-'));
  const klipp = join(dir, 'pos4-v.mp4'), redo = join(dir, 'redo.png'), vila = join(dir, 'vila.png'), ut = join(dir, 'ut.mp4');
  // Klippet står 12 px fel i båda ändar (x 102 mot ankarnas 90 och 114) och har ett kort på plats 4 från ruta 20.
  await syntetiskt(klipp, { x: 102, kortFran: 20 });
  await bild(redo, 114); await bild(vila, 90);
  const skydd = kortskydd(270, 480, { sx: 0.25, sy: 0.25 });
  await ankraKlipp(ctx, klipp, ut, { start: redo, slut: vila, skydd });
  const info = await probe(ctx, ut);
  assert.deepEqual([info.width, info.height, info.frames, info.audioStreams, Math.round(info.fps)], [270, 480, 30, 0, 24]);
  const bf = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=has_b_frames', '-of', 'csv=p=0', ut], { encoding: 'utf8' }).stdout.trim();
  assert.equal(bf, '0');
  const [R, V] = [await rgb(redo, 0), await rgb(vila, 0)];
  const kort = [120, 255, 150, 300];   // plats 4 (540, 1115) i fjärdedelens pixlar, utan marginalen
  const utanKort = [0, 0, 270, 240];   // dealerns del av bilden
  assert.ok(mad(await rgb(ut, 0), R, utanKort) < 1.5, 'ruta 0 är REDO-ankaret');
  assert.ok(mad(await rgb(ut, 29), V, utanKort) < 1.5, 'sista rutan är VILA-ankaret');
  assert.ok(mad(await rgb(klipp, 29), V, utanKort) > 5, 'före snäppningen låg slutet fel');
  assert.ok(mad(await rgb(ut, 15), await rgb(klipp, 15)) < 0.6, 'inre rutor orörda (bara omkodningens brus)');
  // Kortet i sista rutan står kvar (ankaret har inget kort).
  // Kortets landningsruta är klippets (bara omkodningens brus runt kortets skarpa kant), och kortet självt är vitt.
  const sista = await rgb(ut, 29), kortMad = mad(sista, await rgb(klipp, 29), kort);
  assert.ok(kortMad < 3, `kortets landningsruta är klippets (${kortMad})`);
  let vitt = 0; for (let y = 271; y < 286; y++) for (let x = 127; x < 143; x++) { const i = (y * 270 + x) * 3; vitt += Math.min(sista[i], sista[i + 1], sista[i + 2]); }
  assert.ok(vitt / (15 * 16) > 230, 'kortet står kvar');
  // Nycklingsbart: bakgrunden i ändarna och i toningen är nyckelgrön (spelets nyckel tar den helt).
  for (const r of [0, 3, 26, 29]) { const f = await rgb(ut, r); let rest = 0; for (let y = 400; y < 480; y++) for (let x = 0; x < 100; x++) { const i = (y * 270 + x) * 3; rest += keyAlpha(f[i], f[i + 1], f[i + 2]); } assert.ok(rest / 8000 < 0.01, `ruta ${r}`); }
});

// En kodare som dör (här: utdatats mapp finns inte) tömmer aldrig sin kö; snäppningen avbryts med kodarens fel i stället
// för att avkodaren väntar på 'drain' för evigt.
test('a snap whose encoder dies rejects with the encoder\'s error instead of hanging', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 60_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ankare-'));
  const klipp = join(dir, 'pos4-v.mp4'), vila = join(dir, 'vila.png'), ut = join(dir, 'finns-inte', 'ut.mp4');
  await syntetiskt(klipp, { x: 102, rutor: 120 }); await bild(vila, 90);
  await assert.rejects(ankraKlipp(ctx, klipp, ut, { start: vila, slut: vila }), /ankare: kodningen av .*finns-inte/);
});

test('the REDO anchor is the dealer\'s own frame near a REDO boundary with the highest silhouette IoU against the bank\'s REDO', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ankare-redo-'));
  const blockMp4 = join(dir, 'block_01.mp4'), bankRedo = join(dir, 'REDO.png');
  // Kroppen glider x 60 → 118 över 30 rutor (2 px per ruta); bankens REDO står vid x 110 = ruta 25.
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=270x480:r=24:d=1.25', '-vf', "drawbox=x='60+2*n':y=60:w=90:h=150:color=0xC89678:t=fill",
    '-frames:v', '30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-bf', '0', blockMp4]).catch(async () => {
    // drawbox utan uttryck i x (äldre ffmpeg): kroppen vid x 110 i rutorna 24–26.
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=270x480:r=24:d=1.25', '-vf', "drawbox=x=60:y=60:w=90:h=150:color=0xC89678:t=fill:enable='lt(n\\,24)+gt(n\\,26)',drawbox=x=110:y=60:w=90:h=150:color=0xC89678:t=fill:enable='between(n\\,24\\,26)'",
      '-frames:v', '30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-bf', '0', blockMp4]);
  });
  await bild(bankRedo, 110);
  const plan = { block: 'block_01', frames: 30, segments: [{ name: 'vila_till_redo', startFrame: 0, endFrameExclusive: 24, poses: 'VILA→REDO' }, { name: 'pos1', startFrame: 24, endFrameExclusive: 30, poses: 'REDO→REDO' }] };
  const val = await valjRedoRuta(ctx, blockMp4, plan, bankRedo);
  // REDO-gränserna 23, 24 och 29 (pos1:s sista ruta) ± 2 inom blocket: rutorna 21–29; bästa är 25 (24–26 med den äldre varianten).
  assert.deepEqual(val.kandidater.map(k => k.ruta), [21, 22, 23, 24, 25, 26, 27, 28, 29]);
  assert.ok([24, 25, 26].includes(val.ruta), `ruta ${val.ruta}`);
  assert.ok(val.iou > 0.9);
});

test('blocks after the REDO block get the VILA anchor at VILA boundaries and the REDO anchor at REDO boundaries, at most five, at the same price', () => {
  const p = blockNyckelbilder(PLAN_ASTRID2, { VILA: 'ankare/x_vila.png', REDO: 'ankare/x_redo.png' });
  const utan = blockNyckelbilder(PLAN_ASTRID2, { VILA: 'referensbild' });
  for (const b of PLAN_ASTRID2.blocks) {
    const r = p.block[b.block];
    assert.ok(r.keyframes.length <= 5, b.block);
    if (posgranser(b).some(g => g.pose === 'REDO')) assert.ok(r.keyframes.some(k => k.pose === 'REDO'), `${b.block} har en REDO-nyckelbild`);
    assert.equal(r.kallaRutor, utan.block[b.block].kallaRutor, `${b.block}: samma källa, samma pris`);
  }
  // Bilden per pose: ankarna (ingen egen startbild; ruta 0 är VILA-ankaret).
  const nb = nyckelbilder({ block: PLAN_ASTRID2.blocks.find(b => b.block === 'block_05'), bilder: { VILA: 'v.png', REDO: 'r.png' } });
  assert.deepEqual(nb.keyframes.map(k => `${k.ruta}:${k.bild}`), ['0:v.png', '24:r.png', '62:r.png', '80:v.png', '86:v.png']);
});

test('the klippkarta marks clips whose delivered bytes are snapped, and points at the anchor files', () => {
  const doc = { schema: 'snabb-ankare/1', version: 1, rutor: 8, regel: 'r', vila: { fil: 'ankare/x_vila.png', sha256: 'v'.repeat(64) }, redo: { fil: 'ankare/x_redo.png', sha256: 'r'.repeat(64) },
    klipp: { 'admin_export/klipp/x_pos1.mp4': { status: 'ankrad', sha256: 'a'.repeat(64) }, 'vila/x_vila_andning_01.mp4': { status: 'ankrad', sha256: 'b'.repeat(64) }, 'admin_export/klipp/x_pos2.mp4': { status: 'fel-pose', sha256: 'c'.repeat(64) } } };
  const k = { clips: [{ file: 'x_pos1.mp4', sha256: 'a'.repeat(64) }, { file: 'x_pos2.mp4', sha256: 'c'.repeat(64) }, { file: 'x_vila_andning_01.mp4', folder: 'vila', sha256: 'z'.repeat(64) }, { file: 'x_scen_enter_01.mp4', folder: 'scen', sha256: 'd'.repeat(64) }],
    bySlot: { 'deal.player.left/box0': [{ file: 'x_pos1.mp4', sha256: 'a'.repeat(64) }] }, gesture: { file: 'x_gest_mun_01.mp4', sha256: 'g'.repeat(64) } };
  markeraAnkrade(k, doc);
  assert.deepEqual(k.clips.map(c => c.ankrad), [true, false, false, false], 'fel pose, andra bytes och till/från bord utan notering är inte ankrade');
  assert.equal(k.bySlot['deal.player.left/box0'][0].ankrad, true);
  assert.equal(k.gesture.ankrad, false);
  assert.deepEqual([k.ankare.vila.fil, k.ankare.redo.fil, k.ankare.ankrade], ['ankare/x_vila.png', 'ankare/x_redo.png', 1]);
});

test('till och från bord är ankrade bara när sammanfoga noterat just de levererade bytesen', async () => {
  const ctx = { namn: 'x', roots: { nyDealer: await mkdtemp(join(tmpdir(), 'ankare-scen-')) } };
  await noteraAnkrad(ctx, 'scen/x_scen_enter_01.mp4', 'd'.repeat(64), 'tillbord sammanfoga (VILA-änden)');
  const doc = { ...JSON.parse(await readFile(ankarVagar(ctx).json, 'utf8')), vila: { fil: 'ankare/x_vila.png', sha256: 'v'.repeat(64) }, redo: null };
  const k = { clips: [{ file: 'x_scen_enter_01.mp4', folder: 'scen', sha256: 'd'.repeat(64) }, { file: 'x_scen_exit_01.mp4', folder: 'scen', sha256: 'e'.repeat(64) }] };
  markeraAnkrade(k, doc);
  assert.deepEqual(k.clips.map(c => c.ankrad), [true, false], 'entrén gick genom sammanfoga; utgången har ingen notering');
  k.clips[0].sha256 = 'f'.repeat(64); markeraAnkrade(k, doc);
  assert.equal(k.clips[0].ankrad, false, 'andra bytes än de sammanfogade är inte ankrade');
});

test('one fixed aleph2 seed per dealer, in Runway\'s range, and Dealer Factory puts it in the video_to_video body', { timeout: 60_000 }, () => {
  assert.equal(dealerSeed('maud'), dealerSeed('maud'));
  assert.notEqual(dealerSeed('maud'), dealerSeed('empa'));
  for (const n of ['maud', 'empa', 'astrid-6', 'x']) assert.ok(Number.isInteger(dealerSeed(n)) && dealerSeed(n) >= 0 && dealerSeed(n) <= 4294967295);
  const df = resolve(fileURLToPath(new URL('../dealer-factory', import.meta.url)));
  const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
from dealer_factory.runway_dev import RunwayDevClient
c = RunwayDevClient("x")
sent = {}
c._request = lambda method, path, idempotent=True, **kw: sent.update(path=path, body=kw.get("json")) or {"id": "t"}
c.create_video_edit("runway://src", "runway://kf", "p", seed=int(sys.argv[2]), keyframes=[{"uri": "runway://kf", "seconds": 0}])
print(json.dumps(sent))
`;
  const r = spawnSync('python', ['-c', script, df, String(dealerSeed('maud'))], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  if (r.status !== 0 && /No module named 'requests'|ModuleNotFoundError/.test(r.stderr)) return;
  assert.equal(r.status, 0, r.stderr);
  const sent = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.equal(sent.path, '/v1/video_to_video');
  assert.equal(sent.body.seed, dealerSeed('maud'));
  assert.equal(sent.body.model, 'aleph2');
});

// Steget dealer: ankarna ur blocken och snäppningen av de godkända leveransklippen (vila/ och gest/; fabrikens klipp går
// samma väg men genom Admin-exporten, som inte finns här). Dealerplanet 1080 × 1920, syntetiskt.
test('the dealer step makes the anchor files from its blocks, snaps approved clips, and leaves a clip in the wrong pose unsnapped', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 240_000 }, async () => {
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { _intern } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { mkdir, readFile: lasFil, writeFile: skrivFil } = await import('node:fs/promises');
  const { sha256File } = await import('../pipelines/snabblage/lib/util.mjs');
  const state = await mkdtemp(join(tmpdir(), 'ankare-steg-')), roots = { ...defaultRoots({ state }), repo: fileURLToPath(new URL('../../../', import.meta.url)) }, namn = 'snabb';
  const c = { namn, roots, tools: ctx.tools, log: () => {} };
  const dealer = join(roots.nyDealer, namn), F = { out: join(roots.dealerFactory, 'dealer_outputs', namn) };
  for (const d of [join(dealer, 'generated', 'pose'), join(dealer, 'vila'), join(dealer, 'gest'), join(dealer, 'snabblage', '05-dealer'), join(F.out, 'generated', 'blocks'), join(roots.bank, 'pose_references')]) await mkdir(d, { recursive: true });
  const kropp = (x, y = 300) => `drawbox=x=${x}:y=${y}:w=360:h=600:color=0xC89678:t=fill`;
  const png = (fil, vf) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920', '-vf', vf, '-frames:v', '1', fil]);
  const mp4 = (fil, vf, rutor = 30) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x14D228:s=1080x1920:r=24:d=${rutor / 24}`, '-vf', vf, '-frames:v', String(rutor), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-bf', '0', fil]);
  // Banken: block_01 VILA→REDO (0–23) och REDO→REDO (24–29); REDO.png med kroppen vid x 440.
  await skrivFil(join(roots.bank, 'plan.json'), JSON.stringify({ fps: 24, redoPose: { block: 'block_01', frame: 24 }, blocks: [{ block: 'block_01', frames: 30, segments: [
    { name: 'vila_till_redo', startFrame: 0, endFrameExclusive: 24, poses: 'VILA→REDO' }, { name: 'pos1', startFrame: 24, endFrameExclusive: 30, poses: 'REDO→REDO' }] }] }));
  await png(join(roots.bank, 'pose_references', 'REDO.png'), kropp(440));
  // Dealerns block: VILA (x 360) i rutorna 0–21, REDO (x 440) från ruta 22; VILA-posebilden = ruta 0.
  await mp4(join(F.out, 'generated', 'blocks', 'block_01.mp4'), `${kropp(360)}:enable='lt(n\\,22)',${kropp(440)}:enable='gte(n\\,22)'`);
  const vila = join(dealer, 'generated', 'pose', `${namn}_vila.png`);
  await png(vila, kropp(360));
  const doc = await _intern.ankarna(c, F, vila);
  assert.equal(doc.vila.fil, `ankare/${namn}_vila.png`);
  assert.equal(doc.redo.block, 'block_01');
  assert.ok(doc.redo.ruta >= 22 && doc.redo.ruta <= 26, `REDO-ankarets ruta ${doc.redo.ruta}`);
  assert.ok(doc.redo.iouBank > 0.95);
  // Leveransen: grundloopen 24 px fel i båda ändar (godkänd av klippkontrollen), gesten i en annan pose (x 700).
  const andas = join(dealer, 'vila', `${namn}_vila_andning_01.mp4`), gest = join(dealer, 'gest', `${namn}_gest_mun_01.mp4`);
  await mp4(andas, kropp(384)); await mp4(gest, kropp(700));
  const shaFore = sha256File(andas);
  await skrivFil(join(dealer, 'snabblage', '05-dealer', 'delsteg.json'), JSON.stringify({ klippkontroll: { vila: 737, klipp: { [`vila/${namn}_vila_andning_01.mp4`]: { sha256: shaFore, godkand: true, version: 4 } } } }));
  const a = await _intern.ankraLeverans(c, { F, ind: { adminId: namn }, rels: [`vila/${namn}_vila_andning_01.mp4`, `gest/${namn}_gest_mun_01.mp4`] });
  assert.deepEqual([a.ankrade, a.felPose], [[`vila/${namn}_vila_andning_01.mp4`], [`gest/${namn}_gest_mun_01.mp4`]]);
  const ank = JSON.parse(await lasFil(join(dealer, 'ankare', 'ankare.json'), 'utf8'));
  const rad = ank.klipp[`vila/${namn}_vila_andning_01.mp4`];
  assert.equal(rad.status, 'ankrad');
  assert.ok(rad.efter.iouForsta > rad.fore.iouForsta && rad.efter.iouSista > 0.97, JSON.stringify(rad));
  assert.ok(rad.efter.skarvForsta < 1 && rad.fore.skarvForsta > 3 * rad.efter.skarvForsta, JSON.stringify(rad));
  assert.equal(rad.sha256, sha256File(andas));
  // Originalet sparas, gesten är orörd, och klippkontrollens rad följer grundloopen till dess nya bytes.
  assert.equal(sha256File(join(dealer, 'snabblage', '05-dealer', 'original_fore_ankring', 'vila', `${namn}_vila_andning_01.mp4`)), shaFore);
  assert.equal(ank.klipp[`gest/${namn}_gest_mun_01.mp4`].status, 'fel-pose');
  const st = JSON.parse(await lasFil(join(dealer, 'snabblage', '05-dealer', 'delsteg.json'), 'utf8'));
  assert.deepEqual([st.klippkontroll.klipp[`vila/${namn}_vila_andning_01.mp4`].sha256, st.klippkontroll.klipp[`vila/${namn}_vila_andning_01.mp4`].ankrad], [rad.sha256, true]);
  // En ny körning snäpper inte om (samma bytes, samma ankare).
  const igen = await _intern.ankraLeverans(c, { F, ind: { adminId: namn }, rels: [`vila/${namn}_vila_andning_01.mp4`] });
  assert.deepEqual(igen.ankrade, []);
  assert.equal(sha256File(andas), rad.sha256);
});
