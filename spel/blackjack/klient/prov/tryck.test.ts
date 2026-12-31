// Vad som går att trycka på i varje fas, och kommandot det blir.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Avsikt } from '../kommandon.ts';
import { avsiktFor, konsolen, type Tryck } from '../tryck.ts';
import { avgjortLage, nyHand, nyttLage, rundlage } from './lage.ts';

const NU = 6_000, INGET = { ruta: null };
const MARKER = [500, 1_000, 2_500, 5_000, 10_000, 50_000];
/** Varje tryck som någon knapp kan ge, och några som ingen knapp ger. */
const ALLA: readonly Tryck[] = [
  ...[-1, 0, 1, 2, 3, 4, 5, 6, 7].map((ruta) => ({ slag: 'ruta', ruta }) as const), ...[...MARKER, 0, 700].map((mark) => ({ slag: 'mark', mark }) as const),
  { slag: 'drag', drag: 'hit' }, { slag: 'drag', drag: 'stand' }, { slag: 'drag', drag: 'double' as 'hit' }, { slag: 'drag', drag: 'split' as 'hit' },
  ...(['angra', 'upprepa', 'redo', 'nasta', 'lamna'] as const).map((slag) => ({ slag })),
];
/** Alla kommandon som går att få fram i läget, i kort form. */
function kommandon(lage: Bordslage, nu = NU, val: { ruta: number | null } = INGET): string[] {
  return ALLA.flatMap((tryck) => {
    const a = avsiktFor(tryck, lage, nu, val);
    if (a === null) return [];
    return a.op === 'join' ? `join ${a.seats.join()}` : a.op === 'bet' ? `bet ${a.seat}:${a.chip}` : a.op === 'act' ? a.action : a.op;
  });
}
/** Det som syns i samma läge: rutorna för sig, och resten i samma ordning som kommandon. */
function syns(lage: Bordslage, nu = NU, val: { ruta: number | null } = INGET): { rutor: readonly number[]; ovrigt: string[] } {
  const { rutor, marker, drag, ...knappar } = konsolen(lage, nu, val);
  const namn = Object.entries(knappar).filter(([, oppen]) => oppen).map(([ett]) => ({ angra: 'undo', upprepa: 'repeat', redo: 'ready', nasta: 'next', lamna: 'leave' })[ett]!);
  return { rutor, ovrigt: [...marker.filter(({ valbar }) => valbar).map(({ mark }) => `bet ${mark}`), ...drag, ...namn] };
}

const fyra = (mina: readonly number[]) => ({ mina, andras: [6] });
const ALLA_DRAG = { legalActions: ['hit', 'stand', 'double', 'split'] as const };
const senast = { lastSettlement: { roundId: 'runda-0', insats: 500, ater: 0, hands: [nyHand(3, { result: 0 })] } };
const satsat = { insatser: { 3: { main: 500 } }, deadline: 21_000 };
const minaMarker = MARKER.map((mark) => `bet 3:${mark}`);
/** Läget, det enda som går att få fram, och rutorna som går att trycka på. */
const FALL: readonly [string, Bordslage, string[], number[], number?][] = [
  ['den som tittar', nyttLage({ andras: [6] }), [0, 1, 2, 3, 4, 5, 6].map((nr) => `join ${nr}`), [0, 1, 2, 3, 4, 5, 6]],
  ['den som tittar när en annan har satsat', nyttLage({ andras: [6], insatser: { 6: { main: 500 } } }), [0, 1, 2, 3, 4, 5].map((nr) => `join ${nr}`), [0, 1, 2, 3, 4, 5]],
  ['den som blev av med sin sista ruta väljer en ny innan något satsas', nyttLage({ andras: [0, 1, 2, 3, 4, 5], insatser: Object.fromEntries([0, 1, 2, 3, 4, 5].map((nr) => [nr, { main: 500 }])), me: { active: true, memberGen: 4 } }), ['join 6'], [6]],
  ['den som tittar mitt i en runda', rundlage([nyHand(6)], fyra([])), [0, 1, 2, 3, 4, 5].map((nr) => `join ${nr}`), [0, 1, 2, 3, 4, 5]],
  ['den som tittar och har paus', nyttLage({ me: { pausedUntil: 90_000 } }), [], []],
  ['insatsen, inget satsat', nyttLage(fyra([3])), [...minaMarker, 'leave'], [0, 1, 2, 3, 4, 5, 6]],
  ['insatsen, med en förra insats', nyttLage({ ...fyra([3]), me: senast }), [...minaMarker, 'repeat', 'leave'], [0, 1, 2, 3, 4, 5, 6]],
  ['satsat', nyttLage({ ...fyra([3]), ...satsat, me: senast }), [...minaMarker, 'undo', 'ready', 'leave'], [0, 1, 2, 3, 4, 5, 6]],
  ['satsat, efter tiden', nyttLage({ ...fyra([3]), ...satsat }), ['leave'], [], 21_000],
  ['redo', nyttLage({ ...fyra([3]), ...satsat, jag: { ready: true } }), ['leave'], []],
  ['pausad med en insats', nyttLage({ ...fyra([3]), ...satsat, me: { pausedUntil: 90_000 } }), ['leave'], []],
  ['korten delas ut', rundlage([nyHand(3)], { ...fyra([3]), runda: ALLA_DRAG as never }), [], [], 4_999],
  ['en annans kort delas ut', rundlage([nyHand(6), nyHand(3)], fyra([3])), ['leave'], [], 4_999],
  ['dealerns tur', rundlage([nyHand(3)], { ...fyra([3]), runda: { phase: 'dealer', legalActions: [] }, actionDeadline: null }), ['leave'], []],
  ['min tur', rundlage([nyHand(3), nyHand(6)], { ...fyra([3]), runda: ALLA_DRAG as never }), ['hit', 'stand'], []],
  ['min tur, efter tiden', rundlage([nyHand(3)], fyra([3])), [], [], 20_000],
  ['min tur med paus', rundlage([nyHand(3)], { ...fyra([3]), me: { pausedUntil: 90_000 } }), ['stand'], []],
  ['en annans tur', rundlage([nyHand(3), nyHand(6)], { ...fyra([3]), runda: { active: 1 } }), ['leave'], []],
  ['dealerns ess', rundlage([nyHand(3)], { ...fyra([3]), me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } }), ['leave'], []],
  ['den som lämnar, i sin egen tur', rundlage([nyHand(3)], { ...fyra([3]), jag: { leaving: true } }), [], []],
  ['avgjord, före utfallet', avgjortLage([nyHand(3)], fyra([3])), ['leave'], [], 4_999],
  ['avgjord', avgjortLage([nyHand(3)], fyra([3])), ['next', 'leave'], [], 5_000],
  ['avgjord, för den som tittar', avgjortLage([nyHand(6)], fyra([])), [0, 1, 2, 3, 4, 5].map((nr) => `join ${nr}`), [0, 1, 2, 3, 4, 5]],
];

test('i varje fas ger bara det som syns ett kommando. Dela, dubbla, försäkra, paus och påfyllning syns aldrig', () => {
  for (const [namn, lage, vantat, rutor, nu = NU] of FALL) {
    assert.deepEqual(kommandon(lage, nu), vantat, namn);
    const bild = syns(lage, nu);
    assert.deepEqual(bild.rutor, rutor, `${namn}: rutorna`);
    // Rutorna är join för den som saknar plats och annars bara ett val. Resten ska vara precis det som syns.
    assert.deepEqual(vantat.filter((ett) => !ett.startsWith('join')).map((ett) => ett.replace(/^bet \d:/, 'bet ')), bild.ovrigt, `${namn}: det som syns`);
    assert.deepEqual(vantat.filter((ett) => ett.startsWith('join')).length, lage.me.seats.length > 0 ? 0 : rutor.length, `${namn}: platsen`);
  }
});

test('en mark går att välja från bordets lägsta till dess högsta, och aldrig över saldot', () => {
  const valbara = (over: Parameters<typeof nyttLage>[0], ruta: number | null = null) =>
    konsolen(nyttLage({ mina: [2, 3], ...over }), NU, { ruta }).marker.filter(({ valbar }) => valbar).map(({ mark }) => mark);
  const limits = { min: 1_000, max: 6_000, sideMax: 0 };
  assert.deepEqual(valbara({ settings: { limits } }), [1_000, 2_500, 5_000], 'under lägsta och över högsta');
  assert.deepEqual(valbara({ settings: { limits }, insatser: { 2: { main: 1_000 } } }), [1_000, 2_500, 5_000], 'precis till högsta');
  assert.deepEqual(valbara({ settings: { limits }, insatser: { 2: { main: 3_500 } } }), [1_000, 2_500], 'rutans insats räknas med');
  assert.deepEqual(valbara({ settings: { limits }, insatser: { 2: { main: 6_000 } } }), []);
  assert.deepEqual(valbara({ settings: { limits }, insatser: { 2: { main: 6_000 } } }, 3), [1_000, 2_500, 5_000], 'den andra rutan är tom');
  assert.deepEqual([valbara({ me: { available: 2_500 } }), valbara({ me: { available: 2_499 } }), valbara({ me: { available: 0 } })], [[500, 1_000, 2_500], [500, 1_000], []]);
  assert.equal(konsolen(nyttLage({ mina: [3], me: { available: 0 } }), NU, INGET).marker.length, MARKER.length, 'markerna syns ändå');
  for (const mark of [500, 10_000]) assert.equal(avsiktFor({ slag: 'mark', mark }, nyttLage({ mina: [3], settings: { limits } }), NU, INGET), null, `${mark}`);
  assert.equal(avsiktFor({ slag: 'mark', mark: 5_000 }, nyttLage({ mina: [3], me: { available: 4_999 } }), NU, INGET), null);
});

test('marken hamnar på den valda rutan, annars på min första', () => {
  const lage = nyttLage({ mina: [2, 5], andras: [6, 1], insatser: { 6: { main: 500 } } });
  const ruta = (vald: number | null) => (avsiktFor({ slag: 'mark', mark: 500 }, lage, NU, { ruta: vald }) as { seat: number }).seat;
  assert.deepEqual([null, 5, 3, 1].map(ruta), [2, 5, 3, 1], 'också en ledig ruta, och en som en annan har valt utan att satsa');
  assert.equal(ruta(6), 2, 'aldrig en ruta med en annans insats');
});

test('varje kommando bär lägets nummer, och kontraktets tolk godtar det', () => {
  const gen = [10, 11, 12, 13, 14, 15, 16];
  const over = { seatGen: gen, windowId: 'fonster-9' };
  const fall: [Tryck, Bordslage, Avsikt][] = [
    [{ slag: 'ruta', ruta: 4 }, nyttLage({ ...over, me: { memberGen: 7 } }), { op: 'join', memberGen: 7, seats: [4], seatGens: { 4: 14 } }],
    [{ slag: 'mark', mark: 2_500 }, nyttLage({ ...over, mina: [3] }), { op: 'bet', windowId: 'fonster-9', seat: 3, field: 'main', chip: 2_500 }],
    [{ slag: 'angra' }, nyttLage({ ...over, mina: [3], ...satsat }), { op: 'undo', windowId: 'fonster-9' }],
    [{ slag: 'upprepa' }, nyttLage({ ...over, mina: [3], me: senast }), { op: 'repeat', windowId: 'fonster-9' }],
    [{ slag: 'redo' }, nyttLage({ ...over, mina: [3], ...satsat }), { op: 'ready', windowId: 'fonster-9' }],
    [{ slag: 'nasta' }, avgjortLage([nyHand(3)], { mina: [3], roundId: 'runda-9' }), { op: 'next', roundId: 'runda-9' }],
    [{ slag: 'lamna' }, nyttLage({ mina: [3], me: { memberGen: 7 } }), { op: 'leave', memberGen: 7 }],
    // Handens plats är den i rundans lista, inte på rutan.
    ...(['hit', 'stand'] as const).map((drag): [Tryck, Bordslage, Avsikt] => [
      { slag: 'drag', drag }, rundlage([nyHand(6), nyHand(3), nyHand(3, { handNr: 2 })], { mina: [3], andras: [6], roundId: 'runda-9', turnSeq: 19, runda: { active: 2 } }),
      { op: 'act', roundId: 'runda-9', turnSeq: 19, box: 3, handIndex: 2, action: drag },
    ]),
  ];
  const bordId = '00000000-0000-4000-8000-0000000000aa', commandId = '00000000-0000-4000-8000-000000000001';
  for (const [tryck, lage, vantat] of fall) {
    const avsikt = avsiktFor(tryck, lage, NU, INGET);
    assert.deepEqual(avsikt, vantat);
    assert.deepEqual(tolkaKommando(bordId, { ...vantat, commandId }), { ...vantat, roomId: bordId, commandId });
  }
});
