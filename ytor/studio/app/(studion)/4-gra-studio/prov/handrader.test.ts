// Raderna som skickas till sidan mot hela standard-1: samma val i varje steg av varje provhand, och inget ur listan som inte behövs.
// Inget prov nämner ett antal eller en film ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { valjRorelser } from '@scout/spel-blackjack-klient/valj-rorelse';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Bordskort, Klipprad } from '@scout/visning-klippvaljare';
import type { Klipprad as Dealerklipp } from '../../../../klippvalsrutter.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { dealernsHandrader, handrader } from '../handrader.ts';

const RADER = handrader(kartunderlag().rutor);
const FORVALEN = STANDARD_1.filter(({ val }) => val === 'forval');

/** Filens namn, skrivet här för sig ur listans rad. */
const filen = ({ handling, mal: { plats, hand, kort, riktning, franHand }, fran, till }: Schemarad): string =>
  `${[handling, plats && `p${plats}`, hand && `h${hand}`, kort && `k${kort}`, riktning, franHand && `f${franHand}`].filter(Boolean).join('.')}.${fran.namn}-${till.namn}`;

/** Alla steg i handen, där varje steg tar över korten från det förra. Klippet står som filens namn och längd. */
function spela<R extends Klipprad>(id: string, rader: readonly R[], namnet: (rad: R) => string): unknown[] {
  const ligger = new Map<string, Bordskort>();
  return Array.from({ length: PROVHANDER.find((hand) => hand.id === id)!.antalSteg }, (_, i) => {
    const { bord, steg } = valjRorelser({ ...provhand({ id, steg: i + 1, startAt: 1_000_000 }), rader, ligger: [...ligger.values()] });
    for (const { tar, lagger } of steg) {
      for (const kort of tar) ligger.delete(kort);
      if (lagger) ligger.set(lagger.id, lagger);
    }
    return { bord, steg: steg.map(({ klipp, ...led }) => ({ ...led, klipp: klipp && [namnet(klipp), klipp.rutor] })) };
  });
}

test('raderna ger samma rörelser, samma tider och samma fart som hela listan, i alla steg av alla tolv händer', () => {
  let klipp = 0;
  for (const { id } of PROVHANDER) {
    const [med, hela] = [spela(id, RADER, ({ fil }) => fil), spela(id, STANDARD_1, filen)];
    for (const [i, steget] of hela.entries()) assert.deepEqual(med[i], steget, `${id}, steg ${i + 1}`);
    klipp += JSON.stringify(med).split('"satt":"klipp"').length - 1;
  }
  assert.ok(klipp > 100, 'provet har nästan inga rörelser att jämföra');
});

test('två rörelser möts precis där de möts i listan: vid samma kort, och aldrig vid ett annat', () => {
  const egna = new Map(RADER.map((rad) => [rad.fil, rad]));
  const moten = FORVALEN.flatMap((rad) => (['fran', 'till'] as const).map((sida) => {
    const [lista, egen] = [rad[sida], egna.get(filen(rad))![sida]];
    assert.equal(egen.namn, lista.namn);
    return { lista: `${lista.namn} ${lista.version}`, egen: `${egen.namn} ${egen.version}` };
  }));
  const olika = (nycklar: readonly string[]): number => new Set(nycklar).size;
  const par = olika(moten.map(({ lista, egen }) => `${lista} ${egen}`));
  assert.deepEqual([olika(moten.map(({ lista }) => lista)) === par, olika(moten.map(({ egen }) => egen)) === par], [true, true]);
});

test('varje förval är en rad med listans krav och längd, och inget avtryck eller listversion följer med', () => {
  const utanAnkare = ({ handling, mal, kravs, rutor, val, hurOfta, slutord, stamning, styrs }: Klipprad, fil: string) =>
    ({ fil, handling, mal, kravs, rutor, val, hurOfta, slutord, stamning, styrs });
  const sorterat = (rader: readonly ReturnType<typeof utanAnkare>[]) => rader.toSorted((a, b) => (a.fil < b.fil ? -1 : 1));
  assert.deepEqual(sorterat(RADER.map((rad) => utanAnkare(rad, rad.fil))), sorterat(FORVALEN.map((rad) => utanAnkare(rad, filen(rad)))));
  assert.equal(new Set(RADER.map(({ fil }) => fil)).size, RADER.length);
  assert.deepEqual([...new Set(RADER.flatMap(Object.keys))].sort(), ['fil', 'fran', 'handling', 'hurOfta', 'kravs', 'mal', 'rutor', 'slutord', 'stamning', 'styrs', 'till', 'val']);

  const skickat = JSON.stringify(RADER);
  const versioner = [...new Set(FORVALEN.flatMap(({ fran, till }) => [fran.version, till.version]))];
  assert.ok(versioner.length > 0);
  // Felet säger bara hur många, aldrig vad.
  assert.equal(versioner.filter((version) => skickat.includes(`"version":"${version}"`)).length, 0);
  assert.equal(LISTA.rader.filter(({ avtryck }) => skickat.includes(avtryck)).length, 0);
  assert.doesNotMatch(skickat, /[0-9a-f]{12}/);
});

// Dealerns klipp på korten de ligger på nu ------------------------------------------------------------------------------

let nr = 0;
/** Listans rad som den är inlagd hos dealern, innan någon har valt något. */
const inlagd = ({ handling, mal, fran, till, fil }: (typeof RADER)[number], falt: Partial<Dealerklipp> = {}): Dealerklipp => ({
  klipp: { slag: 'rorelse', id: `klipp-${++nr}`, version: 1 }, kort: { handling, mal, fran: fran.namn, till: till.namn }, namn: 'Klipp 1', granskning: 'godkand',
  val: 'forval', listans: 'forval', valt: true, revision: null, fil, ...falt,
});
const INLAGDA = RADER.map((rad) => inlagd(rad));

test('har inget klipp bytt kort är dealerns rader listans egna, samma objekt, vilka val som än är gjorda', () => {
  assert.equal(dealernsHandrader(RADER, []), RADER);
  assert.equal(dealernsHandrader(RADER, INLAGDA), RADER);
  assert.equal(dealernsHandrader(RADER, INLAGDA.map((rad, i) => ({ ...rad, val: (['forval', 'variant', 'bortvald'] as const)[i % 3]! }))), RADER);
  // Ett eget klipp utan fil har ingen rad att flytta, och ett på en handling som spelet inte har står inte på kartan.
  const given = INLAGDA.find(({ kort }) => kort.handling === 'ge-kort' && kort.mal.plats === 2 && kort.mal.kort === 1)!;
  assert.equal(dealernsHandrader(RADER, [...INLAGDA, { ...given, fil: null, listans: null, kort: { ...given.kort, handling: 'hand-hem' } }]), RADER);
  assert.equal(dealernsHandrader(RADER, INLAGDA.map((rad) => (rad === given ? { ...rad, kort: { ...rad.kort, handling: 'toString' } } : rad))), RADER);
});

test('ett flyttat klipp spelar sin egen fil på kortet det ligger på nu, och bara den raden ändras', () => {
  const given = INLAGDA.find(({ kort }) => kort.handling === 'ge-kort' && kort.mal.plats === 2 && kort.mal.kort === 1)!;
  const hemma = { ...given.kort, handling: 'hand-hem' };
  const flyttat = INLAGDA.map((rad) => (rad === given ? { ...rad, kort: hemma } : rad));
  const nu = dealernsHandrader(RADER, flyttat);
  const [listans, flyttad] = [RADER.find(({ fil }) => fil === given.fil)!, nu.find(({ fil }) => fil === given.fil)!];
  // Kortets handling och mål, klippets egna ankare, och allt annat som i listan.
  assert.deepEqual(flyttad, { ...listans, handling: 'hand-hem', kravs: HANDLINGAR['hand-hem'].kravs });
  assert.deepEqual([flyttad.fran.namn, flyttad.till.namn, flyttad.mal], [given.kort.fran, given.kort.till, given.kort.mal]);
  assert.deepEqual(nu.map((rad, i) => rad === RADER[i]), RADER.map((rad) => rad !== listans));
  assert.deepEqual(Object.keys(flyttad).sort(), Object.keys(listans).sort());

  // Samma svar igen är samma objekt: en ny lista för varje omläsning hade varit en ny hand. Ett nytt kort är en ny lista.
  assert.equal(dealernsHandrader(RADER, flyttat.map((rad) => ({ ...rad })), nu), nu);
  const annat = dealernsHandrader(RADER, flyttat.map((rad) => (rad.fil === given.fil ? { ...rad, kort: { ...hemma, handling: 'ratta-kort' } } : rad)), nu);
  assert.ok(annat !== nu && annat.find(({ fil }) => fil === given.fil)!.handling === 'ratta-kort');
  // Tillbaka på sitt eget kort är raderna listans igen.
  assert.equal(dealernsHandrader(RADER, INLAGDA, nu), RADER);
});
