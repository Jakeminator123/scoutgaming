// Snitten och läget mot rörelselistan: den riktiga och två påhittade. Ett fel om den riktiga listan säger aldrig vilken film
// det gäller, hur många de är eller vad ett ankare heter, för loggen är publik.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { klipprad } from '../klipprad.ts';
import { foreslaSnitt, lageMotListan, provaSnitt, type Snitt, type Snittled } from '../tagning.ts';
import { avtryck, HELA, KAPADE } from './smalistor.ts';

type Rutor = { readonly forsta: number; readonly sista: number };

/** Snittet för följden, när inget brister och det går igenom prövningen. Tagningen slutar `efter` rutor efter följden. */
function snittet(lista: Lista, foljd: readonly string[], film: Rutor, efter = 0): Snitt {
  const { snitt, brister } = foreslaSnitt(lista, foljd, film);
  assert.deepEqual(brister, []);
  assert.ok(snitt);
  assert.deepEqual(provaSnitt(snitt, { rutor: film.sista + 1 + efter }), []);
  return snitt;
}
const hela = ({ rutor }: Rad): Rutor => ({ forsta: 0, sista: rutor - 1 });
const intervallen = ({ led }: Snitt): number[][] => led.map(({ forsta, sista }) => [forsta, sista]);
const knutarna = ({ knutar }: Snittled): number[][] => knutar.map(({ filmruta, rorelseruta }) => [filmruta, rorelseruta]);
const lagena = ({ led }: Snitt, lista: Lista): string[] => led.map((ett) => lageMotListan(ett, lista));

test('varje serie i listan ger precis listans skarvar, och varje led visar rätt film', () => {
  const rutorna = new Map(LISTA.rader.map((rad) => [rad.avtryck, rad.rutor]));
  const serier = LISTA.rader.filter(({ handling, skarvar }) => handling === undefined && skarvar?.length);
  assert.ok(serier.length > 0, 'Listan har ingen serie, så provet prövar inget.');
  for (const rad of serier) {
    const { snitt } = foreslaSnitt(LISTA, [rad.avtryck], hela(rad));
    assert.ok(snitt, 'En serie i listan fick inget förslag.');
    assert.ok(provaSnitt(snitt, { rutor: rad.rutor }).length === 0, 'Ett förslag för en serie nekas av provaSnitt.');
    const skarvar = snitt.led.slice(1).map(({ forsta }, i) => [snitt.led[i]!.sista, forsta]);
    const listans = rad.skarvar!.map(([forsta, sista]) => [forsta, sista]);
    assert.ok(JSON.stringify(skarvar) === JSON.stringify(listans), 'En serie fick andra skarvar än listans.');
    assert.ok(snitt.led[0]!.forsta === 0 && snitt.led.at(-1)!.sista === rad.rutor - 1, 'Leden täcker inte hela serien.');
    for (const led of snitt.led) {
      const vantat = led.handling === null ? 'utan-plats' : 'passar';
      assert.ok(lageMotListan(led, LISTA) === vantat, 'Ett led i ett nytt förslag har fel läge mot sin egen lista.');
      if (led.handling === null) continue;
      const { avtryck: filmen, forsta, sista } = led.rorelse!;
      assert.ok(forsta === 0 && sista === rutorna.get(filmen)! - 1, 'Ett led med handling följer inte hela filmen som visar det.');
    }
  }
});

test('varje film med handling och nivå i listan blir ett led som passar', () => {
  // En delning från en annan hand har ingen plats här, se delning.test.ts.
  const filmer = LISTA.rader.map(klipprad).filter(({ handling, niva }) => handling !== undefined && niva !== undefined);
  assert.ok(filmer.length > 0, 'Listan har ingen film med handling och nivå, så provet prövar inget.');
  for (const rad of filmer) {
    const { snitt } = foreslaSnitt(LISTA, [rad.avtryck], hela(rad));
    assert.ok(snitt?.led.length === 1, 'En film med handling blev inte ett enda led.');
    assert.ok(provaSnitt(snitt, { rutor: rad.rutor }).length === 0, 'Ett förslag för en film nekas av provaSnitt.');
    assert.ok(lageMotListan(snitt.led[0]!, LISTA) === 'passar', 'En film i listan passar inte i sin egen lista.');
  }
});

test('hela givar: serien delas vid skarvarna, och varje led vet vad det visar', () => {
  const snitt = snittet(HELA, [avtryck(6)], { forsta: 0, sista: 90 });
  assert.deepEqual(intervallen(snitt), [[0, 10], [10, 16], [16, 36], [36, 60], [60, 90]]);
  assert.deepEqual(
    snitt.led.map(({ handling, plats, hand, kort, riktning }) => [handling, plats, hand, kort, riktning]),
    [['hamta', null, null, null, null], ['ta', null, null, null, null], ['lagg', 2, 1, 1, null], ['lagg', 5, 1, 1, null], ['lagg', null, null, 1, null]],
  );
  assert.deepEqual([snitt.led[4]!.fran, snitt.led[4]!.till], [{ namn: 'greppet', version: 'c'.repeat(16) }, { namn: 'vilar', version: 'a'.repeat(16) }]);
  assert.deepEqual(lagena(snitt, HELA), ['passar', 'passar', 'passar', 'passar', 'passar']);
});

test('hela givar i halva takten, med stilla rutor före och efter: snitten och landningen följer med', () => {
  const film = { forsta: 5, sista: 50 };
  const snitt = snittet(HELA, [avtryck(6)], film, 9);
  assert.deepEqual(intervallen(snitt), [[5, 10], [10, 13], [13, 23], [23, 35], [35, 50]]);
  // Filmerna en och en i samma ordning är samma följd.
  assert.deepEqual(snittet(HELA, [1, 2, 3, 4, 5].map(avtryck), film, 9), snitt);
  const forst = snitt.led.map(({ rorelse }) => rorelse!.forsta);
  assert.deepEqual(
    snitt.led.map((led, i) => knutarna(led).map(([filmruta, rorelseruta]) => [filmruta, rorelseruta! - forst[i]!])),
    [[[5, 0], [10, 10]], [[10, 0], [13, 6]], [[13, 0], [19, 12], [23, 20]], [[23, 0], [30, 14], [35, 24]], [[35, 0], [40, 10], [50, 30]]],
  );
});

test('avrundningen görs från följdens början, så felet växer inte', () => {
  // En film på 119 rutor för en rörelse på 91: skarvarna ligger på 13,1, 20,98, 47,2 och 78,7.
  assert.deepEqual(intervallen(snittet(HELA, [avtryck(6)], { forsta: 0, sista: 118 })), [[0, 13], [13, 21], [21, 47], [47, 79], [79, 118]]);
});

test('kapade led: rutorna där dealern står still hör inte till något led', () => {
  const lika = snittet(KAPADE, [avtryck(24)], { forsta: 0, sista: 66 });
  assert.deepEqual(intervallen(lika), [[0, 8], [8, 13], [17, 30], [30, 37], [37, 50], [50, 57], [57, 66]]);
  const dubbla = snittet(KAPADE, [avtryck(24)], { forsta: 10, sista: 142 }, 20);
  assert.deepEqual(intervallen(dubbla), [[10, 26], [26, 36], [44, 70], [70, 84], [84, 110], [110, 124], [124, 142]]);
  const [ut, hem] = [dubbla.led[2]!, dubbla.led[3]!];
  assert.deepEqual([ut.handling, ut.plats, ut.hand, ut.kort, hem.handling, hem.kort], ['kort-ut', 3, 2, 3, 'kort-hem', 3]);
  // Ankaret är ställningens namn, inte dess nyckel i listan.
  assert.deepEqual([ut.till, hem.fran], [{ namn: 'over-filten', version: '4'.repeat(16) }, { namn: 'over-filten', version: '4'.repeat(16) }]);
  assert.deepEqual(knutarna(ut).map(([filmruta, rorelseruta]) => [filmruta, rorelseruta! - ut.rorelse!.forsta]), [[44, 0], [66, 11], [70, 13]]);
  assert.equal(hem.knutar.length, 2);
  // Ingen egen film visar slutet, så det blir inget klipp. Då följer ledet serien, med seriens rutor.
  const slutet = dubbla.led[6]!;
  assert.deepEqual([slutet.handling, slutet.rorelse], [null, { avtryck: avtryck(24), forsta: 57, sista: 66 }]);
  assert.deepEqual(knutarna(slutet), [[124, 57], [136, 63], [142, 66]]);
  assert.deepEqual(lagena(dubbla, KAPADE), [...Array(6).fill('passar'), 'utan-plats']);
});

test('en film med flera segment ger aldrig en bit sin handling, fast den börjar med samma bilder och står först', () => {
  const [lang] = KAPADE.rader;
  assert.deepEqual([lang!.handling, lang!.segment.length], ['strack-och-nyp', 2]);
  const { led } = snittet(KAPADE, [avtryck(24)], { forsta: 0, sista: 66 });
  assert.equal(lang!.segment[0], KAPADE.rader.find((rad) => rad.avtryck === avtryck(24))!.segment[0]);
  assert.deepEqual(led.slice(0, 2).map(({ handling, rorelse }) => [handling, rorelse!.avtryck]), [['strack', avtryck(17)], ['nyp', avtryck(18)]]);
});

test('en film med handling är ett led också när den har en skarv inuti, och riktningen följer med', () => {
  const snitt = snittet(KAPADE, [avtryck(25), avtryck(23)], { forsta: 0, sista: 36 });
  assert.deepEqual(intervallen(snitt), [[0, 11], [11, 36]]);
  assert.deepEqual([snitt.led[0]!.plats, snitt.led[0]!.hand, snitt.led[0]!.riktning], [3, null, 'ut']);
  assert.deepEqual(knutarna(snitt.led[1]!), [[11, 0], [21, 10], [36, 25]]);
  assert.deepEqual(lagena(snitt, KAPADE), ['passar', 'passar']);
});

test('visar flera filmer samma bilder går en med nivå före en parkerad, och sedan den första i listan', () => {
  const { niva: _, ...utanNiva } = HELA.rader[2]!;
  const parkerad: Rad = { ...utanNiva, avtryck: avtryck(32) };
  const senare: Rad = { ...HELA.rader[2]!, avtryck: avtryck(33) };
  for (const rader of [[parkerad, ...HELA.rader, senare], [...HELA.rader, parkerad, senare]]) {
    const lista = { ...HELA, rader };
    const snitt = snittet(lista, [avtryck(6)], { forsta: 0, sista: 90 });
    assert.equal(snitt.led[2]!.rorelse!.avtryck, avtryck(3));
    assert.equal(lageMotListan(snitt.led[2]!, lista), 'passar');
  }
});

/** Bristerna för en följd som inte går att lägga. Ingen brist får säga ett avtryck. */
function bristerna(lista: Lista, foljd: readonly string[], film: Rutor): string {
  const { snitt, brister } = foreslaSnitt(lista, foljd, film);
  assert.equal(snitt, null);
  assert.ok(brister.length > 0);
  const text = brister.join('\n');
  for (const ett of foljd) assert.ok(!text.includes(ett.slice(0, 8)), 'En brist säger filmens avtryck.');
  return text;
}

test('en tom följd och en okänd film brister, och bristen säger filmens nummer', () => {
  const film = { forsta: 0, sista: 60 };
  assert.match(bristerna(HELA, [], film), /tom/);
  assert.match(bristerna(HELA, [avtryck(1), avtryck(200), avtryck(2)], film), /film 2\b/i);
  assert.match(bristerna(HELA, [avtryck(1), avtryck(2), avtryck(200)], film), /film 3\b/i);
});

test('två filmer som inte möts och en film som får för få rutor brister', () => {
  assert.match(bristerna(HELA, [avtryck(1), avtryck(2), avtryck(2)], { forsta: 0, sista: 60 }), /\b3\b/);
  // Samma ankarnamn i två versioner är inte samma ankare.
  assert.match(bristerna(KAPADE, [avtryck(18), avtryck(19), avtryck(22)], { forsta: 0, sista: 60 }), /\b3\b/);
  // Den tredje filmen är kortast och får ingen egen ruta.
  assert.match(bristerna(HELA, [avtryck(5), avtryck(1), avtryck(2), avtryck(3)], { forsta: 0, sista: 5 }), /film 3\b/i);
});

const LED = (): Snittled => snittet(HELA, [avtryck(3)], { forsta: 0, sista: 20 }).led[0]!;
/** Listan med en ändrad film. */
const med = (nr: number, andring: Partial<Rad>): Lista => ({
  ...HELA,
  rader: HELA.rader.map((rad) => (rad.avtryck === avtryck(nr) ? { ...rad, ...andring } : rad)),
});
const medGreppet = (ankare: string, version: string, lista: Lista = HELA): Lista => ({ ...lista, poser: { ...lista.poser, greppet: { ankare, version } } });

test('läget: passar, äldre rörelse och annat ankare när listan ändras och ledet står kvar', () => {
  const led = LED();
  const c = 'c'.repeat(16);
  assert.equal(lageMotListan(led, HELA), 'passar');
  assert.equal(lageMotListan(led, med(3, { avtryck: avtryck(30) })), 'aldre-rorelse');
  assert.equal(lageMotListan(led, medGreppet('greppet', 'd'.repeat(16))), 'annat-ankare');
  assert.equal(lageMotListan(led, medGreppet('nytt-namn', c)), 'annat-ankare');
  assert.equal(lageMotListan(led, med(3, { till: 'vilar' })), 'annat-ankare');
  // Är både ställningen och filmen nya är det ankaret som säger mest.
  assert.equal(lageMotListan(led, medGreppet('greppet', 'd'.repeat(16), med(3, { avtryck: avtryck(30) }))), 'annat-ankare');
  // En film till med samma mål gör inte ledet äldre.
  const syskon = { ...HELA.rader[2]!, avtryck: avtryck(31), till: 'vilar' };
  assert.equal(lageMotListan(led, { ...HELA, rader: [syskon, ...HELA.rader] }), 'passar');
  // Slutar ledets film någon annanstans i dag gäller den film som går mellan ledets ankare.
  const flyttad = med(3, { till: 'vilar' });
  const ny = { ...HELA.rader[2]!, avtryck: avtryck(31) };
  assert.equal(lageMotListan(led, { ...flyttad, rader: [...flyttad.rader, ny] }), 'aldre-rorelse');
});

test('läget: ankaret prövas i båda ändarna, var för sig', () => {
  const led = snittet(HELA, [avtryck(1)], { forsta: 0, sista: 10 }).led[0]!;
  assert.equal(lageMotListan(led, HELA), 'passar');
  for (const [nyckel, ankare] of [['vilar', led.fran], ['vid-lucka', led.till]] as const) {
    const nyVersion = { ankare: ankare.namn, version: 'd'.repeat(16) };
    assert.equal(lageMotListan(led, { ...HELA, poser: { ...HELA.poser, [nyckel]: nyVersion } }), 'annat-ankare', nyckel);
  }
  assert.equal(lageMotListan(led, med(1, { fran: 'greppet' })), 'annat-ankare');
  assert.equal(lageMotListan(led, med(1, { till: 'greppet' })), 'annat-ankare');
});

test('läget: utan plats när ingen film med nivå gör samma sak', () => {
  const led = LED();
  assert.equal(lageMotListan(led, { ...HELA, rader: HELA.rader.filter((rad) => rad.avtryck !== avtryck(3)) }), 'utan-plats');
  for (const mal of [{ plats: 3, hand: 1, kort: 1 }, { plats: 2, hand: 2, kort: 1 }, { plats: 2, hand: 1, kort: 2 }] as const) {
    assert.equal(lageMotListan(led, med(3, { mal })), 'utan-plats');
  }
  assert.equal(lageMotListan(led, med(3, { handling: 'annat' })), 'utan-plats');
  assert.equal(lageMotListan({ ...led, riktning: 'in' }, HELA), 'utan-plats');
  // En parkerad film ger ingen plats, fast den står i listan.
  assert.equal(lageMotListan(snittet(HELA, [avtryck(7)], { forsta: 0, sista: 12 }).led[0]!, HELA), 'utan-plats');
});

test('ett led utan rörelse kan bara få ankaret och platsen prövade', () => {
  const led = { ...LED(), rorelse: null, knutar: [] };
  assert.equal(lageMotListan(led, med(3, { avtryck: avtryck(30) })), 'passar');
  assert.equal(lageMotListan(led, medGreppet('greppet', 'd'.repeat(16))), 'annat-ankare');
  assert.equal(lageMotListan({ ...led, plats: 7 }, HELA), 'utan-plats');
});

const PAHITTADE = [...Object.keys(HELA.poser), ...Object.keys(KAPADE.poser), 'med.punkt', 'på-ön'];
const NAMN = [...new Set(Object.entries(LISTA.poser).flatMap(([nyckel, { ankare }]) => [nyckel, ankare]))];
/** Raderna i texten där ett av namnen står för sig. Svaret säger bara radens nummer. */
function raderMedNamn(text: string, namnen: readonly string[] = NAMN): number[] {
  // Bara tecken som är syntax skyddas: med flaggan u är till exempel \- ett fel, och felet skulle skriva ut namnet.
  const monster = namnen.map((namn) => new RegExp(`(?<![\\p{L}\\d_])${namn.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\d_])`, 'u'));
  return text.split('\n').flatMap((rad, i) => (monster.some((ett) => ett.test(rad)) ? [i + 1] : []));
}

test('inget ankare och ingen nyckel ur listan står utskriven i paketets kod', () => {
  // Sökningen hittar varje namn, både som text och som fält.
  assert.ok(NAMN.length > 0, 'Listan har inga ställningar, så provet prövar inget.');
  for (const namn of NAMN) assert.ok(raderMedNamn(`const a = 1;\nconst b = '${namn}';`).join() === '2', 'Sökningen missar ett namn i en text.');
  assert.ok(raderMedNamn(`poser.${NAMN[0]!}!`).length === 1, 'Sökningen missar ett namn som fält.');
  assert.deepEqual(raderMedNamn("const b = 'ett annat ord';"), []);
  // Ett nytt namn i listan får ha bindestreck, punkt eller å, ä och ö.
  for (const namn of PAHITTADE) assert.deepEqual(raderMedNamn(`const a = 1;\nconst b = '${namn}';`, [namn]), [2], namn);
  assert.deepEqual(raderMedNamn("const b = 'medxpunkt';", ['med.punkt']), []);

  const mapp = join(import.meta.dirname, '..');
  const filer = readdirSync(mapp, { recursive: true, encoding: 'utf8' }).filter((fil) => fil.endsWith('.ts') && !/^(prov|node_modules)[\\/]/.test(fil));
  assert.ok(filer.includes('tagning.ts'));
  assert.deepEqual(filer.flatMap((fil) => raderMedNamn(readFileSync(join(mapp, fil), 'utf8')).map((rad) => `${fil}:${rad}`)), []);
});
