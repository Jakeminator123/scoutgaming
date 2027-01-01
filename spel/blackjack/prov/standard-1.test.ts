// Hela rundor genom standard-1. Raderna görs om till en lista med en påhittad film var, och spelas som paketets egen lista.
// Bara här får kontraktet och standard-1 jämföras, för innehall läser aldrig spel. Inget prov nämner ett antal ur paketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortfoljd, Lista, Mal, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN, grafUr } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA, HANDLINGARNAS_MAL, KRAVDA, STAMNINGAR, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { forLanga, ospelbara, saknas, uppgifter } from '@scout/innehall-rorelsescheman/kontroll';
import { lasbarRad } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { HANDLINGAR, type Handling } from '../kontrakt/handlingar.ts';
import { STAMNINGAR as KONTRAKTETS } from '../kontrakt/onskan.ts';
import { RORELSETIDER } from '../kontrakt/tider.ts';
import { GRUNDRUNDOR, OVRIGA, type Runda } from './provrundor.ts';
import { brister, tackning, tarReserven, type Tackning } from './tackning.ts';

type Ankare = Schemarad['fran'];
const RUNDOR = [...GRUNDRUNDOR, ...OVRIGA];
const somText = ({ namn, version }: Ankare): string => `${namn} ${version}`;
/** Vilan och skon har sina namn i grafen. En annan version av dem är en annan ställning, dit ingen väg leder av sig själv. */
const pos = (ankare: Ankare): string =>
  (ankare.namn === VILAN || ankare.namn === SKON) && ankare.version === LISTA.poser[ankare.namn]!.version ? ankare.namn : somText(ankare);
const nyckel = (nr: number): string => `rad ${nr}`;

/** En film per rad, med ett enda segment. Kortet ligger på målets plats. En bortvald rad blir ingen film. */
function listaUr(rader: readonly Schemarad[]): Lista {
  const poser = Object.fromEntries(rader.flatMap(({ fran, till }) => [fran, till]).map((a) => [pos(a), { ankare: a.namn, version: a.version }]));
  const filmer = rader.map(({ handling, mal, niva, fran, till, rutor }, nr): Rad => {
    const lagger = (mal.plats === undefined ? `DC${mal.kort}` : `P${mal.plats}H${mal.hand}C${mal.kort}`) as NonNullable<Kortfoljd['lagger']>;
    return {
      avtryck: nyckel(nr), kategori: 'prov', mapp: `L${niva}`, niva, fran: pos(fran), till: pos(till), rutor, handling, segment: [nyckel(nr)],
      ...(Object.keys(mal).length > 0 ? { mal: mal as Mal } : {}), ...(handling === 'ge-kort' ? { kort: [{ rutor: [0, 1], lagger }] } : {}),
    };
  });
  return { ...LISTA, poser, rader: filmer.filter((_, nr) => rader[nr]!.val !== 'bortvald') };
}
const spelas = (rader: readonly Schemarad[], rundor: readonly Runda[] = RUNDOR): Tackning[] => {
  const graf = grafUr(listaUr(rader));
  return rundor.map((runda) => tackning(graf, runda));
};
/** Raderna som rundan spelar, i ordning. */
const raderna = (rader: readonly Schemarad[], { spelning: { led } }: Tackning): Schemarad[] =>
  led.map(({ film }) => rader.find((_, nr) => nyckel(nr) === film.avtryck)!);
const alla = (rader: readonly Schemarad[]): string[] => spelas(rader, GRUNDRUNDOR).flatMap((t) => brister(t));

const SPELADE = spelas(STANDARD_1);
const vander = ({ handling }: Schemarad): boolean => handling === 'vand-kort';

test('kraven i standard-1 är kontraktets, och varje handling har ett stadium', () => {
  assert.deepEqual([...KRAVDA].toSorted(), (Object.keys(HANDLINGAR) as Handling[]).filter((namn) => HANDLINGAR[namn].kravs).toSorted());
  assert.deepEqual([...new Set(STANDARD_1.map(({ handling }) => handling))].filter((namn) => !Object.hasOwn(HANDLINGAR, namn)), []);
  for (const { handling, mal } of STANDARD_1) {
    for (const falt of ['plats', 'hand', 'kort', 'riktning'] as const) {
      const krav = HANDLINGAR[handling as Handling][falt];
      if (krav === 'maste') assert.ok(mal[falt] !== undefined, `${handling} saknar ${falt}`);
      if (krav === 'aldrig') assert.equal(mal[falt], undefined, `${handling} har ${falt}`);
    }
  }
});

test('stämningarna som når spelaren är kontraktets', () => assert.deepEqual([...STAMNINGAR], [...KONTRAKTETS]));

test('handlingarna och målen som ett klippkort får ha är kontraktets', () => {
  const FALT = ['plats', 'hand', 'kort', 'riktning'] as const;
  const med = (namn: Handling, krav: string): string[] => FALT.filter((falt) => HANDLINGAR[namn][falt] === krav).toSorted();
  assert.deepEqual(
    Object.fromEntries(Object.entries(HANDLINGARNAS_MAL).map(([namn, { ska = [], kan = [] }]) => [namn, [ska.toSorted(), kan.toSorted()]])),
    Object.fromEntries((Object.keys(HANDLINGAR) as Handling[]).map((namn) => [namn, [med(namn, 'maste'), med(namn, 'far')]])),
  );
});

test('hela rundor går att spela med standard-1, och skrivs ut som läsbara rader', (t) => {
  const grund = new Set(GRUNDRUNDOR.map(({ namn }) => namn));
  assert.deepEqual(SPELADE.flatMap((en) => brister(en, grund.has(en.namn) ? undefined : tarReserven)), []);
  for (const en of SPELADE) {
    const rader = raderna(STANDARD_1, en).map(({ handling, mal, fran, till, slutord }) =>
      lasbarRad({ stadium: HANDLINGAR[handling as Handling].stadium, fran: fran.namn, till: till.namn, mal, slutord }));
    assert.ok(rader.length > 0, en.namn);
    t.diagnostic(`${en.namn}: ${rader.join(', ')}`);
  }
});

test('varje rad börjar i det ankare och den version där den förra slutade, från vilan till vilan', () => {
  for (const en of SPELADE) {
    let forra: Ankare = { namn: VILAN, version: LISTA.poser[VILAN]!.version };
    for (const { fran, till } of raderna(STANDARD_1, en)) {
      assert.deepEqual(fran, forra, en.namn);
      forra = till;
    }
    assert.equal(forra.namn, VILAN, en.namn);
  }
});

test('tiderna som ett schema låses mot är bordets, och varje grundrunda går med de första raderna', () => {
  assert.deepEqual(BORDETS_TIDER, { ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs });
  assert.deepEqual(alla(FORSTA_RADERNA), []);
});

test('klippen ryms i bordets tider', () => {
  assert.deepEqual(forLanga(STANDARD_1, { ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs }, LISTA.bilderPerSekund), []);
});

test('en bortvald rad spelas aldrig, hur kort den än är', () => {
  const kortare = { ...STANDARD_1.find(vander)!, rutor: 2 };
  const spelar = (val: Schemarad['val']): boolean => {
    const rader = [...STANDARD_1, { ...kortare, val }];
    return spelas(rader).some((en) => raderna(rader, en).includes(rader.at(-1)!));
  };
  assert.deepEqual([spelar('bortvald'), spelar('forval')], [false, true]);
  assert.ok(SPELADE.every((en) => raderna(STANDARD_1, en).every(({ val }) => val !== 'bortvald')));
});

test('fälls: utan en rad får varje grundrunda en lucka', () => {
  const fel = alla(STANDARD_1.filter((rad) => !vander(rad)));
  assert.equal(fel.length, GRUNDRUNDOR.length);
  for (const en of fel) assert.match(en, /\(vand-kort\): ingen film$/);
});

test('fälls: en rad med en annan version av ankaret går inte att nå', () => {
  const byt = (rad: Schemarad): Schemarad => (vander(rad) ? { ...rad, fran: { ...rad.fran, version: 'en annan' } } : rad);
  const fel = alla(STANDARD_1.map(byt));
  assert.equal(fel.length, GRUNDRUNDOR.length);
  for (const en of fel) assert.match(en, /\(vand-kort\): filmen finns men går inte att nå$/);
});

test('ett urval där en grundrunda stannar går aldrig att både låsa och lägga ut', () => {
  const kravs = uppgifter(STANDARD_1.filter((rad) => rad.kravs));
  // frysSchema nekar det som är ospelbart, och provaScen det som saknas.
  const nekas = (rader: readonly Schemarad[]): boolean => ospelbara(rader).length > 0 || saknas(uppgifter(rader), kravs).length > 0;
  const { ['true']: giv = [], ['false']: resten = [] } = Object.groupBy(STANDARD_1, ({ handling, mal }) => String(handling === 'ge-kort' && mal.plats !== undefined));
  const urval = new Map<string, readonly Schemarad[]>([
    ['bara raderna som kontraktet kräver', STANDARD_1.filter((rad) => rad.kravs)],
    ['korten till platserna bara fram till kortet', [...resten.filter(({ handling }) => handling !== 'hand-hem'), ...giv.filter(({ till }) => till.namn === 'A3')]],
  ]);
  // En väg i taget: alla förval med samma handling, slags mål och ankare.
  const vagar = Map.groupBy(STANDARD_1.filter(({ val }) => val === 'forval'), ({ handling, mal, fran, till }) =>
    `${handling} (${Object.keys(mal).join(', ')}) ${fran.namn} till ${till.namn}`);
  for (const [vag, bort] of vagar) urval.set(`utan ${vag}`, STANDARD_1.filter((rad) => !bort.includes(rad)));
  const stannar = [...urval].filter(([, rader]) => alla(rader).length > 0);
  assert.deepEqual(stannar.filter(([, rader]) => !nekas(rader)).map(([vad]) => vad), []);
  // De här stannar i dag. Annars prövar provet ingenting.
  const namnen = stannar.map(([vad]) => vad);
  for (const vad of [
    ...[...urval.keys()].slice(0, 2), `utan fran-skon () ${SKON} till ${VILAN}`, `utan till-skon () ${VILAN} till ${SKON}`,
    `utan samla-in () ${VILAN} till S1`, `utan samla-in () S1 till ${VILAN}`, `utan vila () ${VILAN} till ${VILAN}`,
  ]) assert.ok(namnen.includes(vad), vad);
  // Med vägen hem från skon räcker det som kontraktet kräver.
  const racker = STANDARD_1.filter((rad) => rad.kravs || rad.handling === 'fran-skon');
  for (const rader of [STANDARD_1, racker]) assert.deepEqual([nekas(rader), alla(rader)], [false, []]);
});
