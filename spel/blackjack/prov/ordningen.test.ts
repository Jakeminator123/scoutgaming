// Provhänderna från första given till insamlingen, genom det riktiga klippvalet. Facit räknas här ur läget och planen, och
// tiderna ur kontraktet. Inget prov nämner ett antal eller en fil ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { bordsvy, type Bordsbild, nastaAndring, taEmot, type Underlag } from '@scout/spel-blackjack-klient';
import { type Rorelseval, type Steg, valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import { RORELSETIDER } from '../kontrakt/tider.ts';
import { provhand, PROVHANDER } from '../spelbord/provhand.ts';

type Svar = ReturnType<typeof provhand>;
type Val = ReturnType<typeof valjRorelser<Schemarad>>;
type Mer = Partial<Pick<Rorelseval<Schemarad>, 'slump' | 'onskan'>>;
/** Kortets plats och vad som syns på det. */
type Bord = ReadonlyMap<string, string>;

const START = 1_000_000;
/** Tiderna avrundas till hela ms, ett led i taget. */
const AVRUNDNING = 2;
const BAKSIDAN = 'baksidan';
const IDN = PROVHANDER.map(({ id }) => id);
/** Som när studion har valt fler: varje film har en variant på samma väg. */
const VARIANTER = STANDARD_1.flatMap((rad): Schemarad[] =>
  (rad.val === 'forval' ? [rad, { ...rad, val: 'variant', hurOfta: 'ofta', slutord: 'en-till', stamning: 'glad', styrs: true }] : [rad]));
const SCHEMAN = { FORSTA_RADERNA, STANDARD_1, VARIANTER } as const;
/** Ett schema som låstes innan källhanden fanns: det har bara delningarna från handen närmast före. */
const LAST_SCHEMA = STANDARD_1.filter(({ mal }) => mal.franHand === undefined);

const stegen = (id: string): Svar[] =>
  Array.from({ length: PROVHANDER.find((en) => en.id === id)!.antalSteg }, (_, i) => provhand({ id, steg: i + 1, startAt: START }));
const text = (kort: { r: string; s: string } | null | undefined): string => (kort ? `${kort.r}${kort.s}` : BAKSIDAN);
const sorterat = (bord: Bord): [string, string][] => [...bord].sort(([a], [b]) => (a < b ? -1 : 1));

/** Var varje kort ligger när planen är spelad, ur läget och händelserna. `drag` är kortens dragnummer. */
function facit({ lage: { round }, presentation: { events } }: Svar, fore: Bord): { bord: Bord; drag: ReadonlyMap<string, number> } {
  if (!round) return { bord: events.some(({ type }) => type === 'idle') ? new Map() : fore, drag: new Map() };
  const dealerns = new Map(round.dealer.map((kort) => [kort.shoeDraw!, text(kort)]));
  if (round.holeDraw !== undefined && !dealerns.has(round.holeDraw)) dealerns.set(round.holeDraw, BAKSIDAN);
  for (const h of events) if ((h.type === 'deal' && h.to === 'dealer') || h.type === 'reveal') dealerns.set(h.shoeDraw, text(h.card));
  const korten = [
    ...round.hands.flatMap(({ box, handNr, cards }) => cards.map((kort, i) => [`P${7 - box}H${handNr}C${i + 1}`, text(kort), kort.shoeDraw!] as const)),
    ...[...dealerns].sort(([a], [b]) => a - b).map(([nr, syns], i) => [`DC${i + 1}`, syns, nr] as const),
  ];
  return { bord: new Map(korten.map(([plats, syns]) => [plats, syns])), drag: new Map(korten.map(([plats, , nr]) => [plats, nr])) };
}

/** När varje kort i planen räknas med på skärmen, i ms från planens början. Ett kort som vänds följer kortet före. */
function synsVid({ startAt, endAt, events }: Svar['presentation']): ReadonlyMap<number, number> {
  const { leadMs, cardMs } = RORELSETIDER;
  const hela = leadMs + cardMs * events.filter(({ type }) => type === 'deal').length;
  let givna = 0;
  return new Map(events.flatMap((h) => {
    if (h.type !== 'deal' && h.type !== 'reveal') return [];
    if (h.type === 'deal') givna += 1;
    return [[h.shoeDraw, Math.ceil(((leadMs + cardMs * givna) * (endAt - startAt)) / hela)] as const];
  }));
}

/** När ledet är klart, i ms från planens början. Ett led väntar på det före och på sin egen tid. */
function klara(steg: readonly Steg<Schemarad>[]): number[] {
  let nu = 0;
  return steg.map(({ klipp, kast, tidigast, fart }) => (nu = Math.max(nu, tidigast) + (klipp ? (klipp.rutor * 1000) / 30 / fart : kast ? 600 : 0)));
}

/** Bordet när leden som är klara vid `tid` har tagit och lagt sina kort. */
function bordetVid({ bord, steg }: Val, tid = Infinity): Bord {
  const ut = new Map(bord.kort.map(({ id, motiv }) => [id as string, text(motiv)]));
  const slut = klara(steg);
  for (const [i, { tar, lagger }] of steg.entries()) {
    if (slut[i]! > tid) break;
    for (const id of tar) assert.ok(ut.delete(id), `${id} togs men låg inte där`);
    if (!lagger) continue;
    assert.ok(!ut.has(lagger.id), `${lagger.id} las två gånger`);
    ut.set(lagger.id, text(lagger.motiv));
  }
  return ut;
}

/** Hela handen, där varje plan tar över korten från den förra. */
function spela(id: string, rader: readonly Schemarad[], mer: Mer = {}): { namn: string; svar: Svar; val: Val; fore: Bord; efter: Bord }[] {
  let ligger: Rorelseval<Schemarad>['ligger'] = [];
  let fore: Bord = new Map();
  return stegen(id).map((svar, i) => {
    const val = valjRorelser({ ...svar, rader, ligger, ...mer });
    const kort = new Map([...val.bord.kort, ...val.steg.flatMap(({ lagger }) => lagger ?? [])].map((ett) => [ett.id as string, ett]));
    const ut = { namn: `${id}, steg ${i + 1}`, svar, val, fore, efter: bordetVid(val) };
    fore = ut.efter;
    ligger = [...fore].map(([plats, syns]) => ({ ...kort.get(plats)!, motiv: syns === BAKSIDAN ? null : kort.get(plats)!.motiv }));
    return ut;
  });
}

for (const [schema, rader] of Object.entries(SCHEMAN)) {
  test(`${schema}: i alla tolv händer möts leden, farten är högst 1,5 och varje kort läggs en gång, på sin plats och i tid`, () => {
    for (const { namn, svar, val, fore, efter } of IDN.flatMap((id) => spela(id, rader))) {
      const { startAt, endAt } = svar.presentation;
      const { bord, drag } = facit(svar, fore);
      assert.deepEqual(sorterat(bordetVid({ ...val, steg: [] })), sorterat(fore), `${namn}: planen börjar inte där den förra slutade`);
      assert.deepEqual(sorterat(efter), sorterat(bord), namn);
      assert.deepEqual(val.steg.flatMap(({ moment }) => moment.map(({ nr }) => nr)), val.steg.flatMap(({ moment }) => moment).map((_, nr) => nr), namn);

      const syns = synsVid(svar.presentation);
      const slut = klara(val.steg);
      for (const [i, { klipp, lagger, fart }] of val.steg.entries()) {
        const nasta = val.steg[i + 1]?.klipp;
        if (klipp && nasta) assert.deepEqual(nasta.fran, klipp.till, `${namn}, led ${i}: leden möts inte`);
        assert.ok(fart >= 1 && fart <= 1.5, `${namn}, led ${i}: farten är ${fart}`);
        const senast = lagger && syns.get(drag.get(lagger.id)!);
        if (senast) assert.ok(slut[i]! <= senast + AVRUNDNING, `${namn}: ${lagger.id} ligger ${slut[i]! - senast} ms för sent`);
      }
      if (endAt > startAt) assert.ok((slut.at(-1) ?? 0) <= endAt - startAt + AVRUNDNING, `${namn}: rörelserna är längre än planen`);
    }
  });
}

test('den vanliga handen är film från första kortet till insamlingen, och varianterna kommer med när de finns', () => {
  const satten = (id: string, rader: readonly Schemarad[]) => new Set(spela(id, rader).flatMap(({ val }) => val.steg.map(({ satt }) => satt)));
  assert.deepEqual([...satten('vinst', STANDARD_1)], ['klipp']);
  assert.ok(satten('fullt-bord', VARIANTER).has('variant'));
});

/** Bilden vid varje tid då något på skärmen kan ändras, och strax före. */
function genomTiden(underlag: Underlag): [number, Bordsbild][] {
  const ut: [number, Bordsbild][] = [];
  for (let nu: number | null = underlag.lage.serverNow; nu !== null && ut.length < 200; nu = nastaAndring(underlag, nu)) {
    for (const tid of nu > underlag.lage.serverNow ? [nu - 1, nu] : [nu]) ut.push([tid, bordsvy(underlag, tid, { ruta: null })]);
  }
  return ut;
}
/** Korten som bordets siffror räknar med. */
const raknade = ({ rutor, dealer }: Bordsbild): [string, string][] => [
  ...rutor.flatMap(({ ruta, hander }) => hander.flatMap(({ handNr, kort }) => kort.map((ett, i) => [`P${7 - ruta}H${handNr}C${i + 1}`, text(ett.kort)] as [string, string]))),
  ...dealer.kort.map((ett, i) => [`DC${i + 1}`, text(ett.kort)] as [string, string]),
];

test('utan ett enda klipp, och med ett val som kastar, är bordet, siffrorna och knapparnas tider desamma', () => {
  const slut = (): never => assert.fail('ingen slump');
  // Raden går inte att läsa. Då kastar valet innan något kort har fått ett led.
  const trasig = Object.defineProperty({ ...STANDARD_1[0]! }, 'val', { get: () => { throw new Error('trasig rad'); } });
  let oppnade = 0;
  for (const id of IDN) {
    const med = spela(id, STANDARD_1);
    const utan = spela(id, []);
    const onskat = spela(id, VARIANTER, { onskan: { stamning: 'glad' } });
    assert.ok(utan.every(({ val }) => val.steg.every(({ klipp }) => klipp === null)), id);
    let orort: Underlag | null = null;
    let provat: Underlag | null = null;
    for (const [i, { namn, svar, val, efter }] of med.entries()) {
      assert.deepEqual(sorterat(utan[i]!.efter), sorterat(efter), `${namn}: ett annat bord utan klipp`);
      assert.deepEqual(sorterat(onskat[i]!.efter), sorterat(efter), `${namn}: ett annat bord med en önskan`);

      const ram = ({ lage, presentation }: Svar) => ({ lage, presentation, ny: true, forsta: false, mottaget: lage.serverNow });
      orort = taEmot(orort, ram(stegen(id)[i]!));
      const bilder = genomTiden(orort);
      if (val.steg.length > 0) {
        assert.throws(() => valjRorelser({ ...svar, rader: [trasig] }), /trasig rad/, namn);
        if (val.steg.some(({ klipp }) => klipp)) assert.throws(() => valjRorelser({ ...svar, rader: STANDARD_1, ligger: val.bord.kort, slump: slut }), /ingen slump/, namn);
      }
      provat = taEmot(provat, ram(svar));
      assert.deepEqual(genomTiden(provat), bilder, `${namn}: valet ändrade det som bordet visar`);

      // Ett kort som räknas i en summa ligger redan på bordet, med och utan klipp. Det delade kortet får ligga kvar tills det flyttas.
      const delning = svar.presentation.events.find((h) => h.type === 'split');
      const delat = delning && [`P${7 - delning.box}H${delning.nyttHandNr}C1`, `P${7 - delning.box}H${delning.handNr}C2`];
      for (const [nu, bild] of bilder) {
        for (const plan of [val, utan[i]!.val]) {
          const ligger = bordetVid(plan, nu - svar.presentation.startAt + AVRUNDNING);
          for (const [plats, syns] of raknade(bild)) {
            const pa = ligger.get(plats) ?? (plats === delat?.[0] ? ligger.get(delat[1]!) : undefined);
            assert.ok(pa === syns || (pa && syns === BAKSIDAN), `${namn}: ${plats} saknas ${nu - svar.presentation.startAt} ms in i planen`);
          }
        }
      }
      const { plan, round } = svar.lage;
      if (round?.phase !== 'decisions' && round?.phase !== 'insurance') continue;
      const oppen = (nu: number): boolean => {
        const { drag, forsakraJa } = bordsvy(provat!, nu, { ruta: null }).knappar;
        return drag.length > 0 || forsakraJa;
      };
      assert.deepEqual([oppen(plan!.turnAt - 1), oppen(plan!.turnAt)], [false, true], `${namn}: knapparna öppnar inte i tid`);
      oppnade += 1;
    }
  }
  assert.ok(oppnade > 30, `bara ${oppnade} steg har öppna knappar`);
});

test('två händer som bara skiljer på det dolda kortet får samma klipp i samma tid, tills kortet vänds', () => {
  for (const rader of Object.values(SCHEMAN)) {
    const [ett, annat] = [spela('vinst', rader), spela('annat-dolt-kort', rader)];
    const vands = ett.findIndex(({ svar }) => svar.presentation.events.some(({ type }) => type === 'reveal'));
    assert.ok(vands >= 2);
    for (let i = 0; i < vands; i++) assert.deepEqual(annat[i]!.val, ett[i]!.val, ett[i]!.namn);
    // Också rörelsen som vänder kortet är densamma. Den får inte skvallra om vad som kommer.
    const vander = (hand: typeof ett) => hand[vands]!.val.steg.find(({ moment }) => moment.some(({ handling }) => handling === 'vand-kort'))!.klipp;
    assert.ok(vander(ett));
    assert.equal(vander(annat), vander(ett));
  }
});

test('två grannar delar till fyra händer var, och inget annat kort flyttas', () => {
  assert.ok(LAST_SCHEMA.length < STANDARD_1.length);
  for (const rader of [...Object.values(SCHEMAN), LAST_SCHEMA, []]) {
    const hela = spela('grannar', rader);
    let delningar = 0;
    let urEnAnnan = 0;
    for (const { namn, svar, val, fore, efter } of hela.slice(0, -1)) {
      const delning = svar.presentation.events.find((h) => h.type === 'split');
      const nya = new Set(svar.presentation.events.flatMap((h) => (h.type === 'deal' ? h.shoeDraw : [])));
      const { drag } = facit(svar, fore);
      const flyttade = [...fore].filter(([plats, syns]) => efter.get(plats) !== syns && syns !== BAKSIDAN).map(([plats]) => plats);
      if (!delning) {
        assert.deepEqual(flyttade, [], namn);
        continue;
      }
      delningar += 1;
      const hand = (nr: number): string => `P${7 - delning.box}H${nr}`;
      const gamla = `${hand(delning.handNr)}C2`;
      assert.equal(efter.get(`${hand(delning.nyttHandNr)}C1`), fore.get(gamla), namn);
      assert.deepEqual(flyttade.filter((plats) => plats !== gamla), [], namn);
      // Allt nytt på bordet är given eller det delade kortet.
      const tillkomna = [...efter.keys()].filter((plats) => !fore.has(plats) && !nya.has(drag.get(plats)!));
      assert.deepEqual(tillkomna, [`${hand(delning.nyttHandNr)}C1`], namn);
      // Dealern tar kortet ur handen som spelaren delade, och klippet är gjort för just den. Har schemat inget sådant flyttar
      // reserven kortet på samma tid, utan klipp: en delning från en annan hand spelas aldrig i stället.
      const led = val.steg.find(({ lagger }) => lagger?.id === `${hand(delning.nyttHandNr)}C1`)!;
      const narmast = delning.handNr === delning.nyttHandNr - 1;
      const { klipp } = led;
      const ur = klipp && (klipp.mal.franHand ?? klipp.mal.hand! - 1);
      const harDelningar = rader !== FORSTA_RADERNA && rader.length > 0;
      assert.deepEqual([led.tar, ur], [[gamla], harDelningar && (narmast || rader !== LAST_SCHEMA) ? delning.handNr : null], namn);
      if (klipp) assert.deepEqual([klipp.handling, klipp.mal.plats, klipp.mal.hand], ['dela', 7 - delning.box, delning.nyttHandNr], namn);
      if (!narmast) urEnAnnan += 1;
    }
    assert.deepEqual([delningar, urEnAnnan], [6, 2]);
    const hander = new Set([...hela.at(-2)!.efter.keys()].filter((plats) => plats.startsWith('P')).map((plats) => plats.slice(0, 4)));
    assert.deepEqual([...hander].sort(), [3, 4].flatMap((plats) => [1, 2, 3, 4].map((nr) => `P${plats}H${nr}`)));
  }
});

test('den som kommer sent får samma klipp i samma tid som den som har suttit med', () => {
  for (const id of IDN) {
    const suttit = spela(id, VARIANTER);
    // Bakifrån och utan minne av stegen före: ett val får inte bero på något som bara den ena har sett.
    for (const { namn, svar, val } of suttit.slice(0, -1).toReversed()) {
      const { lage, presentation } = structuredClone(svar);
      const sen = { ...lage, serverNow: lage.serverNow + 1500, me: { ...lage.me, id: 'den-som-kom-sent', seats: [], lastSettlement: null } };
      const nytt = valjRorelser({ lage: sen, presentation, rader: VARIANTER });
      assert.deepEqual(nytt.steg, val.steg, namn);
      if (lage.round) assert.deepEqual(nytt.bord, val.bord, namn);
    }
    // Den som aldrig såg korten har inga att samla in.
    assert.deepEqual(valjRorelser({ ...suttit.at(-1)!.svar, rader: VARIANTER }), { bord: { kort: [] }, steg: [] }, id);
  }
});

test('korten samlas in från plats 7 till plats 1 och sist dealerns, med och utan klipp', () => {
  for (const rader of [STANDARD_1, []]) {
    const { val, efter, fore } = spela('fullt-bord', rader).at(-1)!;
    const tagna = val.steg.flatMap(({ tar }) => (tar.length > 0 ? [[...new Set(tar.map((id) => id.slice(0, id.startsWith('D') ? 1 : 2)))].join()] : []));
    assert.deepEqual(tagna, ['P7', 'P6', 'P5', 'P4', 'P3', 'P2', 'P1', 'D']);
    assert.ok(fore.size >= 16);
    assert.equal(efter.size, 0);
  }
});
