// Referensbildens korrigering (inramning.mjs referensKorrigering/korrigeraReferensbild, dealer.mjs referensbild): en bild
// som hamnar fel mot bordet skalas lodrätt kring hjässan och flyttas lodrätt till filmbankens inramning i stället för att en
// ny bild beställs. Bilderna är syntetiska (ffmpeg kodar dem); inget betalt, ingen Dealer Factory (en fake).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FINGER_TOLERANS, REFERENS_FLYTT_MAX, REFERENS_FORSOK, REFERENS_SKALA, bedomKorrigerad, filmbankensLage, fingrarAv, inramningAv,
  korrigeraReferensbild, korrigeringsFilter, korrigeringsGeometri, korrigeringsOrdning, matBild, ramIdentitetSkal, referensKorrigering,
  referensKorrigeringText,
} from '../pipelines/snabblage/lib/inramning.mjs';
import { _intern as dealerIntern, arInstallerad, nyckelprov, referensJobb } from '../pipelines/snabblage/lib/dealer.mjs';

const W = 1080, H = 1920;
const harFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const ffmpegProv = { skip: !harFfmpeg && 'ffmpeg saknas', timeout: 180_000 };

/**
 * En grönskärmsbild: ljusare grönt relingsband på rail (rail −1 … +1), mörkt huvud från hjassa, mörk torso ned till
 * fingrar (handkolumnerna x 300–780) och en mörk "sko" som slutar på sko. railColor = bakgrunden: ingen reling.
 */
function bild({ hjassa = 150, rail = 740, fingrar = rail - 3, sko = rail + 28, railColor = [90, 250, 110] } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (x0, y0, x1, y1, c) => { for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = x0; x < x1; x++) rgb.set(c, (y * W + x) * 3); };
  fill(0, 0, W, H, [40, 200, 70]);
  fill(0, rail - 1, W, rail + 2, railColor);
  fill(460, hjassa, 620, hjassa + 220, [70, 45, 35]);   // huvudet
  fill(510, hjassa + 220, 570, hjassa + 250, [70, 45, 35]);   // halsen
  fill(300, hjassa + 250, 780, fingrar + 1, [30, 30, 30]);   // kroppen och händerna ned till fingertopparna
  if (sko !== null) fill(860, sko - 50, 960, sko + 1, [20, 20, 20]);
  return rgb;
}
function png(file, opts) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', file], { input: bild(opts) });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const ctxFor = (dir, extra = {}) => ({ namn: 'kalle', roots: { nyDealer: join(dir, 'state'), bank: join(dir, 'bank') }, tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' },
  send: true, tvinga: [], log: () => {}, journal: { rows: [], plan(row) { this.rows.push({ typ: 'PLAN', ...row }); }, betalt(row) { this.rows.push({ typ: 'BETALT', ...row }); } }, ...extra });
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');

// Filmbankens VILA i Standard 2 (astrid2-v1, mätt 2026-11-07): bordskant 737, hjässa 166, fingertoppar 842, sko 794.
const BANK = { bordskant: 737, hjassa: 166, fingrar: 842, sko: { y: 794 } };

test('korrigeringens beräkning: skala kring hjässan och flytt till bankens rad, ankaret och spärrarna', () => {
  // Mauds bild 3: relingens skala 0,953 och fingertopparnas 0,949 stämmer (inom 2 %): relingen styr.
  const b3 = referensKorrigering({ bordskant: 764, hjassa: 165, fingrar: 877 }, BANK);
  assert.deepEqual([b3.atgard, b3.ankare, b3.skala, b3.flytt, b3.kring], ['korrigera', 'relingen', 0.9533, 1, 165]);
  assert.equal(b3.fingerSkala, 0.9494);
  // Mauds bild 1: skala 0,961, flytt −14 (hjässan 180 hamnar på 166).
  assert.deepEqual(['ankare', 'skala', 'flytt'].map(k => referensKorrigering({ bordskant: 774, hjassa: 180, fingrar: 879 }, BANK)[k]), ['relingen', 0.9613, -14]);
  // Mauds bild 4: relingens skala 0,842 avviker 2,3 % från fingertopparnas 0,862: fingertopparna styr.
  const b4 = referensKorrigering({ bordskant: 835, hjassa: 157, fingrar: 941 }, BANK);
  assert.deepEqual([b4.ankare, b4.skala, b4.flytt], ['fingertopparna', 0.8622, 9]);
  // Med relingen tvingad ligger skalan utanför spärren.
  const b4r = referensKorrigering({ bordskant: 835, hjassa: 157, fingrar: 941 }, BANK, { ankare: 'relingen' });
  assert.equal(b4r.atgard, 'nekad'); assert.match(b4r.orsak, /skalan 0,842 ligger utanför 0,85–1,15 \(hjässa→reling 678 px mot filmbankens 571\)/);
  // Ingen reling: fingertopparna. Ingen hjässa: bara flytt (skala 1). Varken reling eller fingrar: nekad.
  assert.equal(referensKorrigering({ bordskant: null, hjassa: 165, fingrar: 877 }, BANK).ankare, 'fingertopparna');
  assert.deepEqual(['ankare', 'skala', 'flytt'].map(k => referensKorrigering({ bordskant: 764, hjassa: null, fingrar: null }, BANK)[k]), ['relingen', 1, -27]);
  assert.match(referensKorrigering({ bordskant: null, hjassa: 160, fingrar: null }, BANK).orsak, /varken reling eller fingertoppar/);
  // Flytten längre än 120 och skalan utanför 0,85–1,15 nekas; en bild som redan ligger rätt har inget att korrigera.
  assert.deepEqual(REFERENS_SKALA, [0.85, 1.15]); assert.equal(REFERENS_FLYTT_MAX, 120);
  assert.match(referensKorrigering({ bordskant: 870, hjassa: 300, fingrar: 975 }, BANK).orsak, /flytten -13\d px är längre än 120/);
  assert.match(referensKorrigering({ bordskant: 900, hjassa: 166, fingrar: 1035 }, BANK).orsak, /skalan 0,778 ligger utanför/);
  assert.match(referensKorrigering({ bordskant: 737, hjassa: 166, fingrar: 842 }, BANK).orsak, /inget att korrigera/);
  // Utan bankens fingertoppar (VILA saknas): relingen som förut.
  assert.equal(referensKorrigering({ bordskant: 764, hjassa: 165, fingrar: 877 }, { bordskant: 737, hjassa: 166 }).ankare, 'relingen');
});

test('korrigeringens geometri och ffmpeg-filter: bara lodrätt, bredden behålls, tomma rader i bakgrundsgrönt', () => {
  const g = korrigeringsGeometri({ skala: 0.9533, flytt: 1, kring: 165 });
  assert.deepEqual(g, { w: W, h: H, sh: 1830, oy: 9, topp: 9, botten: 81 });
  // Relingen 764 hamnar på oy + 764 · sh/H = 737.
  assert.ok(Math.abs(g.oy + 764 * g.sh / H - 737) < 0.6);
  assert.equal(korrigeringsFilter(g, [24, 201, 61]), 'scale=1080:1830:flags=lanczos,format=gbrp,pad=1080:1924:0:11:color=0x18c93d,crop=1080:1920:0:2,format=rgb24');
  // Större skala och flytt uppåt: duken rymmer bilden (pad aldrig mindre än bilden).
  const upp = korrigeringsGeometri({ skala: 1.1, flytt: -60, kring: 200 });
  assert.ok(upp.oy < 0 && upp.topp === 0 && upp.botten === 0);
  assert.match(korrigeringsFilter(upp, [0, 255, 0]), /^scale=1080:2112:flags=lanczos,format=gbrp,pad=1080:\d+:0:\d+:color=0x00ff00,crop=1080:1920:0:\d+,format=rgb24$/);
});

test('efterkontrollen: relingen och skon när de går att mäta, annars hjässan ± 10 och fingertopparna ± 6', () => {
  assert.equal(FINGER_TOLERANS, 6);
  const rut = (bordskant, hjassa, fingrar, sko) => ({ bordskant, relingStyrka: 20, hjassa, snitt: null, fingrar, sko: sko === null ? null : { y: sko } });
  const r = bedomKorrigerad(rut(738, 166, 844, 782), BANK);
  assert.deepEqual([r.godkand, r.prov], [true, 'relingen']);
  assert.equal(bedomKorrigerad(rut(749, 166, 842, 806), BANK).godkand, false, 'relingen mätbar: ± 4 gäller');
  const kropp = bedomKorrigerad(rut(null, 170, 847, null), BANK);
  assert.deepEqual([kropp.godkand, kropp.prov, kropp.fel], [true, 'hjässan och fingertopparna', []]);
  assert.match(bedomKorrigerad(rut(null, 170, 850, null), BANK).fel.join('; '), /fingertopparna 850 mot filmbankens 842 ± 6/);
  assert.match(bedomKorrigerad(rut(null, 180, 842, null), BANK).fel.join('; '), /hjässan 180 mot filmbankens 166 ± 10/);
  assert.match(bedomKorrigerad(rut(null, 166, 842, 830), BANK).fel.join('; '), /skons ände 830/);
  assert.match(bedomKorrigerad(rut(null, 166, null, null), BANK).fel.join('; '), /fingertopparna går inte att mäta/);
});

test('vid omkörning väljs försöket som klarat nyckelprovet med minst |rest| (Mauds läge: bild 3)', () => {
  const rad = (nr, rest, nyckel = true) => ({ nr, nyckelprov: { godkand: nyckel }, inramning: { rest } });
  const maud = [rad(1, 37), rad(2, 73), rad(3, 27), rad(4, 98), rad(5, 57), rad(6, 64)];
  assert.deepEqual(korrigeringsOrdning(maud).map(r => r.nr), [3, 1, 5, 6, 2, 4]);
  assert.deepEqual(korrigeringsOrdning([rad(1, 5, false), rad(2, null), rad(3, -30)]).map(r => r.nr), [3, 2], 'nyckelprovet krävs, utan reling sist');
  // Den korrigerade bilden bär dealerns ram som identitet (den klarade spärren), även om sista försöket är underkänt.
  const forsok = [{ ...rad(3, 27), korrigering: { godkand: true, sha256: 'abc' } }, { ...rad(6, 64), inramning: { rest: 64, godkand: false } }];
  assert.equal(ramIdentitetSkal({ referensbild: { forsok } }), 'den korrigerade referensbilden klarade spärren mot filmbanken');
  assert.equal(ramIdentitetSkal({ referensbild: { forsok: [{ korrigering: { godkand: true, sha256: null } }, { inramning: { godkand: false } }] } }), null);
  // Installerad: samma sha256, eller (avbrott före bokföringen) inläst ur den korrigerade filen.
  assert.equal(arInstallerad({ godkand: true, sha256: 'a' }, { sha256: 'a' }), true);
  assert.equal(arInstallerad({ godkand: true, sha256: 'a' }, { sha256: 'b' }), false);
  assert.equal(arInstallerad({ godkand: true, sha256: null, fil: '3-korrigerad-abc.png' }, { sha256: 'b', source: 'provided', providedFrom: '/w/05-dealer/referensbilder/3-korrigerad-abc.png' }), true);
  assert.equal(arInstallerad({ godkand: false, sha256: 'a' }, { sha256: 'a' }), false);
});

test('fingertopparna mäts som lägsta nycklade raden i handkolumnerna', () => {
  assert.equal(fingrarAv(bild({ rail: 740, fingrar: 760 })), 760);
  assert.equal(inramningAv(bild({ rail: 804 })).fingrar, 801);
  const tom = Buffer.alloc(W * H * 3); for (let i = 0; i < W * H; i++) tom.set([40, 200, 70], i * 3);
  assert.equal(fingrarAv(tom), null);
});

test('korrigeringen på en syntetisk bild: relingen på bankens rad, skon inom ± 16, och en nekad korrigering skriver ingen fil', ffmpegProv, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-refkorr-')), ctx = ctxFor(dir);
  await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
  png(join(ctx.roots.bank, 'pose_references', 'VILA.png'), { rail: 740, sko: 768 });
  const bank = await filmbankensLage(ctx);
  assert.equal(bank.hjassa, 150); assert.equal(bank.fingrar, 737);
  // Figuren 11 % för lång: relingen 804, skon 832, huvudet på bankens rad.
  const fil = png(join(dir, 'lang.png'), { rail: 804, sko: 832 }), ut = join(dir, 'lang-korrigerad.png');
  assert.equal((await matBild(ctx, fil, bank)).godkand, false);
  const k = await korrigeraReferensbild(ctx, fil, ut, bank);
  assert.equal(k.godkand, true, k.orsak); assert.equal(k.ankare, 'relingen');
  const r = k.inramning.rutor[0];
  assert.ok(Math.abs(r.bordskant - 740) <= 1 && Math.abs(r.sko - 768) <= 16 && Math.abs(r.hjassa - 150) <= 1, JSON.stringify(r));
  assert.match(referensKorrigeringText(k), /^ankare relingen, skala 0,90\d, flytt [+-]?\d px → bordskant 7[34]\d, sko \d+, fingrar \d+$/);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', ut], { encoding: 'utf8' });
  assert.equal(probe.stdout.trim(), '1080,1920');
  assert.equal((await nyckelprov(ctx, ut)).godkand, true);
  // Ingen reling (relingen i bakgrundens färg): fingertopparna styr och efterkontrollen prövar hjässan och fingertopparna.
  const utan = await korrigeraReferensbild(ctx, png(join(dir, 'utan.png'), { rail: 804, railColor: [40, 200, 70] }), join(dir, 'utan-korrigerad.png'), bank);
  assert.equal(utan.godkand, true, utan.orsak); assert.equal(utan.ankare, 'fingertopparna'); assert.equal(utan.inramning.prov, 'hjässan och fingertopparna');
  // 130 px för lågt: flytten är längre än 120, ingen fil.
  const nej = await korrigeraReferensbild(ctx, png(join(dir, 'lag.png'), { hjassa: 280, rail: 870, sko: 898 }), join(dir, 'lag-korrigerad.png'), bank);
  assert.equal(nej.godkand, false); assert.match(nej.orsak, /flytten -13\d px är längre än 120/);
  assert.equal(existsSync(join(dir, 'lag-korrigerad.png')), false);
});

/** Dealer Factory som fake: keyframe beställer nästa bild ur listan, split --keyframe läser in en färdig bild (use_keyframe). */
function fakeFactory(dir, bilder) {
  const out = join(dir, 'df', 'kalle'), state = { keyframe: {}, blocks: {} }, calls = [], installs = [];
  const file = join(out, 'generated', 'dealer_keyframe.png');
  return { out, calls, installs, state: async () => structuredClone(state),
    async cli(args) {
      await mkdir(join(out, 'generated'), { recursive: true });
      if (args[0] === 'split') {
        const src = args[args.indexOf('--keyframe') + 1];
        installs.push(src);
        await writeFile(file, await readFile(src));
        state.keyframe = { source: 'provided', providedFrom: src, sha256: await sha(file), file };
        return;
      }
      assert.equal(args[0], 'keyframe'); assert.ok(!args.includes('--keyframe'));
      calls.push(args[0]);
      const next = bilder[calls.length - 1];
      assert.ok(next, 'fler bilder än planerat');
      png(file, next);
      state.keyframe = { taskId: `task-${calls.length}`, credits: 7, sha256: await sha(file), file };
    } };
}
const plan = { tolkning: { dealer: { klader: 'beige knitted sweater' } } };

async function sparr(dir, bilder, opts = {}) {
  const ctx = ctxFor(dir, opts.ctx), F = fakeFactory(dir, bilder);
  await mkdir(join(ctx.roots.bank, 'pose_references'), { recursive: true });
  png(join(ctx.roots.bank, 'pose_references', 'VILA.png'), { rail: 740, sko: 768 });
  return { ctx, F };
}
const korDealer = async ({ ctx, F }) => {
  const out = await dealerIntern.referensbild(ctx, { F, n: 'kalle', portratt: join(ctx.roots.nyDealer, 'portratt.png'), plan });
  const delsteg = JSON.parse(await readFile(join(ctx.roots.nyDealer, 'kalle', 'snabblage', '05-dealer', 'delsteg.json'), 'utf8'));
  return { out, delsteg };
};

test('spärren: en underkänd bild korrigeras före nästa beställning, installeras i fabriken och korrigeras inte om', ffmpegProv, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-refkorr-sparr-'));
  const kedja = await sparr(dir, [{ rail: 804, sko: 832 }]);
  const logg = []; kedja.ctx.log = text => logg.push(text);
  const { out, delsteg } = await korDealer(kedja);
  assert.ok(out.sha256, JSON.stringify(out));
  assert.equal(kedja.F.calls.length, 1, 'ingen ny bild'); assert.equal(kedja.F.installs.length, 1);
  const rad = delsteg.referensbild.forsok[0];
  assert.equal(delsteg.referensbild.forsok.length, 1); assert.equal(rad.godkand, false);
  assert.deepEqual([rad.korrigering.godkand, rad.korrigering.fran, rad.korrigering.ankare, rad.korrigering.sha256], [true, 1, 'relingen', out.sha256]);
  assert.match(rad.korrigering.fil, /^1-korrigerad-[0-9a-f]{12}\.png$/);
  const mapp = join(kedja.ctx.roots.nyDealer, 'kalle', 'snabblage', '05-dealer', 'referensbilder');
  assert.ok(existsSync(join(mapp, rad.fil)) && existsSync(join(mapp, rad.korrigering.fil)), 'originalet ligger kvar bredvid den korrigerade');
  assert.deepEqual([delsteg.referensbild.status, delsteg.referensbild.sha256, delsteg.nyckelprov.sha256], ['korrigerad', out.sha256, out.sha256]);
  assert.ok(logg.some(t => /^dealer: referensbild 1 korrigerad: ankare relingen, skala 0,90\d, flytt [+-]?\d px → bordskant 7[34]\d, sko \d+/.test(t)), logg.join('\n'));
  assert.deepEqual(kedja.F.calls, ['keyframe']);
  assert.deepEqual(kedja.ctx.journal.rows.filter(r => r.typ === 'BETALT').map(r => r.jobb), [referensJobb(1)]);
  // Omkörning: samma bild, ingen ny rad, ingen ny korrigering eller beställning.
  const igen = await korDealer(kedja);
  assert.equal(igen.out.sha256, out.sha256);
  assert.equal(igen.delsteg.referensbild.forsok.length, 1); assert.equal(kedja.F.installs.length, 1); assert.equal(kedja.F.calls.length, 1);
});

test('Mauds läge: sex underkända bilder och inga block; omkörningen korrigerar den med minst rest och beställer ingen ny bild', ffmpegProv, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-refkorr-maud-'));
  // Sex bilder som den gamla kedjan underkände (relingen 27–98 px för lågt, huvudet nära bankens rad); bild 4 (rest 30)
  // ligger närmast och bild 6 är fabrikens referensbild.
  const rails = [804, 820, 812, 770, 830, 800];
  const kedja = await sparr(dir, rails.map(rail => ({ rail, sko: rail + 28 })));
  const { ctx, F } = kedja, L = join(ctx.roots.nyDealer, 'kalle', 'snabblage', '05-dealer');
  const bank = await filmbankensLage(ctx), forsok = [];
  await mkdir(join(L, 'referensbilder'), { recursive: true });
  for (let nr = 1; nr <= REFERENS_FORSOK; nr++) {
    await F.cli(['keyframe']);
    const s = await F.state(), fil = `${nr}-${s.keyframe.sha256.slice(0, 12)}.png`;
    await writeFile(join(L, 'referensbilder', fil), await readFile(s.keyframe.file));
    const inr = await matBild(ctx, s.keyframe.file, bank), nyckel = await nyckelprov(ctx, s.keyframe.file);
    assert.equal(inr.godkand, false);
    forsok.push({ nr, jobb: referensJobb(nr), sha256: s.keyframe.sha256, taskId: s.keyframe.taskId, fil, nyckelprov: nyckel, inramning: inr, godkand: false });
  }
  await writeFile(join(L, 'delsteg.json'), JSON.stringify({ referensbild: { status: 'bedömd', forsok } }));
  const { out, delsteg } = await korDealer(kedja);
  assert.ok(out.sha256, JSON.stringify(out));
  assert.equal(F.calls.length, REFERENS_FORSOK, 'ingen sjunde bild');
  assert.equal(F.installs.length, 1);
  const korrigerade = delsteg.referensbild.forsok.filter(r => r.korrigering?.godkand);
  assert.deepEqual(korrigerade.map(r => r.nr), [4]);
  assert.equal(korrigerade[0].korrigering.sha256, (await F.state()).keyframe.sha256);
  assert.equal(delsteg.referensbild.forsok.length, REFERENS_FORSOK);
  assert.equal(ramIdentitetSkal(delsteg), 'den korrigerade referensbilden klarade spärren mot filmbanken');
  // Nästa körning (blocken): samma bild, ingen ny korrigering.
  assert.equal((await korDealer(kedja)).out.sha256, out.sha256); assert.equal(F.installs.length, 1);
});
