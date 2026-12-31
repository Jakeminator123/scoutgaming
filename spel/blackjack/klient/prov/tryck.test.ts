// Vad som går att trycka på i varje fas, och kommandot det blir.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Val } from '../bordsvy.ts';
import type { Avsikt } from '../kommandon.ts';
import { avsiktFor, konsolen, type Markval, type Tryck } from '../tryck.ts';
import { avgjortLage, nyHand, nyttLage, rundlage } from './lage.ts';

const NU = 6_000, INGET = { ruta: null };
const MARKER = [500, 1_000, 2_500, 5_000, 10_000, 50_000];
/** Varje tryck som någon knapp kan ge, och några som ingen knapp ger. */
const ALLA: readonly Tryck[] = [
  ...[-1, 0, 1, 2, 3, 4, 5, 6, 7].map((ruta) => ({ slag: 'ruta', ruta }) as const), ...[...MARKER, 0, 700].map((mark) => ({ slag: 'mark', mark }) as const),
  ...(['hit', 'stand', 'double', 'split'] as const).map((drag) => ({ slag: 'drag', drag }) as const),
  ...(['angra', 'upprepa', 'redo', 'nasta', 'lamna'] as const).map((slag) => ({ slag })),
  ...(['pp', 'tp'] as const).flatMap((falt) => [...MARKER, 0, 700].map((mark) => ({ slag: 'sido', falt, mark }) as const)),
  ...[...MARKER, 0, 700].map((mark) => ({ slag: 'alla', mark }) as const),
  ...(['rensa', 'dubblaInsatsen'] as const).map((slag) => ({ slag })), { slag: 'forsakra', ja: true }, { slag: 'forsakra', ja: false },
  { slag: 'pafyllning' }, { slag: 'paus' },
];
/** Alla kommandon som går att få fram i läget, i kort form. */
function kommandon(lage: Bordslage, nu = NU, val: Val = INGET): string[] {
  return ALLA.flatMap((tryck) => {
    const a = avsiktFor(tryck, lage, nu, val);
    if (a === null) return [];
    return a.op === 'join' ? `join ${a.seats.join()}` : a.op === 'bet' ? `bet ${a.seat}:${a.field === 'main' ? '' : `${a.field}:`}${a.chip}` : a.op === 'act' ? a.action
      : a.op === 'allSeats' ? `alla ${a.chip}` : a.op === 'insurance' ? (a.take ? 'ja' : 'nej') : a.op;
  });
}
/** Det som syns i samma läge: rutorna för sig, och resten i samma ordning som kommandon. */
function syns(lage: Bordslage, nu = NU, val: Val = INGET): { rutor: readonly number[]; ovrigt: string[] } {
  const { rutor, marker, drag, sido, alla, insatsruta: _ruta, forsakra, pafyllning, ...knappar } = konsolen(lage, nu, val);
  const NAMN = { angra: 'undo', upprepa: 'repeat', redo: 'ready', nasta: 'next', lamna: 'leave', rensa: 'clear', dubblaInsatsen: 'doubleBets', paus: 'pause' } as const;
  const oppna = (...namn: (keyof typeof knappar)[]): string[] => namn.filter((ett) => knappar[ett]).map((ett) => NAMN[ett]);
  const valbara = (lista: readonly Markval[], fore: string): string[] => lista.filter(({ valbar }) => valbar).map(({ mark }) => `${fore}${mark}`);
  return {
    rutor,
    ovrigt: [
      ...valbara(marker, 'bet '), ...drag, ...oppna('angra', 'upprepa', 'redo', 'nasta', 'lamna'), ...valbara(sido.pp, 'bet pp:'), ...valbara(sido.tp, 'bet tp:'),
      ...valbara(alla, 'alla '), ...oppna('rensa', 'dubblaInsatsen'), ...(forsakra?.ja ? ['ja'] : []), ...(forsakra ? ['nej'] : []),
      ...(pafyllning === null ? [] : ['refill']), ...oppna('paus'),
    ],
  };
}

const fyra = (mina: readonly number[]) => ({ mina, andras: [6] });
const ALLA_DRAG = { legalActions: ['hit', 'stand', 'double', 'split'] as const };
const senast = { lastSettlement: { roundId: 'runda-0', insats: 500, ater: 0, hands: [nyHand(3, { result: 0 })] } };
const satsat = { insatser: { 3: { main: 500 } }, deadline: 21_000 };
const minaMarker = MARKER.map((mark) => `bet 3:${mark}`);
/** Bordets högsta sidoinsats är 200 kr, så marken på 500 kr går aldrig. */
const sidan = (['pp', 'tp'] as const).flatMap((falt) => MARKER.slice(0, 5).map((mark) => `bet 3:${falt}:${mark}`));
const TA_PLATS = (...rutor: number[]) => [rutor.map((nr) => `join ${nr}`), rutor] as const;
const MER = ['refill', 'pause'], TVA = { mina: [3, 4], andras: [6] }, PAUS = { pausedUntil: 90_000 }, KAN = { kanAngra: true };
const essa = (over: Parameters<typeof rundlage>[1] = {}) => rundlage([nyHand(3)], { ...fyra([3]), me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] }, ...over });
/** Läget, det enda som går att få fram, och rutorna som går att trycka på. */
const FALL: readonly [string, Bordslage, string[], readonly number[], number?, Val?][] = [
  ...([
    ['den som tittar', nyttLage({ andras: [6] }), TA_PLATS(0, 1, 2, 3, 4, 5, 6)],
    ['den som tittar när en annan har satsat', nyttLage({ andras: [6], insatser: { 6: { main: 500 } } }), TA_PLATS(0, 1, 2, 3, 4, 5)],
    ['den som tittar mitt i en runda', rundlage([nyHand(6)], fyra([])), TA_PLATS(0, 1, 2, 3, 4, 5)],
    ['avgjord, för den som tittar', avgjortLage([nyHand(6)], fyra([])), TA_PLATS(0, 1, 2, 3, 4, 5)],
  ] as const).map(([namn, lage, [platser, rutor]]): [string, Bordslage, string[], readonly number[]] => [namn, lage, [...platser, 'pause'], rutor]),
  ['den som blev av med sin sista ruta väljer en ny innan något satsas', nyttLage({ andras: [0, 1, 2, 3, 4, 5], insatser: Object.fromEntries([0, 1, 2, 3, 4, 5].map((nr) => [nr, { main: 500 }])), me: { active: true, memberGen: 4 } }), ['join 6', ...MER], [6]],
  ['den som tittar och har paus', nyttLage({ me: PAUS }), [], []],
  ['insatsen, inget satsat', nyttLage(fyra([3])), [...minaMarker, 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['insatsen, med en förra insats', nyttLage({ ...fyra([3]), me: senast }), [...minaMarker, 'repeat', 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['satsat', nyttLage({ ...fyra([3]), ...satsat, me: senast }), [...minaMarker, 'undo', 'ready', 'leave', ...sidan, 'clear', 'doubleBets', ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['satsat, efter tiden', nyttLage({ ...fyra([3]), ...satsat }), ['leave', 'clear', ...MER], [], 21_000],
  ['redo', nyttLage({ ...fyra([3]), ...satsat, jag: { ready: true } }), ['leave', 'clear', ...MER], []],
  ['pausad med en insats', nyttLage({ ...fyra([3]), ...satsat, me: PAUS }), ['leave', 'clear'], []],
  ['den som lämnar, redo med en insats', nyttLage({ ...fyra([3]), ...satsat, jag: { ready: true, leaving: true } }), ['pause'], []],
  ['två rutor, inget satsat', nyttLage(TVA), [...minaMarker, 'leave', ...MARKER.map((mark) => `alla ${mark}`), ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['efter Rensa', nyttLage(fyra([3])), [...minaMarker, 'undo', 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6], NU, { ruta: null, rensat: 'fonster-1' }],
  ['efter Rensa i ett äldre fönster', nyttLage({ ...fyra([3]), windowId: 'fonster-2' }), [...minaMarker, 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6], NU, { ruta: null, rensat: 'fonster-1' }],
  ['korten delas ut', rundlage([nyHand(3)], { ...fyra([3]), runda: ALLA_DRAG as never }), MER, [], 4_999],
  ['en annans kort delas ut', rundlage([nyHand(6), nyHand(3)], fyra([3])), ['leave', ...MER], [], 4_999],
  ['dealerns tur', rundlage([nyHand(3)], { ...fyra([3]), runda: { phase: 'dealer', legalActions: [] }, actionDeadline: null }), ['leave', ...MER], []],
  ['min tur, bara två drag', rundlage([nyHand(3), nyHand(6)], fyra([3])), ['hit', 'stand', ...MER], []],
  ['min tur, alla drag', rundlage([nyHand(3), nyHand(6)], { ...fyra([3]), runda: ALLA_DRAG as never }), ['hit', 'stand', 'double', 'split', ...MER], []],
  ['min tur, alla drag men inget saldo: servern avgör', rundlage([nyHand(3)], { ...fyra([3]), me: { available: 0 }, runda: ALLA_DRAG as never }), ['hit', 'stand', 'double', 'split', ...MER], []],
  ['min tur, efter tiden', rundlage([nyHand(3)], fyra([3])), MER, [], 20_000],
  ['min tur med paus', rundlage([nyHand(3)], { ...fyra([3]), me: PAUS, runda: ALLA_DRAG as never }), ['stand'], []],
  ['en annans tur', rundlage([nyHand(3), nyHand(6)], { ...fyra([3]), runda: { active: 1, ...ALLA_DRAG } as never }), ['leave', ...MER], []],
  ['dealerns ess innan korten ligger', essa(), ['leave', ...MER], [], 4_999],
  ['dealerns ess', essa(), ['leave', 'ja', 'nej', ...MER], [], 5_000],
  ['dealerns ess, efter tiden', essa(), ['leave', ...MER], [], 20_000],
  ['dealerns ess med paus', essa({ me: { insuranceDue: true, ...PAUS } }), ['leave', 'nej'], []],
  ['dealerns ess, när jag har svarat', essa({ me: {} }), ['leave', ...MER], []],
  ['dealerns ess, för den som lämnar', essa({ jag: { leaving: true } }), ['pause'], []],
  ['den som lämnar, i sin egen tur', rundlage([nyHand(3)], { ...fyra([3]), jag: { leaving: true } }), ['pause'], []],
  ['den som lämnar, med paus', rundlage([nyHand(3)], { ...fyra([3]), jag: { leaving: true }, me: PAUS }), [], []],
  ['avgjord, före utfallet', avgjortLage([nyHand(3)], fyra([3])), ['leave', ...MER], [], 4_999],
  ['avgjord', avgjortLage([nyHand(3)], fyra([3])), ['next', 'leave', ...MER], [], 5_000],
  ['avgjord, för den som lämnar', avgjortLage([nyHand(3)], { ...fyra([3]), jag: { leaving: true } }), ['pause'], []],
  // Med me.kanAngra avgör servern. Raderna ovan saknar fältet, som från en äldre spelserver.
  ['servern: kan ångra, utan insats och utan minne', nyttLage({ ...fyra([3]), me: KAN }), [...minaMarker, 'undo', 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['servern: inget att ångra, trots Rensa i fönstret', nyttLage({ ...fyra([3]), me: { kanAngra: false } }), [...minaMarker, 'leave', ...MER], [0, 1, 2, 3, 4, 5, 6], NU, { ruta: null, rensat: 'fonster-1' }],
  ['servern: inget att ångra, fast en insats ligger', nyttLage({ ...fyra([3]), ...satsat, me: { kanAngra: false } }), [...minaMarker, 'ready', 'leave', ...sidan, 'clear', 'doubleBets', ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['servern: kan ångra, men redo', nyttLage({ ...fyra([3]), ...satsat, me: KAN, jag: { ready: true } }), ['leave', 'clear', ...MER], []],
  ['servern: kan ångra, men pausad', nyttLage({ ...fyra([3]), ...satsat, me: { ...KAN, ...PAUS } }), ['leave', 'clear'], []],
  ['servern: kan ångra, men utan ruta', nyttLage({ andras: [6], me: { ...KAN, active: true, memberGen: 4 } }), [...TA_PLATS(0, 1, 2, 3, 4, 5, 6)[0], ...MER], [0, 1, 2, 3, 4, 5, 6]],
  ['servern: kan ångra, men efter tiden', nyttLage({ ...fyra([3]), ...satsat, me: KAN }), ['leave', 'clear', ...MER], [], 21_000],
];

test('i varje fas ger bara det som syns ett kommando, för varje knapp', () => {
  for (const [namn, lage, vantat, rutor, nu = NU, val = INGET] of FALL) {
    assert.deepEqual(kommandon(lage, nu, val), vantat, namn);
    const bild = syns(lage, nu, val);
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

test('en sidoinsats kräver en huvudinsats på samma ruta, stannar vid bordets högsta och går aldrig över saldot', () => {
  const sidan = (over: Parameters<typeof nyttLage>[0], ruta: number | null = null) => {
    const { sido } = konsolen(nyttLage({ mina: [2, 3], ...over }), NU, { ruta });
    return [sido.pp, sido.tp].map((lista) => lista.filter(({ valbar }) => valbar).map(({ mark }) => mark));
  };
  const limits = { min: 1_000, max: 50_000, sideMax: 2_500 }, insatser = { 2: { main: 1_000, pp: 1_500 } };
  assert.deepEqual(sidan({ settings: { limits }, insatser }), [[500, 1_000], [500, 1_000, 2_500]], 'varje sidoinsats för sig, och också under huvudinsatsens lägsta');
  assert.deepEqual(sidan({ settings: { limits }, insatser }, 3), [[], []], 'den andra rutan har ingen huvudinsats');
  assert.deepEqual(sidan({ settings: { limits }, insatser, me: { available: 999 } }), [[500], [500]]);
  assert.equal(konsolen(nyttLage({ mina: [2], insatser }), NU, INGET).sido.pp.length, MARKER.length, 'en mark som inte går syns ändå');
  const utan = konsolen(nyttLage({ mina: [2], insatser, settings: { limits: { ...limits, sideMax: 0 } } }), NU, INGET);
  assert.deepEqual(utan.sido, { pp: [], tp: [] }, 'bordet har inga sidoinsatser');
});

test('Alla mina rutor går bara när marken ryms på varje ruta och saldot räcker till alla', () => {
  const alla = (over: Parameters<typeof nyttLage>[0]) => konsolen(nyttLage({ mina: [1, 2, 3], ...over }), NU, INGET).alla.filter(({ valbar }) => valbar).map(({ mark }) => mark);
  const limits = { min: 1_000, max: 6_000, sideMax: 0 };
  assert.deepEqual(alla({ settings: { limits } }), [1_000, 2_500, 5_000]);
  assert.deepEqual(alla({ settings: { limits }, insatser: { 3: { main: 3_500 } } }), [1_000, 2_500], 'den fullaste rutan avgör');
  assert.deepEqual([alla({ me: { available: 7_500 } }), alla({ me: { available: 7_499 } })], [[500, 1_000, 2_500], [500, 1_000]], 'tre gånger marken');
  assert.deepEqual(alla({ mina: [3] }), [], 'med en ruta finns inte valet');
});

test('försäkringen har ett belopp, och utan det går bara Nej', () => {
  const fraga = (stake: number) => konsolen(rundlage([nyHand(3, { stake }), nyHand(4, { stake: 2_500 })], { mina: [3, 4], me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } }), NU, INGET).forsakra;
  assert.deepEqual([fraga(5_000), fraga(501)], [{ belopp: 3_750, ja: true }, { belopp: null, ja: false }]);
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
    ...(['pp', 'tp'] as const).map((falt): [Tryck, Bordslage, Avsikt] => [
      { slag: 'sido', falt, mark: 1_000 }, nyttLage({ ...over, mina: [3], ...satsat }), { op: 'bet', windowId: 'fonster-9', seat: 3, field: falt, chip: 1_000 },
    ]),
    [{ slag: 'alla', mark: 500 }, nyttLage({ ...over, mina: [3, 4] }), { op: 'allSeats', windowId: 'fonster-9', chip: 500 }],
    [{ slag: 'rensa' }, nyttLage({ ...over, mina: [3], ...satsat }), { op: 'clear', windowId: 'fonster-9' }],
    [{ slag: 'dubblaInsatsen' }, nyttLage({ ...over, mina: [3], ...satsat }), { op: 'doubleBets', windowId: 'fonster-9' }],
    ...[true, false].map((ja): [Tryck, Bordslage, Avsikt] => [{ slag: 'forsakra', ja }, essa({ roundId: 'runda-9' }), { op: 'insurance', roundId: 'runda-9', phase: 'insurance', take: ja }]),
    [{ slag: 'pafyllning' }, nyttLage({ mina: [3] }), { op: 'refill' }],
    [{ slag: 'paus' }, nyttLage(), { op: 'pause' }],
    // Handens plats är den i rundans lista, inte på rutan.
    ...(['hit', 'stand', 'double', 'split'] as const).map((drag): [Tryck, Bordslage, Avsikt] => [
      { slag: 'drag', drag }, rundlage([nyHand(6), nyHand(3), nyHand(3, { handNr: 2 })], { mina: [3], andras: [6], roundId: 'runda-9', turnSeq: 19, runda: { active: 2, ...ALLA_DRAG } as never }),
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
