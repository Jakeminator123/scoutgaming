import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { MATT } from '../matt.ts';
import { DEALERN, HANDER, PLATSVERSION, type Rad } from '../platser.ts';
import { PLATSFIL, taIn } from '../ta-in.ts';

const rot = mkdtempSync(join(tmpdir(), 'prov-ta-in-'));
after(() => rmSync(rot, { recursive: true, force: true }));
// Den tillfälliga kopian hamnar här, så att provet ser om den städas bort.
const tillfalligt = join(rot, 'tillfalligt');
mkdirSync(tillfalligt);
process.env['TEMP'] = process.env['TMP'] = process.env['TMPDIR'] = tillfalligt;

const radianer = (g: number) => (g * Math.PI) / 180;

/** Kort i games form: mitten och långsidans riktning. */
const kort = ({ vridning, mitt }: Rad) =>
  mitt.slice(0, 7).map(([x, z]) => ({ c: [x, 0.0001, z], l: [Math.sin(radianer(vridning)), 0, Math.cos(radianer(vridning))] }));

/** Kameran som games visar scenen med. */
function kamera() {
  const k = MATT.kamera;
  return {
    focalPx: k.brannvidd, pitch: radianer(k.lutning), roll: radianer(k.roll), height: k.hojd, centre: k.mitt,
    film: { width: k.bild.bredd, height: k.bild.hojd },
  };
}

/** Vårt bord skrivet som games skriver det. */
function live() {
  const { filt, sarg, hylla, sko, glidplatta, slask, skarkort, ringar, forsakring, golv } = MATT;
  return {
    felt: {
      centre: filt.mitt, radius: filt.radie, edgeZ: filt.bakkant, frontZ: filt.framkant, depth: filt.djup, widthAtEdge: filt.bredd,
    },
    rail: { width: sarg.bredd, above: sarg.over, below: sarg.under },
    shelf: { left: hylla.kant, back: hylla.djup },
    shoe: {
      foot: { byDealer: sko.fot.motDealern, towardPlayers: sko.fot.motSpelarna, back: sko.fot.bak },
      length: sko.langd, width: sko.bredd, backHeight: sko.hojdBak, frontHeight: sko.hojdFram,
      plateLean: radianer(sko.framlutning), windowLift: sko.mynningshojd, bedLean: radianer(sko.baddlutning),
      deckLength: sko.leklangd, frontCorners: sko.framsida,
    },
    clearPiece: { corners: glidplatta.horn, middle: glidplatta.mitt },
    box: { foot: slask.fot, width: slask.bredd, depth: slask.djup, height: slask.hojd, wall: slask.vagg, pile: slask.korthog },
    cutCard: { middle: skarkort.mitt, size: [skarkort.bredd, skarkort.djup] },
    betMarks: ringar.mitt,
    cardRule: { ringClear: ringar.friRadie },
    insuranceLine: { radius: forsakring.radie },
    insurance: forsakring.platser,
    floor: { feltOverFloor: golv.underFilten, giveOrTake: golv.osakerhet },
  };
}

/** Versionen i källan: vår egen utan avtrycket. */
const KALLVERSION = PLATSVERSION.replace(/-[^-]+$/, '');

type Andring = { kamera?: object; live?: (bord: ReturnType<typeof live>) => void; hander?: (h: ReturnType<typeof hander>) => void; version?: string; kod?: string };
const hander = () =>
  [1, 2, 3, 4, 5, 6, 7].map((plats) => ({
    plan: { plats, layout: { h1: kort(HANDER[`P${plats}H1`]!), h2: kort(HANDER[`P${plats}H2`]!) } },
  }));

/** En liten mapp med samma filer och namn som games, fylld med våra egna tal. */
function kalla(namn: string, andring: Andring = {}): string {
  const mapp = join(rot, namn);
  const skriv = (fil: string, text: string) => {
    mkdirSync(dirname(join(mapp, fil)), { recursive: true });
    writeFileSync(join(mapp, fil), text);
  };
  const [bord, givar, egna] = [live(), hander(), kort(DEALERN)];
  andring.live?.(bord);
  andring.hander?.(givar);
  const { bredd, hojd, tjocklek, horn } = MATT.kort;
  skriv('package.json', '{ "type": "module" }');
  skriv('gemensamt/tom.ts', 'export {};\n');
  skriv('rorelser/rigg/standarden/space.ts', `
    export const CARD = ${JSON.stringify({ width: bredd, height: hojd, thickness: tjocklek, corner: horn })};
    export const MARKEN = ${JSON.stringify(MATT.marker)};`);
  skriv('produktion/dealerkamera.ts', `export const dealerkamera = ${JSON.stringify({ ...kamera(), ...andring.kamera })};`);
  // Den som läser dealernas mått får ett fel.
  skriv('rorelser/rigg/standarden/table-live.ts', `
    export const LIVE = { ...${JSON.stringify(bord)}, get dealer(): never { throw Error('dealernas mått lästes'); } };`);
  skriv('spel/blackjack/placering.ts', `
    export const placeringsversion: string = ${JSON.stringify(andring.version ?? KALLVERSION)};
    ${andring.kod ?? ''}`);
  skriv('spel/blackjack/bas.ts', `export const givar = ${JSON.stringify(givar)};`);
  skriv('spel/blackjack/level-2.ts', `
    const rad = ${JSON.stringify(egna)};
    export const egna = [{ tidigare: [], kort: rad[2] }, { tidigare: rad.slice(0, 6), kort: rad[6] }];`);
  return mapp;
}

const innehall = (mapp: string) =>
  readdirSync(mapp, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .toSorted()
    .map((fil) => [fil, readFileSync(fil, 'utf8')]);

test('samma tal: inget skiljer, källan är orörd och den tillfälliga kopian är borta', () => {
  const mapp = kalla('lika');
  const fore = innehall(mapp);
  assert.deepEqual(taIn(mapp), { rader: ['Inget skiljer.'], skiljer: false });
  assert.deepEqual(innehall(mapp), fore);
  assert.deepEqual(readdirSync(tillfalligt), []);
});

test('ett ändrat mått visas men skrivs aldrig', () => {
  const mapp = kalla('matt', { live: (bord) => { bord.shoe.backHeight = 0.12; } });
  const platsfil = join(rot, 'matt-platser.ts');
  cpSync(PLATSFIL, platsfil);
  const mattfil = join(dirname(PLATSFIL), 'matt.ts');
  const fore = readFileSync(mattfil, 'utf8');
  assert.deepEqual(taIn(mapp, true, platsfil), {
    rader: ['Måttet sko.hojdBak är 0.117 här och 0.12 i games.', 'Måtten skrivs inte om. För in dem i matt.ts, höj versionen och kör igen.'],
    skiljer: true,
  });
  assert.equal(readFileSync(mattfil, 'utf8'), fore);
  assert.equal(readFileSync(platsfil, 'utf8'), readFileSync(PLATSFIL, 'utf8'));
});

test('kameran läses där games visar scenen, och en kamera som är flyttad bakåt syns', () => {
  const { rader } = taIn(kalla('kamera', { kamera: { focalPx: 3199.9, bakatM: 2.85 } }));
  assert.deepEqual(rader.slice(0, 2), [
    'Måttet kamera.brannvidd är 1290.3 här och 3199.9 i games.',
    'Måttet kamera.bakat är borta här och 2.85 i games.',
  ]);
});

test('ett flyttat kort visas, och --skriv skriver om lägena', () => {
  const mapp = kalla('kort', { hander: (h) => { h[6]!.plan.layout.h1[6]!.c[2]! += 0.001; } });
  const platsfil = join(rot, 'kort-platser.ts');
  cpSync(PLATSFIL, platsfil);

  const visat = taIn(mapp, false, platsfil);
  assert.equal(visat.skiljer, true);
  assert.ok(visat.rader.includes('Kortet P7H1C7 har flyttats 1,0 mm.'), visat.rader.join('\n'));
  assert.equal(readFileSync(platsfil, 'utf8'), readFileSync(PLATSFIL, 'utf8'), 'utan --skriv ändras ingenting');

  const skrivet = taIn(mapp, true, platsfil);
  assert.equal(skrivet.skiljer, false);
  const [gammal, ny] = [PLATSFIL, platsfil].map((fil) => readFileSync(fil, 'utf8').split('\n'));
  const rad = (text: string[], namn: string) => text.find((r) => r.startsWith(namn));
  assert.equal(rad(ny!, '  P7H1:'), rad(gammal!, '  P7H1:')!.replace('-1.2244]]', '-1.2234]]'));
  assert.equal(rad(ny!, '  P1H1:'), rad(gammal!, '  P1H1:'));
  assert.notEqual(rad(ny!, 'export const PLATSVERSION'), rad(gammal!, 'export const PLATSVERSION'), 'nya lägen får en ny version');
  assert.equal(ny!.at(-2), gammal!.at(-2), 'koden efter lägena är kvar');
  assert.deepEqual(taIn(mapp, false, platsfil), { rader: ['Inget skiljer.'], skiljer: false });
});

test('en rad med fel antal kort säger ifrån, och kopian städas ändå', () => {
  const mapp = kalla('kort-rad', { hander: (h) => { h[0]!.plan.layout.h2.pop(); } });
  assert.throws(() => taIn(mapp), /6 kort/);
  assert.throws(() => taIn(join(rot, 'finns-inte')), /^Error: Mappen är inte games: spel saknas i den\.$/);
  assert.deepEqual(readdirSync(tillfalligt), []);
});

test('sju platser krävs, var och en en gång', () => {
  assert.throws(() => taIn(kalla('sex-platser', { hander: (h) => { h.pop(); } })), /platserna 1,2,3,4,5,6\. /);
  assert.throws(() => taIn(kalla('dubbel-plats', { hander: (h) => { h[6]!.plan.plats = 6; } })), /platserna 1,2,3,4,5,6,6\. /);
});

test('en vriden rad visas', () => {
  const vrid = radianer(HANDER['P7H2']!.vridning + 2);
  const { rader, skiljer } = taIn(kalla('vriden', { hander: (h) => { h[6]!.plan.layout.h2[0]!.l = [Math.sin(vrid), 0, Math.cos(vrid)]; } }));
  assert.equal(skiljer, true);
  assert.ok(rader.includes('Raden P7H2 är vriden -48.7 grader. Här är den -50.7.'), rader.join('\n'));
});

test('korten i en annan storlek visas', () => {
  const platsfil = join(rot, 'skala-platser.ts');
  writeFileSync(platsfil, readFileSync(PLATSFIL, 'utf8').replace(/(P4H4: .*?skala: )[\d.]+/, '$10.9'));
  assert.deepEqual(taIn(kalla('skala'), false, platsfil).rader, [
    `Korten i P4H4 har storleken ${HANDER['P4H4']!.skala}. Här är den 0.9.`, 'Kör igen med --skriv för att skriva om lägena.',
  ]);
});

test('en ny version visas också när lägena är desamma', () => {
  const ny = PLATSVERSION.replace(KALLVERSION, 'giv-99');
  assert.deepEqual(taIn(kalla('version', { version: 'giv-99' })), {
    rader: [`Lägena heter ${ny}. Här heter de ${PLATSVERSION}.`, 'Kör igen med --skriv för att skriva om lägena.'], skiljer: true,
  });
});

test('en version med ett namn eller med kod följer aldrig med hit', () => {
  const platsfil = join(rot, 'namn-platser.ts');
  cpSync(PLATSFIL, platsfil);
  for (const [i, version] of ['giv-ett-namn', "giv-2'; kod(); '", 'giv-2\n'].entries()) {
    assert.throws(() => taIn(kalla(`namn-${i}`, { version }), true, platsfil), /^Error: Versionen i games ska heta giv- och ett nummer\.$/, version);
  }
  assert.equal(readFileSync(platsfil, 'utf8'), readFileSync(PLATSFIL, 'utf8'));
});

test('koden ur games får bara läsa sin egen kopia', () => {
  const fil = JSON.stringify(PLATSFIL);
  const ut = join(rot, 'utanfor.txt');
  const forsok = {
    laser: `import { readFileSync } from 'node:fs'; readFileSync(${fil});`,
    skriver: `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(ut)}, 'x');`,
    startar: `import { execFileSync } from 'node:child_process'; execFileSync(process.execPath, ['--version']);`,
  };
  for (const [namn, kod] of Object.entries(forsok)) assert.throws(() => taIn(kalla(namn, { kod })), /ERR_ACCESS_DENIED/, namn);
  assert.equal(existsSync(ut), false);
  assert.deepEqual(readdirSync(tillfalligt), []);
});

test('kommandot: flaggan --skriv, slutkoden och felen', () => {
  // En egen kopia av mappen, så att den riktiga platser.ts aldrig skrivs om.
  const bord = join(rot, 'bord');
  cpSync(dirname(PLATSFIL), bord, { recursive: true, filter: (fil) => !/[\\/](?:prov|node_modules)$/.test(fil) });
  const kor = (...ord: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(bord, 'ta-in.ts'), ...ord], { encoding: 'utf8' });
    return { status, stdout: stdout.trimEnd(), stderr: stderr.trimEnd() };
  };
  const lagen = () => readFileSync(join(bord, 'platser.ts'), 'utf8');
  const fore = lagen();
  const mapp = kalla('kommando', { version: 'giv-99' });

  const visat = kor(mapp);
  assert.equal(visat.status, 1, visat.stderr);
  assert.match(visat.stdout, /Kör igen med --skriv/);
  const bruk = 'Skriv vilken mapp games ligger i: node innehall/bord/ta-in.ts <mapp med games> [--skriv]';
  for (const ord of [[], ['--skriv'], ['--skirv', mapp], ['-skriv', mapp], [mapp, mapp]]) assert.deepEqual(kor(...ord), { status: 2, stdout: '', stderr: bruk });
  assert.deepEqual(kor(join(rot, 'finns-inte')), { status: 2, stdout: '', stderr: 'Mappen är inte games: spel saknas i den.' });
  assert.equal(lagen(), fore, 'utan --skriv ändras ingenting');

  assert.equal(kor(mapp, '--skriv').status, 0);
  assert.equal(lagen(), fore.replace(PLATSVERSION, PLATSVERSION.replace(KALLVERSION, 'giv-99')));
  assert.deepEqual(kor(mapp), { status: 0, stdout: 'Inget skiljer.', stderr: '' });
});
