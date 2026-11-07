// Poserna låses med nyckelbilder i par (Empas nyckelbildsprov 2026-11-07, scoutgaming-recovery/2026-11-07/ny-dealer/empa/
// nyckelbild-prov/README.md): gränserna ur bankens plan.json, ett VILA-par cirka 0,25 s före och på varje VILA-gräns, REDO
// bara på gränsen, och Runways regel att en nyckelbilds tid är högst källans längd i hela sekunder (källan förlängs annars).
// Inga betalda anrop: planeringen är ren, och Dealer Factorys anrop prövas med en låtsasklient (python och ffmpeg).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FPS, NYCKELBILD_PAR, RUNWAY_NYCKELBILDER_MAX, beskar, blockNyckelbilder, nyckelbildText, nyckelbilder, posgranser } from '../pipelines/snabblage/lib/nyckelbilder.mjs';
import { SNABB_BLOCKBANKER, kallaForNyckelbild, nyckelbildRutor, omgorKallaRutor, omgorKostnad } from '../../../packages/studio-registry/server/snabb-omgor.mjs';
import { PLAN_ASTRID2, PLAN_PAOW } from './fixtures/filmbank-planer.mjs';

const block = (plan, namn) => plan.blocks.find(b => b.block === namn);
const kort = nb => nb.keyframes.map(k => `${k.pose[0]}${k.ruta}${k.roll === 'före' ? '*' : ''}`).join(' ');
const bilder = { VILA: 'vila.png', REDO: 'redo.png' };

test('the pose boundaries come from the bank plan: every segment\'s first and last frame with its pose', () => {
  assert.deepEqual(posgranser(block(PLAN_PAOW, 'block_03')).map(g => `${g.pose[0]}${g.ruta}`), ['V0', 'R21', 'R59', 'V71', 'V72', 'R93', 'R131', 'V144', 'V145', 'V183']);
  // Vilopartier (write false) räknas: källan står där i posen (Standard 2 block_01 har 25 rutor andning efter pos1-iu).
  assert.deepEqual(posgranser(block(PLAN_ASTRID2, 'block_01')).map(g => `${g.pose[0]}${g.ruta}`), ['V0', 'R23', 'R24', 'R62', 'R63', 'V86', 'V87', 'V111']);
  assert.deepEqual(NYCKELBILD_PAR, { VILA: 6, REDO: 0 });
  assert.equal(FPS, 24);
});

test('PAOW block_03: the reference image at 0 s and a VILA pair at every VILA boundary; the source is lengthened to whole seconds', () => {
  const nb = nyckelbilder({ block: block(PLAN_PAOW, 'block_03'), bilder: { VILA: 'referensbild' } });
  // Utan REDO-bild (den tas ur block_01) får REDO-gränserna ingen nyckelbild. Nio nyckelbilder före beskärningen
  // (V0 V65* V71 V72 V138* V144 V145 V177* V183): skarvarna 71/72 och 144/145 blir en, och Runways tak 5 tar de två
  // tidigaste "före"-bilderna; paret vid blockets slut (177*, 183) behålls.
  assert.equal(kort(nb), 'V0 V71 V144 V177* V183');
  assert.deepEqual(nb.beskurna.map(b => `${b.pose[0]}${b.ruta}${b.roll === 'före' ? '*' : ''}:${b.orsak.startsWith('Runways tak') ? 'tak' : 'skarv'}`), ['V72:skarv', 'V145:skarv', 'V65*:tak', 'V138*:tak']);
  // Sista nyckelbilden (ruta 183 = 7,625 s) ryms inte i 184 rutor (7 hela sekunder): 192 rutor (8 s).
  assert.deepEqual([nb.padRutor, nb.kallaRutor], [8, 192]);
  assert.ok(nb.keyframes.every(k => k.sekunder <= Math.floor(nb.kallaRutor / 24)));
  assert.equal(nb.keyframes.find(k => k.ruta === 71).sekunder, 2.9583);
  assert.match(nyckelbildText(nb), /^VILA 0 s, VILA 2,9583 s, VILA 6 s, VILA 7,375 s, VILA 7,625 s \(källan förlängd 8 rutor till hela sekunder\) \(2 nyckelbilder utelämnade för Runways tak 5: VILA ruta 65, VILA ruta 138\)$/);
});

test('Runway takes at most five keyframes: seams merge, then "före" images go, then inner boundaries; frame 0 and the last boundary stay', () => {
  // Standard 2 block_01 med både VILA- och REDO-bild (omgörningen): tio nyckelbilder före beskärningen.
  const nb = nyckelbilder({ block: block(PLAN_ASTRID2, 'block_01'), bilder });
  assert.equal(kort(nb), 'V0 R23 R62 V86 V111');
  assert.equal(nb.keyframes.length, RUNWAY_NYCKELBILDER_MAX);
  assert.deepEqual(nb.beskurna.map(b => `${b.pose[0]}${b.ruta}${b.roll === 'före' ? '*' : ''}`), ['R24', 'R63', 'V87', 'V80*', 'V105*']);
  // Ren funktion: när "före"-bilderna inte räcker tas inre gränser bort med den tidigaste först, aldrig rutan 0 eller den sista.
  const lista = [0, 10, 20, 30, 40, 50, 60].map(ruta => ({ ruta, pose: 'VILA', roll: ruta === 0 ? 'start' : 'gräns' }));
  const { kvar, beskurna } = beskar(lista, { max: 3 });
  assert.deepEqual(kvar.map(k => k.ruta), [0, 50, 60]);
  assert.deepEqual(beskurna.map(b => b.ruta), [10, 20, 30, 40]);
  // Under taket ändras inget, och en lista utan skarvar lämnas orörd.
  assert.deepEqual(beskar(lista.slice(0, 3)).kvar.map(k => k.ruta), [0, 10, 20]);
  for (const plan of [PLAN_PAOW, PLAN_ASTRID2]) for (const b of plan.blocks) assert.ok(nyckelbilder({ block: b, bilder }).keyframes.length <= RUNWAY_NYCKELBILDER_MAX, `${plan.bankId} ${b.block}`);
});

test('Standard 2 block_01–10: one -iu take per block, a VILA pair at the end of every take, the source lengthened to whole seconds', () => {
  const p = blockNyckelbilder(PLAN_ASTRID2, { VILA: 'referensbild' });
  assert.equal(p.bankId, 'astrid2-motion-reference-v1');
  const vantat = {
    block_01: ['V0 V80* V86 V105* V111', 8, 120], block_09: ['V0 V56* V62 V66* V72', 0, 73], block_10: ['V0 V32* V38 V105* V111', 8, 120],
    ...Object.fromEntries(['02', '03', '04', '05', '06', '07', '08'].map(n => [`block_${n}`, ['V0 V80* V86', 9, 96]])),
  };
  for (const [namn, [nb, pad, rutor]] of Object.entries(vantat)) {
    const r = p.block[namn];
    assert.equal(r.keyframes.map(k => `${k.pose[0]}${k.ruta}${k.roll === 'före' ? '*' : ''}`).join(' '), nb, namn);
    assert.deepEqual([r.padRutor, r.kallaRutor], [pad, rutor], namn);
    assert.ok(r.keyframes.every(k => k.sekunder <= Math.floor(r.kallaRutor / 24)), namn);
  }
  // Prislistans källa (snabb-omgor.mjs nyckelbildRutor, blockens pris) är densamma som planerarens, i båda bankerna.
  for (const plan of [PLAN_PAOW, PLAN_ASTRID2]) {
    const q = blockNyckelbilder(plan, { VILA: 'referensbild' });
    for (const b of plan.blocks) assert.equal(q.block[b.block].kallaRutor, nyckelbildRutor(b.frames), `${plan.bankId} ${b.block}`);
  }
});

test('Runway\'s rule: a keyframe at most the source length in whole seconds; without lengthening the late keyframes are left out', () => {
  // Provet 2026-11-07: 51 rutor (2,125 s) och en nyckelbild vid 50/24 s gav HTTP 400 "at most 2"; 49 rutor och 2,0 s gick.
  const b = block(PLAN_PAOW, 'block_03');
  const pos5v = nyckelbilder({ block: b, fran: 21, till: 71, kallaRutor: 51, bilder, start: 'REDO' });
  assert.equal(kort(pos5v), 'R0 R38 V44* V50');
  assert.deepEqual([pos5v.padRutor, pos5v.kallaRutor], [21, 72]);
  const utan = nyckelbilder({ block: b, fran: 21, till: 71, kallaRutor: 51, bilder, start: 'REDO', padda: false });
  assert.deepEqual([kort(utan), utan.padRutor, utan.utelamnade], ['R0 R38 V44*', 0, [50]]);
  // Provets källa (rutor 23–71, 49 rutor): VILA-paret ryms utan förlängning (48/24 = 2 s).
  const prov = nyckelbilder({ block: b, fran: 23, till: 71, kallaRutor: 49, bilder, start: 'REDO' });
  assert.deepEqual([kort(prov), prov.padRutor, prov.keyframes.at(-1).sekunder], ['R0 R36 V42* V48', 0, 2]);
});

test('a redone clip gets its pose at 0 s and a pair at its VILA end; REDO pairs can be switched on per pose', () => {
  const b = block(PLAN_ASTRID2, 'block_05');
  // pos5-iv (VILA→VILA, 87 rutor): VILA vid 0, REDO-gränserna, VILA-paret i slutet; källan 96 rutor (4 s).
  const iv = nyckelbilder({ block: b, fran: 0, till: 86, kallaRutor: 87, bilder, start: 'VILA' });
  assert.deepEqual([kort(iv), iv.kallaRutor, iv.keyframes.at(-1).bild, iv.keyframes.at(-2).roll], ['V0 R24 R62 V80* V86', 96, 'vila.png', 'före']);
  // pos5 (REDO→REDO, 39 rutor, källan 49): REDO i båda ändar, inget par.
  const bas = nyckelbilder({ block: b, fran: 24, till: 62, kallaRutor: 49, bilder, start: 'REDO' });
  assert.deepEqual([kort(bas), bas.padRutor], ['R0 R38', 0]);
  // Med REDO-par (samma rytm): ett REDO-par före REDO-gränsen, efter föregående gräns – men Runways tak är fem, så de
  // tidigaste "före"-bilderna (REDO-paren) beskärs igen; utan tak (max 7) syns de.
  assert.equal(kort(nyckelbilder({ block: b, fran: 0, till: 86, kallaRutor: 87, bilder, start: 'VILA', par: { VILA: 6, REDO: 6 } })), 'V0 R24 R62 V80* V86');
  assert.equal(kort(nyckelbilder({ block: b, fran: 0, till: 86, kallaRutor: 87, bilder, start: 'VILA', par: { VILA: 6, REDO: 6 }, max: 7 })), 'V0 R18* R24 R56* R62 V80* V86');
  // Omgörningens källa i prislistan: minst 49 rutor, förlängd till hela sekunder för nyckelbilderna.
  assert.deepEqual([omgorKallaRutor(39), omgorKallaRutor(60), omgorKallaRutor(87), omgorKallaRutor(73)], [49, 72, 96, 73]);
  // Ett helt block i omgörningen: referensbilden vid 0 s (egen bild), dealerns VILA och REDO vid gränserna.
  const helt = nyckelbilder({ block: b, bilder, startBild: 'dealer_keyframe.png' });
  assert.deepEqual(helt.keyframes.map(k => [k.ruta, k.bild, k.egen ?? false]), [[0, 'dealer_keyframe.png', true], [24, 'redo.png', false], [62, 'redo.png', false], [80, 'vila.png', false], [86, 'vila.png', false]]);
});

// Dealer Factorys anrop med planen (cli.py generate --keyframes): nyckelbilderna i body, källan förlängd och svaret
// tillbaka till blockets rutor. En låtsasklient i stället för Runway; ffmpeg på PATH.
const hasTools = spawnSync('python', ['-c', 'import requests'], { stdio: 'ignore' }).status === 0 && spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
test('Dealer Factory sends the keyframes of the plan, lengthens the source and cuts the answer back to the block', { skip: !hasTools && 'python med requests eller ffmpeg saknas', timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'df-nyckelbilder-'));
  const df = resolve(fileURLToPath(new URL('../dealer-factory', import.meta.url)));
  const lavfi = (out, frames) => spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=108x192:r=24', '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out]).status;
  assert.equal(lavfi(join(dir, 'block_02.mp4'), 87), 0);
  await writeFile(join(dir, 'plan.json'), JSON.stringify({ fps: 24, blocks: [{ block: 'block_02', sourcePath: 'block_02.mp4', frames: 87, segments: block(PLAN_ASTRID2, 'block_02').segments }] }));
  const plan = blockNyckelbilder({ blocks: [{ block: 'block_02', frames: 87, segments: block(PLAN_ASTRID2, 'block_02').segments }] }, { VILA: 'referensbild' });
  await writeFile(join(dir, 'nyckelbilder.json'), JSON.stringify(plan));
  const script = `
import json, shutil, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from dealer_factory.bank import BankInfo
from dealer_factory.pipeline import DealerJob
from dealer_factory.media import probe
d = Path(sys.argv[2])
svar = Path(sys.argv[3]) if len(sys.argv) > 3 else None
bank = BankInfo(root=d, plan=json.loads((d / "plan.json").read_text()), pose_frame=d / "x.png", manifest=None)
job = DealerJob(bank, d / "out", dealer_name="prov", logger=lambda m: None)
job.use_keyframe_plan(d / "nyckelbilder.json")
sent = {}
class Fake:
    def upload_file(self, p): sent.setdefault("uploads", []).append((Path(p).name, probe(p).frames)); return "runway://" + Path(p).name
    def create_video_edit(self, src, kf, prompt, seed=None, keyframes=None): sent["source"] = src; sent["keyframes"] = keyframes; return {"id": "t-1"}
    def wait_for_task(self, *a, **k): return {"output": ["x"]}
    def cost_credits(self, done): return 112
    def output_url(self, done): return "x"
    def download(self, url, dst): shutil.copyfile(svar or d / "out" / "prov" / "generated" / "blocks" / "_kalla" / "block_02-forlangd.mp4", dst)
job._client = Fake()
job._run_block("block_02", "runway://dealer_keyframe.png", "abc", 7, {"VILA": "runway://dealer_keyframe.png"})
st = job.state["blocks"]["block_02"]
print(json.dumps({"sent": sent, "padFrames": st.get("padFrames"), "keyframes": st.get("keyframes"), "frames": probe(job.block_file("block_02")).frames, "framesOk": (st.get("qa") or {}).get("framesOk")}))
`;
  // Ingen __pycache__ i dealer_factory: image.test.mjs prövar parallellt att avbilden bara kopierar källfiler.
  const r = spawnSync('python', ['-c', script, df, dir], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim().split('\n').at(-1));
  // Källan förlängd 87 → 96 rutor (4 s) och uppladdad så; nyckelbilderna VILA 0, 3,3333 och 3,5833 s.
  assert.deepEqual(out.sent.uploads, [['block_02-forlangd.mp4', 96]]);
  assert.deepEqual(out.sent.keyframes, [{ uri: 'runway://dealer_keyframe.png', seconds: 0 }, { uri: 'runway://dealer_keyframe.png', seconds: 3.3333 }, { uri: 'runway://dealer_keyframe.png', seconds: 3.5833 }]);
  assert.deepEqual([out.padFrames, out.keyframes.map(k => k.seconds)], [9, [0, 3.3333, 3.5833]]);
  // Svaret (96 rutor) skärs tillbaka till blockets 87, så att QA och split gäller blocket.
  assert.deepEqual([out.frames, out.framesOk], [87, true]);
  // Ett betalt svar med färre rutor än källan (80): inget kast, inget skuret, och QA säger framesOk false (granskningen #1172).
  const dir2 = await mkdtemp(join(tmpdir(), 'df-nyckelbilder-kort-'));
  for (const fil of ['block_02.mp4', 'plan.json', 'nyckelbilder.json']) await writeFile(join(dir2, fil), await readFile(join(dir, fil)));
  assert.equal(lavfi(join(dir2, 'kort-svar.mp4'), 80), 0);
  const r2 = spawnSync('python', ['-c', script, df, dir2, join(dir2, 'kort-svar.mp4')], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r2.status, 0, r2.stderr);
  const out2 = JSON.parse(r2.stdout.trim().split('\n').at(-1));
  assert.deepEqual([out2.frames, out2.framesOk], [80, false]);
});

// Granskningen av #1172: startbilden vid 0 s också utan en posgräns där, och sidans pris = workerns verkliga källa för
// varje klipp och block i båda bankerna (regeln om hela sekunder finns bara i snabb-omgor.mjs kallaForNyckelbild).
test('the start image is always sent at 0 s, and the page price is the worker\'s real source for every clip and block in both banks', () => {
  // Ett block vars första gräns ligger efter ruta 0: referensbilden vid 0 s ändå (VILA), med egen bild.
  const sen = { block: 'block_x', frames: 60, segments: [{ name: 'a', startFrame: 10, endFrameExclusive: 50, poses: 'VILA→VILA' }] };
  assert.deepEqual(nyckelbilder({ block: sen, bilder: { VILA: 'v' }, startBild: 'k' }).keyframes[0], { ruta: 0, pose: 'VILA', bild: 'k', roll: 'start', egen: true, sekunder: 0 });
  assert.equal(nyckelbilder({ block: sen, bilder: { VILA: 'v' } }).keyframes[0].ruta, 0, 'utan egen bild: den första gränsens pose');
  // Regeln: en nyckelbild i ruta 50 ryms inte i 51 rutor (2 s) → 72; i ruta 48 ryms den i 49.
  assert.deepEqual([kallaForNyckelbild(50, 51), kallaForNyckelbild(48, 49), kallaForNyckelbild(183, 184)], [72, 49, 192]);
  const aleph2 = rutor => Math.ceil(rutor / 24 * 28);
  for (const [filmbank, plan] of [['paow', PLAN_PAOW], ['astrid2', PLAN_ASTRID2]]) {
    for (const b of plan.blocks) {
      // Hela blocket: i steget dealer (bara VILA-bild) och i omgörningen (VILA och REDO, referensbilden vid 0 s).
      const sida = SNABB_BLOCKBANKER[filmbank].find(row => row.block === b.block).ovre;
      for (const bilder of [{ VILA: 'v' }, { VILA: 'v', REDO: 'r' }]) assert.equal(aleph2(nyckelbilder({ block: b, bilder, startBild: 'k' }).kallaRutor), sida, `${filmbank} ${b.block}`);
      // Varje klipp som omgörningen tar: källan som workern skär (minst 49 rutor, förlängd för nyckelbilderna).
      for (const seg of b.segments.filter(s => s.write !== false && /^(pos|hole|flip|vila_till|redo_till)/.test(s.name))) {
        const rutor = seg.endFrameExclusive - seg.startFrame, start = String(seg.poses).toUpperCase().match(/VILA|REDO/)[0];
        const nb = nyckelbilder({ block: b, fran: seg.startFrame, till: seg.endFrameExclusive - 1, kallaRutor: Math.max(rutor, 49), bilder: { VILA: 'v', REDO: 'r' }, start });
        assert.equal(omgorKostnad([seg.name], { filmbank }).hogst, aleph2(nb.kallaRutor), `${filmbank} ${seg.name}`);
        assert.equal(omgorKallaRutor(rutor), nb.kallaRutor, `${filmbank} ${seg.name}`);
      }
    }
  }
});
