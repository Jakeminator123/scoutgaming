// Dealerns sparade val i steg 4: ledets klipp i Rundan, och vad handen går utan. Raderna är listans egna, och inget prov nämner ett
// antal eller en film ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import { provhand } from '@scout/spel-blackjack/spelbord/provhand';
import type { Dealerkarta, Klipprad } from '../../../../klippvalsrutter.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { handrader } from '../handrader.ts';
import { bortvalda, dealernsKarta, ledkorten, spelarListans } from '../ledklipp.ts';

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

/** Klippens filer i given av handen på plats 2, när handen går utan det bortvalda, och korten som servern gav. */
function given(rader: readonly Klipprad[]) {
  const bort = bortvalda(rader, HANDENS);
  const { bord, steg } = valjRorelser({ ...provhand({ id: 'dealerns-blackjack', steg: 1, startAt: 1_000_000 }), rader: HANDENS.filter(({ fil }) => !bort.has(fil)), ligger: [] });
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
