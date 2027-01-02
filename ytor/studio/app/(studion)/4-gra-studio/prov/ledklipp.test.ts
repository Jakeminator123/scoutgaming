// Dealerns sparade val i steg 4: ledets klipp i Rundan, och vad handen går utan. Raderna är listans egna, och inget prov nämner ett
// antal eller en film ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import { provhand } from '@scout/spel-blackjack/spelbord/provhand';
import type { Dealerkarta, Klipprad } from '../../../../klippvalsrutter.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { dealernsHandrader, handrader } from '../handrader.ts';
import { bortvalda, dealernsKarta, handensBort, ledkorten, spelarListans } from '../ledklipp.ts';

const HANDENS = handrader(kartunderlag().rutor);
let nr = 0;
const raden = (kort: Klipprad['kort'], falt: Partial<Klipprad> = {}): Klipprad => ({
  klipp: { slag: 'rorelse', id: `klipp-${++nr}`, version: 1 }, kort, namn: 'Klipp 1', granskning: 'godkand', val: 'forval', listans: 'forval', valt: true,
  revision: null, fil: null, ...falt,
});
/** Det som servern läser när hela listan är inlagd och ingen har valt något. */
const LISTANS = HANDENS.map(({ handling, mal, fran, till, fil }) => raden({ handling, mal, fran: fran.namn, till: till.namn }, { fil }));
/** Kort 2 till plats 2, som en hel giv. Det är en rörelse som handen nedan spelar. */
const GIVEN = LISTANS.find(({ kort: { handling, mal, fran, till } }) =>
  handling === 'ge-kort' && mal.plats === 2 && mal.hand === 1 && mal.kort === 2 && fran === SKON && till === SKON)!;
const EGET = raden(GIVEN.kort, { namn: 'Klipp 2', listans: null });

test('ledets klipp är kortets: samma handling och mål, det som spelades först, och ett flyttat klipp där det ligger nu', () => {
  const grannen = LISTANS.find(({ kort: { handling, mal } }) => handling === 'ge-kort' && mal.plats === 3 && mal.kort === 2)!;
  const flyttat = { ...grannen, kort: GIVEN.kort, namn: 'Klipp 3' };
  const rader = [...LISTANS.filter((rad) => rad !== grannen), EGET, flyttat];
  const korten = ledkorten(GIVEN.kort, undefined, rader);
  const hel = korten.find(({ fran, till }) => fran === GIVEN.kort.fran && till === GIVEN.kort.till)!;
  assert.deepEqual(hel.rader, [GIVEN, EGET, flyttat]);
  assert.equal(new Set(korten.map(({ fran, till }) => `${fran} ${till}`)).size, korten.length);
  const alla = korten.flatMap((kort) => kort.rader);
  assert.deepEqual(alla.toSorted((a, b) => rader.indexOf(a) - rader.indexOf(b)), rader.filter(({ kort: { handling, mal } }) =>
    handling === 'ge-kort' && mal.plats === 2 && mal.hand === 1 && mal.kort === 2));
  // Dealerns eget kort 2 har ingen plats, och ett mål utan plats är inte plats 2.
  const dealerns = ledkorten({ handling: 'ge-kort', mal: { kort: 2 } }, undefined, rader).flatMap((kort) => kort.rader);
  assert.ok(dealerns.length > 0 && dealerns.every(({ kort: { mal } }) => mal.plats === undefined));
  // Det som spelades står överst, också när det inte är inlagt. Då finns inget att välja på det.
  const spelat = { fran: { namn: 'A2M', version: '1' }, till: { namn: 'A2M', version: '1' } };
  const helt = { fran: SKON, till: SKON, rader: [EGET] };
  assert.deepEqual(ledkorten(GIVEN.kort, spelat, [EGET]), [{ fran: 'A2M', till: 'A2M', rader: [] }, helt]);
  assert.deepEqual(ledkorten(GIVEN.kort, { fran: { namn: SKON, version: '1' }, till: { namn: SKON, version: '1' } }, [EGET]), [helt]);

  // Dockan väljs som ett slag, och en filmdealer med sitt id. Utan en inlagd docka finns inget att spara på.
  const karta = (id: string, slag: 'docka' | 'film'): Dealerkarta => ({ dealer: { id, namn: id, slag }, rader: [] });
  const [docka, film] = [karta('dockans-id', 'docka'), karta('filmens-id', 'film')];
  assert.deepEqual(['docka', 'film', 'filmens-id', 'dockans-id'].map((vald) => dealernsKarta([docka, film], vald)), [docka, null, film, null]);
  assert.equal(dealernsKarta([film], 'docka'), null);
});

test('två delningar till samma hand är två kort: ett val på den ena rör aldrig den andra', () => {
  const till = (franHand?: number) => LISTANS.find(({ kort: { handling, mal } }) => handling === 'dela' && mal.plats === 3 && mal.hand === 3 && mal.franHand === franHand)!;
  const [narmast, ettan] = [till(), till(1)];
  assert.ok(narmast.fil !== ettan.fil);
  const paLedet = (mal: Klipprad['kort']['mal']) => ledkorten({ handling: 'dela', mal }, undefined, LISTANS).flatMap(({ rader }) => rader.map(({ fil }) => fil));
  assert.deepEqual([paLedet({ plats: 3, hand: 3 }), paLedet({ plats: 3, hand: 3, franHand: 1 })], [[narmast.fil], [ettan.fil]]);
  for (const bort of [narmast, ettan]) {
    assert.deepEqual([...bortvalda(LISTANS.map((rad) => (rad === bort ? { ...rad, val: 'bortvald' as const } : rad)), HANDENS)], [bort.fil]);
  }
  // Ett klipp som flyttas mellan dem spelas på kortet där det ligger nu.
  const flyttad = dealernsHandrader(HANDENS, LISTANS.map((rad) => (rad === narmast ? { ...rad, kort: ettan.kort } : rad))).find(({ fil }) => fil === narmast.fil);
  assert.deepEqual(flyttad?.mal, ettan.kort.mal);
});

/** Klippens filer i given av handen på plats 2, när handen går utan det bortvalda, och korten som servern gav. */
function given(rader: readonly Klipprad[], handens = HANDENS) {
  const bort = bortvalda(rader, handens);
  const { bord, steg } = valjRorelser({ ...provhand({ id: 'dealerns-blackjack', steg: 1, startAt: 1_000_000 }), rader: handens.filter(({ fil }) => !bort.has(fil)), ligger: [] });
  return { filer: steg.flatMap(({ klipp }) => klipp?.fil ?? []), korten: [bord, steg.flatMap(({ lagger, tar }) => (lagger || tar.length > 0 ? [{ lagger, tar }] : []))] };
}

test('ett val byter inte handens underlag: ett eget klipp utan fil ersätter inte listans rörelse, vilket val det än får', () => {
  const fore = given(LISTANS);
  assert.ok(fore.filer.includes(GIVEN.fil!));
  const med = (listans: Klipprad['val'], eget: Klipprad['val']) => [...LISTANS.filter((rad) => rad !== GIVEN), { ...GIVEN, val: listans }, { ...EGET, val: eget }];
  for (const [listans, eget] of [['variant', 'forval'], ['forval', 'variant'], ['forval', 'bortvald']] as const) {
    assert.deepEqual(given(med(listans, eget)), fore, `${listans} och ${eget}`);
  }
  // Sidan säger det bara när det som spelas är något annat än förvalet.
  const sagt = ([listans, eget]: readonly [Klipprad['val'], Klipprad['val']]) => spelarListans([{ ...GIVEN, val: listans }, { ...EGET, val: eget }]);
  assert.deepEqual([['variant', 'forval'], ['forval', 'variant'], ['bortvald', 'forval']].map((par) => sagt(par as [Klipprad['val'], Klipprad['val']])), [true, false, false]);
});

test('det bortvalda följer det sparade: bara den rörelsen uteblir, korten är desamma, och ett nytt val tar tillbaka den', () => {
  const bortvald = LISTANS.map((rad) => (rad === GIVEN ? { ...rad, val: 'bortvald' as const } : rad));
  assert.deepEqual([...bortvalda(bortvald, HANDENS)], [GIVEN.fil]);
  assert.deepEqual([...bortvalda(LISTANS, HANDENS)], []);
  const [fore, utan] = [given(LISTANS), given(bortvald)];
  assert.ok(!utan.filer.includes(GIVEN.fil!));
  assert.deepEqual(utan.korten, fore.korten);
});

test('har dealern bara den hela given till ett kort och väljer bort den, tar handen ingen av listans andra vägar dit', () => {
  const inlagda = LISTANS.filter(({ kort: { handling, fran, till } }) => handling !== 'ge-kort' || (fran === SKON && till === SKON));
  const med = (val: Klipprad['val'], ...egna: readonly Klipprad[]) => given([...inlagda.map((rad) => (rad === GIVEN ? { ...rad, val } : rad)), ...egna]);
  const tillKortet = ({ filer }: ReturnType<typeof given>) => filer.filter((fil) => fil.startsWith('ge-kort.p2.h1.k2.'));
  const fore = med('forval');
  assert.deepEqual(tillKortet(fore), [GIVEN.fil]);
  for (const utan of [med('bortvald'), med('bortvald', EGET)]) {
    assert.deepEqual(tillKortet(utan), []);
    assert.deepEqual(utan.korten, fore.korten);
  }
  assert.deepEqual(med('variant'), fore);
});

// Ett klipp som ligger på ett annat kort än listans -----------------------------------------------------------------------

/** Given som ligger på vägen hem för samma kort, där regeln tar emot den. */
const HEMMA = { ...GIVEN.kort, handling: 'hand-hem' };

test('ett bortvalt flyttat klipp lämnar kortet det kom ifrån i fred: bara dess egen rörelse uteblir, och listans andra vägar dit spelas', () => {
  // Dealern har bara den hela given till kortet. Väljs den bort där går handen utan listans andra vägar dit.
  const inlagda = LISTANS.filter(({ kort: { handling, fran, till } }) => handling !== 'ge-kort' || (fran === SKON && till === SKON));
  const med = (falt: Partial<Klipprad>) => inlagda.map((rad) => (rad === GIVEN ? { ...rad, ...falt } : rad));
  const tillKortet = ({ filer }: ReturnType<typeof given>) => filer.filter((fil) => fil.startsWith('ge-kort.p2.h1.k2.'));
  const fore = given(med({}));
  assert.deepEqual(tillKortet(given(med({ val: 'bortvald' }))), []);

  // Flyttad och bortvald på sitt nya kort: raden följer med dit, och kortet som den kom ifrån har kvar listans vägar.
  const flyttat = med({ kort: HEMMA, val: 'bortvald' });
  const handens = dealernsHandrader(HANDENS, flyttat);
  assert.deepEqual([...bortvalda(flyttat, handens)], [GIVEN.fil]);
  const efter = given(flyttat, handens);
  assert.ok(tillKortet(efter).length > 0 && !efter.filer.includes(GIVEN.fil!), 'kortet som klippet kom ifrån blev utan rörelse');
  assert.deepEqual(efter.korten, fore.korten);

  // Har handen inte hunnit följa flytten ligger raden kvar på det gamla kortet. Klippet ligger inte där, så rörelsen spelas inte där.
  assert.deepEqual([...bortvalda(med({ kort: HEMMA, val: 'forval' }), HANDENS)], [GIVEN.fil]);
  assert.deepEqual(given(med({ kort: HEMMA, val: 'forval' })).korten, fore.korten);
});

test('det räknas per kort och fil: på varje kort spelas förvalet, och utan ett förval med fil den första som inte är bortvald', () => {
  const grannen = LISTANS.find(({ kort: { handling, mal } }) => handling === 'ge-kort' && mal.plats === 3 && mal.kort === 2)!;
  // Två av listans klipp på samma kort, som efter en flytt. Raderna följer med.
  const pa = (givens: Klipprad['val'], flyttats: Klipprad['val']) => {
    const rader = LISTANS.map((rad) => (rad === GIVEN ? { ...rad, val: givens } : rad === grannen ? { ...rad, kort: GIVEN.kort, val: flyttats } : rad));
    return [...bortvalda(rader, dealernsHandrader(HANDENS, rader))].sort();
  };
  const [givens, flyttats] = [GIVEN.fil!, grannen.fil!];
  assert.deepEqual(pa('forval', 'variant'), [flyttats]);
  assert.deepEqual(pa('variant', 'forval'), [givens]);
  assert.deepEqual(pa('bortvald', 'variant'), [givens]);
  assert.deepEqual(pa('forval', 'bortvald'), [flyttats]);
  assert.deepEqual(pa('bortvald', 'bortvald'), [givens, flyttats].sort());
  // Utan förval spelas en enda, den första i dealerns ordning.
  assert.equal(pa('variant', 'variant').length, 1);
  // Inget annat kort berörs.
  for (const val of ['forval', 'variant', 'bortvald'] as const) assert.ok(pa('forval', val).every((fil) => fil === flyttats), val);
});

test('handens bortvalda följer dealern som är vald: en filmdealer och en dealer som inte är inlagd ändrar ingenting', () => {
  const rader = LISTANS.map((rad) => (rad === GIVEN ? { ...rad, val: 'bortvald' as const } : rad));
  const karta: Dealerkarta = { dealer: { id: 'dockans-id', namn: 'Docka', slag: 'docka' }, rader };
  assert.deepEqual([...handensBort({ karta, medFilm: false, rader: HANDENS })], [GIVEN.fil]);
  assert.deepEqual(handensBort({ karta, medFilm: false, rader: HANDENS }), bortvalda(rader, HANDENS));
  // Filmdealerns klipp ändras först när en ny version är låst, och utan inlagd dealer finns inget val.
  assert.deepEqual([handensBort({ karta, medFilm: true, rader: HANDENS }).size, handensBort({ karta: null, medFilm: false, rader: HANDENS }).size], [0, 0]);
  assert.equal(handensBort({ karta: { ...karta, rader: LISTANS }, medFilm: false, rader: HANDENS }).size, 0);
});
