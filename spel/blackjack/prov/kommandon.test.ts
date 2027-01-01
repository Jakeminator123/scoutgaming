// Kommandot in och svaret ut: exakta fält, inget som spelaren inte ska se, och en status för varje kod. Sist skobevisets svar.
// Ett fall ur shared-room-command-contract.mjs har raden i en kommentar. Belopp är hela ören.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chainRow, fingerprint, GENESIS, type Kedjerad } from '@scout/grund-spelbord/portar';
import { openProof, replayShuffle, type Skobevis } from '../karna/skobevis.ts';
import { SHOE_RULES } from '../karna/sko.ts';
import { type Bordskommando, FELKODER, INTERNA_KODER, type Kommandosvar, synligtSvar, tolkaKommando } from '../kontrakt/kommandon.ts';
import { type Bordslage, KontraktFel, type Kontraktskod } from '../kontrakt/lage.ts';
import { type Skoredovisning, tolkaSkobevissvar, tolkaSkoredovisning } from '../kontrakt/skoredovisning.ts';
import { provaSkobevis } from '../spelbord/skobevis.ts';
import { BORD, kommandoId, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
type Post = Record<string, any>;
type Op = Bordskommando['op'];

const nekat = (gor: () => unknown, kod: Kontraktskod, vad?: string): void =>
  assert.throws(gor, (fel: unknown) => fel instanceof KontraktFel && fel.kod === kod && fel.message === kod, vad);
const ogiltigt = (kropp: unknown, vad?: string): void => nekat(() => tolkaKommando(BORD, kropp), 'kommando_ogiltigt', vad);

const KOMMANDON: Readonly<Record<Op, Post>> = {
  join: { memberGen: 0, seats: [3, 1], seatGens: { 1: 0, 3: 0 } }, leave: { memberGen: 1 },
  bet: { windowId: 'window:1', seat: 3, field: 'main', chip: 500 },
  undo: { windowId: 'window:1' }, clear: { windowId: 'window:1' }, doubleBets: { windowId: 'window:1' },
  allSeats: { windowId: 'window:1', chip: 500 }, repeat: { windowId: 'window:1' }, ready: { windowId: 'window:1' },
  act: { roundId: 'round:1', turnSeq: 3, box: 3, handIndex: 2, action: 'stand' },
  insurance: { roundId: 'round:1', phase: 'insurance', take: false }, next: { roundId: 'round:1' }, pause: {}, refill: {}, wait: {},
};
const OPS = Object.keys(KOMMANDON) as Op[];
const ID = kommandoId(1);
const kropp = (op: Op, falt: Post = {}): Post => ({ op, commandId: ID, ...structuredClone(KOMMANDON[op]), ...falt });
/** Kroppen genom tolken till den riktiga koordinatorn, som spelservern gör. */
const skicka = async (bord: Provbord, vem: string, varde: unknown): Promise<Post> =>
  (await bord.koordinator.command({ actorId: vem }, tolkaKommando(BORD, varde))) as Post;

// Kommandot in ---------------------------------------------------------------------------------------------------

test('varje kommando har sina egna fält, alla krävs, och bordet väljs av servern', () => {
  // Rad 28
  for (const op of OPS) {
    const varde = kropp(op);
    const fore = structuredClone(varde);
    assert.deepEqual(tolkaKommando(BORD, varde), { roomId: BORD, ...fore });
    assert.deepEqual(varde, fore);
    for (const namn of ['op', 'commandId', ...Object.keys(KOMMANDON[op])]) {
      const utan = { ...varde };
      delete utan[namn];
      ogiltigt(utan, `${op} utan ${namn}`);
    }
  }
});

test('ett fält för mycket nekar hela kommandot: en annan identitet, ett okänt fält eller ett fält ur ett annat kommando', () => {
  // Rad 38
  const falt = [
    'actorId', 'roomId', 'configVersion', 'name', 'session', 'sessionId', 'digest', 'snapshot', 'ledgerId', 'spelareId', 'bordId', 'authority',
    'clientSnapshot', 'unknown',
  ];
  for (const op of OPS) for (const namn of falt) ogiltigt({ ...kropp(op), [namn]: BORD }, `${op} med ${namn}`);
  ogiltigt(kropp('pause', { memberGen: 0 }));
  ogiltigt(kropp('refill', { chip: 50_000 }));
  ogiltigt(kropp('ready', { roundId: 'round:1' }));
  ogiltigt(kropp('insurance', { takeBoxes: [3] }));
  ogiltigt(JSON.parse(`{"op":"pause","commandId":"${ID}","__proto__":{"actorId":"${tva}"}}`));
});

test('bara det som JSON kan ge godtas, och en egenskap med egen kod körs aldrig', () => {
  // Rad 50
  for (const varde of [null, undefined, [], 'pause', 1, new Date(0), Object.create(kropp('pause')), Object.assign(Object.create(null) as object, kropp('pause'))]) {
    ogiltigt(varde);
  }
  let last = 0;
  const kod = (namn: string, varde: unknown) => ({ [namn]: { enumerable: true, get: () => (last++, varde) } });
  ogiltigt(Object.defineProperties({ commandId: ID }, kod('op', 'pause')));
  ogiltigt(kropp('join', { seatGens: Object.defineProperties({}, kod('1', 0)) }));
  ogiltigt(kropp('join', { seats: Object.defineProperties([3], kod('0', 3)) }));
  assert.equal(last, 0);
  ogiltigt(Object.assign(kropp('pause'), { [Symbol('privat')]: true }));
  ogiltigt(Object.defineProperty(kropp('pause'), 'actorId', { value: tva }));
});

test('bordets och kommandots id är uuid, och de trimmas eller skrivs aldrig om', () => {
  // Rad 59. Gränsen var 128 och 100 tecken. Nu är båda uuid, som i koordinatorn och i databasen.
  for (const bordId of ['', 'BORD', 'bord:1', 'bord/a', ` ${BORD}`, `${BORD}\n`, 'ABCDEF00-0000-4000-8000-000000000000', null, undefined]) {
    nekat(() => tolkaKommando(bordId as string, kropp('pause')), 'kommando_ogiltigt', String(bordId));
  }
  for (const commandId of ['', 7, null, 'x', ` ${ID}`, `${ID} `, `${ID}\n`, 'ABCDEF00-0000-4000-8000-000000000000', [ID]]) ogiltigt(kropp('pause', { commandId }));
  assert.equal(tolkaKommando(BORD, kropp('pause', { commandId: kommandoId(77) })).commandId, kommandoId(77));
});

test('join behåller platsernas ordning och en ofullständig lista över generationer, och prövar varje tal', () => {
  // Rad 68
  const tolkat = tolkaKommando(BORD, kropp('join', { memberGen: 1, seatGens: { 1: 2 } }));
  assert.ok(tolkat.op === 'join');
  assert.deepEqual([tolkat.seats, tolkat.seatGens], [[3, 1], { 1: 2 }]);
  assert.deepEqual((tolkaKommando(BORD, kropp('join', { seatGens: {} })) as Post).seatGens, {});
  for (const seats of [[], [0, 0], [7], [-1], [0.5], ['0'], [0, 1, 2, 3, 4, 5, 6, 7], [null], {}, '0', Array(1)]) ogiltigt(kropp('join', { seats }), JSON.stringify(seats));
  for (const memberGen of [-1, 0.5, '1', Number.MAX_SAFE_INTEGER + 1, null]) ogiltigt(kropp('join', { memberGen }));
  for (const seatGens of [[], null, { 7: 0 }, { '01': 0 }, { actorId: 1 }, { 1: -1 }, { 1: '0' }, { 1: Number.MAX_SAFE_INTEGER + 1 }]) ogiltigt(kropp('join', { seatGens }));
  assert.equal((tolkaKommando(BORD, kropp('leave', { memberGen: Number.MAX_SAFE_INTEGER })) as Post).memberGen, Number.MAX_SAFE_INTEGER);
});

test('varje enkelt fält har sin sort, medan marker och läge är bordets sak', () => {
  // Rad 78. chip var ett tal med decimaler i marker. Nu är det hela ören.
  for (const falt of [
    { seat: 7 }, { seat: '3' }, { seat: null }, { field: 'balance' }, { field: null }, { chip: 0 }, { chip: -1 }, { chip: 0.5 }, { chip: Infinity }, { chip: NaN },
    { chip: '500' }, { chip: Number.MAX_SAFE_INTEGER + 1 }, { windowId: '' }, { windowId: 5 }, { windowId: 'x'.repeat(129) }, { windowId: '<b>' },
  ]) ogiltigt(kropp('bet', falt), JSON.stringify(falt));
  for (const falt of [
    { turnSeq: -1 }, { turnSeq: '3' }, { box: 7 }, { handIndex: 28 }, { handIndex: -1 }, { handIndex: 0.1 }, { action: 'surrender' }, { roundId: '' }, { roundId: null },
  ]) ogiltigt(kropp('act', falt), JSON.stringify(falt));
  for (const falt of [{ take: 0 }, { take: 'false' }, { take: null }, { phase: 'decisions' }]) ogiltigt(kropp('insurance', falt));
  for (const op of ['constructor', 'toString', '__proto__', 'JOIN', '', null, 1, ['pause']]) ogiltigt({ op, commandId: ID });
  assert.equal((tolkaKommando(BORD, kropp('bet', { chip: 50_001 })) as Post).chip, 50_001);
  for (const action of ['hit', 'stand', 'double', 'split']) assert.equal((tolkaKommando(BORD, kropp('act', { action })) as Post).action, action);
});

test('kommandot är en låst kopia med samma avtryck, vilken ordning fälten än kom i', () => {
  // Rad 87
  const varde = kropp('join');
  const tolkat = tolkaKommando(BORD, varde) as Post;
  varde.seats.reverse();
  varde.seatGens[1] = 99;
  assert.deepEqual([tolkat.seats, tolkat.seatGens[1]], [[3, 1], 0]);
  const omkastat = { seatGens: { 3: 0, 1: 0 }, seats: [3, 1], memberGen: 0, commandId: ID, op: 'join' };
  assert.equal(fingerprint({ actorId: ett, input: tolkat }), fingerprint({ actorId: ett, input: tolkaKommando(BORD, omkastat) }));
  assert.notEqual(fingerprint(tolkat), fingerprint(tolkaKommando(BORD, kropp('join', { seats: [1, 3] }))));
  assert.throws(() => tolkat.seats.push(0), TypeError);
  assert.throws(() => { tolkat.seatGens[2] = 0; }, TypeError);
  assert.throws(() => { tolkat.roomId = 'annat'; }, TypeError);
});

test('den riktiga koordinatorn: ett omförsök ger samma svar, ett ändrat nekas, och ett nekat i tolken lämnar inga spår', async () => {
  // Rad 98
  const bord = nyttBord();
  await skicka(bord, ett, kropp('join', { seats: [0], seatGens: { 0: 0 } }));
  const { windowId } = await bord.lage();
  const varde = kropp('bet', { seat: 0, windowId, commandId: kommandoId(2) });
  const forsta = await skicka(bord, ett, varde);
  const fore = await bord.helaLagret();
  const om = await skicka(bord, ett, { chip: 500, seat: 0, field: 'main', windowId, commandId: kommandoId(2), op: 'bet' });
  assert.equal(om.replay, true);
  assert.deepEqual(om.result, forsta.result);
  await nekas(skicka(bord, ett, { ...varde, chip: 1000 }), 'REQUEST_REUSED');
  ogiltigt({ ...varde, commandId: kommandoId(3), actorId: tva });
  assert.deepEqual(await bord.helaLagret(), fore, 'ingen ny insats, inget kvitto och ingen rad i kedjan');
});

test('marker, gammalt fönster och gammalt medlemskap avgörs av bordet, inte av tolken', async () => {
  // Rad 111
  const bord = nyttBord();
  await skicka(bord, ett, kropp('join', { seats: [0], seatGens: { 0: 0 } }));
  const { windowId } = await bord.lage();
  await nekas(skicka(bord, ett, kropp('bet', { commandId: kommandoId(2), seat: 0, chip: 700, windowId })), 'INVALID_CHIP');
  await nekas(skicka(bord, ett, kropp('bet', { commandId: kommandoId(3), seat: 0, windowId: 'gammalt-fonster' })), 'STALE_COMMAND');
  await nekas(skicka(bord, ett, kropp('leave', { commandId: kommandoId(4), memberGen: 0 })), 'STALE_COMMAND');
});

// Svaret ut ------------------------------------------------------------------------------------------------------

const BINDNING = { bordId: BORD, spelareId: ett };
/** Svaret med ett riktigt läge omkring ett påhittat resultat. */
const svaret = async (): Promise<(result: unknown, andrat?: Post) => Kommandosvar> => {
  const snapshot = await nyttBord().lage();
  return (result, andrat = {}) => synligtSvar({ result, replay: false, snapshot, ...andrat }, BINDNING);
};

test('resultatet har bara sina öppna fält, och bokföring, kedja och skobevis läses inte ens', async () => {
  // Rad 119
  const svar = await svaret();
  const rader: [Post, Post][] = [
    [{ op: 'join', version: 1, memberGen: 2, seats: [3], seatGen: [0, 0, 0, 2, 0, 0, 0] }, { op: 'join', version: 1, memberGen: 2, seats: [3], seatGen: [0, 0, 0, 2, 0, 0, 0] }],
    [{ op: 'ready', version: 2, started: true, roundId: 'round:1', ledger: { [ett]: 'dolt', [tva]: 'dolt' }, startedSeq: 7 }, { op: 'ready', version: 2, started: true, roundId: 'round:1' }],
    [{ op: 'ready', version: 3, started: false, waitingOn: tva }, { op: 'ready', version: 3, started: false }],
    [{ op: 'refill', version: 4, ledgerId: 'dolt' }, { op: 'refill', version: 4 }],
    [{ op: 'insurance', version: 5, resolved: { ledger: { [tva]: 'dolt' } } }, { op: 'insurance', version: 5 }],
    [{ op: 'act', version: 6 }, { op: 'act', version: 6 }],
    [{ op: 'act', version: 6, debits: [{ kind: 'double', amount: 500, ledgerId: 'dolt' }] }, { op: 'act', version: 6, debits: [{ kind: 'double', amount: 500 }] }],
    [{ op: 'pause', pausedUntil: 900_000, rooms: [BORD, 'annat-bord'], ledgerId: 'dolt' }, { op: 'pause', pausedUntil: 900_000 }],
    [{ op: 'wait', version: 7, waiting: true, registeredAt: 'dolt' }, { op: 'wait', version: 7, waiting: true }],
    ...['bet', 'undo', 'clear', 'doubleBets', 'allSeats', 'repeat'].map((op): [Post, Post] => [{ op, version: 5, reserved: 1000 }, { op, version: 5, reserved: 1000 }]),
    ...['leave', 'next'].map((op): [Post, Post] => [{ op, version: 5 }, { op, version: 5 }]),
  ];
  let last = 0;
  const kod = { enumerable: true, get: () => { last++; throw new Error('dolt'); } };
  for (const [ratt, vantat] of rader) {
    const { result } = svar(Object.defineProperties(ratt, { shoeProof: kod, audit: kod }));
    assert.deepEqual(result, vantat);
    assert.deepEqual(svar(result).result, vantat, 'urvalet av ett urval');
  }
  assert.equal(last, 0);
  assert.deepEqual(new Set(rader.map(([, { op }]) => op)), new Set(OPS));
});

test('ett trasigt känt fält fäller svaret, och listorna är egna kopior', async () => {
  // Rad 141
  const svar = await svaret();
  const ratt = { op: 'join', version: 1, memberGen: 1, seats: [0], seatGen: Array<number>(7).fill(0) };
  for (const result of [
    null, [], {}, { op: 'annat' }, { op: 'constructor', version: 1 }, { op: 'next', version: -1 }, { op: 'next' }, { op: 'ready', version: 1, started: 'true' },
    { op: 'ready', version: 1, started: true }, { op: 'bet', version: 1, reserved: NaN }, { op: 'bet', version: 1, reserved: 0.5 }, { op: 'bet', version: 1 },
    { op: 'pause', pausedUntil: null }, { ...ratt, seatGen: [0] }, { ...ratt, seats: [0, 0] }, { ...ratt, seats: [7] }, { ...ratt, seats: [] },
    { op: 'act', version: 1, debits: [{ kind: 'payout', amount: 1 }] }, { op: 'act', version: 1, debits: [{ kind: 'double', amount: 0 }] },
    { op: 'act', version: 1, debits: null }, { op: 'wait', version: 1 }, { op: 'wait', version: 1, waiting: 'yes' }, { op: 'wait', waiting: true },
  ]) nekat(() => svar(result), 'svar_ogiltigt', JSON.stringify(result));
  const { result } = svar(ratt) as Post;
  ratt.seats[0] = 6;
  ratt.seatGen[0] = 100;
  assert.deepEqual([result.seats, result.seatGen[0]], [[0], 0]);

  for (const replay of [undefined, null, 1, 'false']) nekat(() => svar(ratt, { replay }), 'svar_ogiltigt');
  for (const trasigt of [null, undefined, [], 'svar']) nekat(() => synligtSvar(trasigt, BINDNING), 'svar_ogiltigt');
  for (const snapshot of [null, undefined, {}]) nekat(() => svar(ratt, { snapshot }), 'lage_ogiltigt', 'läget går genom synligtLage');
  const { snapshot } = svar(ratt);
  nekat(() => synligtSvar({ result: ratt, replay: false, snapshot }, { ...BINDNING, spelareId: tva }), 'lage_ogiltigt');
  nekat(() => synligtSvar({ result: ratt, replay: false, snapshot }, { ...BINDNING, bordId: kommandoId(9) }), 'lage_ogiltigt');
});

test('en riktig start med två spelare: inget ur bokföringen eller kedjan följer med, och inget sparat ändras', async () => {
  // Rad 150
  const bord = nyttBord();
  await skicka(bord, ett, kropp('join', { seats: [0], seatGens: { 0: 0 } }));
  await skicka(bord, tva, kropp('join', { seats: [1], seatGens: { 1: 0 } }));
  const { windowId } = await bord.lage();
  await skicka(bord, ett, kropp('bet', { commandId: kommandoId(2), seat: 0, windowId }));
  await skicka(bord, tva, kropp('bet', { commandId: kommandoId(2), seat: 1, windowId }));
  const vantar = synligtSvar(await skicka(bord, tva, kropp('ready', { commandId: kommandoId(3), windowId })), { ...BINDNING, spelareId: tva });
  assert.deepEqual([vantar.result.op, (vantar.result as Post).started], ['ready', false]);
  const ratt = await skicka(bord, ett, kropp('ready', { commandId: kommandoId(3), windowId }));
  // Koordinatorn ger bara spelarens egen rad. Den gamla gav alla spelares, och urvalet var det enda skyddet.
  assert.deepEqual(Object.keys(ratt.result.ledger), [ett]);
  assert.equal(typeof ratt.result.startedSeq, 'number');
  const fore = structuredClone(ratt);
  const lagret = await bord.helaLagret();
  const { version, roundId } = ratt.result;
  assert.deepEqual(synligtSvar(ratt, BINDNING).result, { op: 'ready', version, started: true, roundId });
  assert.deepEqual(ratt, fore);
  assert.deepEqual(await bord.helaLagret(), lagret);
});

test('varje kommando i två riktiga rundor: svaret är öppet, dolt till avräkningen och lika vid ett omförsök', async () => {
  const bord = nyttBord();
  const sedda = new Map<Op, string[]>();
  let [nr, dolda] = [100, 0];
  const kor = async (op: Op, falt: Post = {}): Promise<Kommandosvar> => {
    const varde = { op, commandId: kommandoId(++nr), ...falt };
    const ratt = await skicka(bord, ett, varde);
    const svar = synligtSvar(ratt, BINDNING);
    for (const ord of ['ledger', 'startedSeq', 'resolved', 'rooms', 'waitingOn', 'serial']) assert.ok(!JSON.stringify(svar).includes(ord), `${op}: ${ord}`);
    if (svar.snapshot.phase === 'round') assert.ok(svar.snapshot.round!.hands.every(({ result }) => result === null));
    if (ratt.snapshot.phase === 'round' && ratt.snapshot.round.phase === 'settled') dolda++;
    assert.deepEqual(synligtSvar(structuredClone(svar), BINDNING), svar);
    const om = synligtSvar(await skicka(bord, ett, varde), BINDNING);
    assert.deepEqual([om.replay, om.result], [true, svar.result]);
    sedda.set(op, Object.keys(svar.result).sort());
    return svar;
  };
  const lage = (): Promise<Bordslage> => bord.lage();
  const nu = async (): Promise<Post> => ({ windowId: (await lage()).windowId });

  await kor('join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } });
  await kor('bet', { ...(await nu()), seat: 3, field: 'main', chip: 1000 });
  await kor('undo', await nu());
  await kor('allSeats', { ...(await nu()), chip: 500 });
  await kor('doubleBets', await nu());
  await kor('clear', await nu());
  await kor('bet', { ...(await nu()), seat: 3, field: 'main', chip: 1000 });
  // Två åttor mot dealerns ess: försäkring, delning och sedan stanna på båda händerna.
  bord.laggSko(['8', 'A', '8', '7', '10', '9']);
  await kor('ready', await nu());
  let { plan, roundId } = await lage();
  bord.tidigast(plan!.turnAt);
  await kor('insurance', { roundId, phase: 'insurance', take: true });
  for (const action of ['split', 'stand', 'stand']) {
    const { round, turnSeq, plan: rorelsen } = await lage();
    bord.tidigast(rorelsen!.turnAt);
    const { result } = await kor('act', { roundId, turnSeq, box: 3, handIndex: round!.active, action });
    if (action === 'split') assert.deepEqual((result as Post).debits, [{ kind: 'split', amount: 1000 }]);
    else assert.equal(Object.hasOwn(result, 'debits'), false);
  }
  ({ plan, roundId } = await lage());
  bord.tidigast(plan!.endAt);
  await bord.tomKlockan();
  await kor('next', { roundId });
  await kor('refill');
  await kor('repeat', await nu());
  await kor('wait');
  await kor('pause');
  await kor('leave', { memberGen: 1 });

  assert.equal(dolda, 1, 'svaret på det sista kortet bar ett resultat som inte var bokfört');
  const insats = ['op', 'reserved', 'version'];
  const bara = ['op', 'version'];
  assert.deepEqual(Object.fromEntries(sedda), {
    join: ['memberGen', 'op', 'seatGen', 'seats', 'version'], bet: insats, undo: insats, allSeats: insats, doubleBets: insats, clear: insats, repeat: insats,
    ready: ['op', 'roundId', 'started', 'version'], insurance: bara, act: bara, next: bara, refill: bara, leave: bara, wait: ['op', 'version', 'waiting'],
    pause: ['op', 'pausedUntil'],
  });
});

// Koderna --------------------------------------------------------------------------------------------------------

const las = (adress: string | URL): string => readFileSync(new URL(adress, import.meta.url), 'utf8');
/** Koderna i en union, till exempel export type Felkod = 'A' | 'B'; */
function union(text: string, namn: string): string[] {
  const [, koder] = new RegExp(`type ${namn} =([^;]+);`).exec(text) ?? [];
  assert.ok(koder, `${namn} hittades inte`);
  return [...koder.matchAll(/'(\w+)'/g)].map((traff) => traff[1]!);
}

test('varje kod ur koordinatorn, kärnan och plånboken är antingen spelarens eller intern, aldrig båda och aldrig ingen', () => {
  const spelbordet = readdirSync(new URL('../spelbord/', import.meta.url)).map((fil) => [fil, las(`../spelbord/${fil}`)] as const);
  const koordinatorn = las('../spelbord/koordinator.ts');
  const bordets = [...koordinatorn.matchAll(/\bneka\('(\w+)'/g)].map((traff) => traff[1]!);
  // Nejet har två vägar till: kärnans och plånbokens kod, som den är. En ny väg syns här.
  const andra = [...koordinatorn.matchAll(/\bneka\((?!')([^)]*)\)/g)].map((traff) => traff[1]);
  assert.deepEqual(andra, ['code: string, message: string', 'fel.code, fel.message', 'fel.code, fel.message']);
  const kastar = spelbordet.flatMap(([fil, text]) => [...text.matchAll(/new TableError\(/g)].map(() => fil));
  assert.deepEqual(kastar, ['koordinator.ts'], 'bara neka() skapar ett nej');

  const karnans = union(las('../karna/regler.ts'), 'Felkod');
  const planbokens = union(las(new URL('./typer.ts', import.meta.resolve('@scout/grund-planbok/regler'))), 'Planbokskod');
  assert.deepEqual([new Set(bordets).size, karnans.length, planbokens.length], [29, 19, 5]);
  const alla = new Set([...bordets, ...karnans, ...planbokens]);
  for (const kod of alla) {
    assert.ok(Object.hasOwn(FELKODER, kod) !== INTERNA_KODER.has(kod), `${kod} ska stå i exakt en av FELKODER och INTERNA_KODER`);
  }
  // Och omvänt: ingen kod står kvar som ingen längre kastar.
  const listade = [...Object.keys(FELKODER).filter((kod) => kod === kod.toUpperCase()), ...INTERNA_KODER];
  assert.deepEqual(listade.sort(), [...alla].sort());
  for (const kod of bordets) assert.ok(Object.hasOwn(FELKODER, kod), `${kod} är bordets svar till spelaren`);
});

test('listan över koder går inte att ändra', () => {
  assert.throws(() => { (FELKODER as Post).LIMITS = 200; }, TypeError);
  assert.equal(FELKODER.LIMITS, 409);
});

// Skobevisets svar -----------------------------------------------------------------------------------------------

const SKO = kommandoId(501);
const ovrigt = { roomId: BORD, shoeId: SKO, roundId: kommandoId(502), configVersion: 1 };
/** En stängd sko av den äldsta sorten med en rad i kedjan, prövad av samma kod som spelservern använder. */
function redovisningen(andra: (underlag: { vald: Post; kedja: Kedjerad[]; rader: number }) => void = () => {}): Skoredovisning {
  const samples = Array<number>(415).fill(0);
  const kort = replayShuffle(samples);
  const proof: Skobevis = openProof(SKO, SHOE_RULES, samples, 'a'.repeat(64));
  proof.draws = kort.slice(0, 313).map((card, index) => ({ position: index + 1, kind: index ? 'deal' : 'burn', card }));
  Object.assign(proof, { remaining: kort.slice(313), commandDraws: proof.draws.slice(1), closed: true, reason: 'cut-card' });
  const rad = { room: BORD, roundId: null, at: 1, parent: null, type: 'engine.start' };
  const kedja = [{ seq: 1, ...rad, ...chainRow(GENESIS, { ...rad, payload: { shoeId: SKO, draws: proof.commandDraws } }) }] as Kedjerad[];
  const underlag = { vald: { shoeId: SKO, room: BORD, commitment: proof.commitment, openedAt: 1, closedAt: 2, proof } as Post, kedja, rader: 1 };
  andra(underlag);
  return provaSkobevis({ ...underlag, skor: [] } as unknown as Parameters<typeof provaSkobevis>[0], BORD);
}

test('skobevisets fyra utfall ur den riktiga prövningen går igenom tolken oförändrade', () => {
  const utfall = {
    verified: redovisningen(), open: redovisningen(({ vald }) => { vald.closedAt = null; }),
    incomplete: redovisningen((underlag) => { underlag.rader = 2; }), failed: redovisningen(({ vald }) => { vald.proof.commandDraws = []; }),
  };
  for (const [status, ratt] of Object.entries(utfall)) {
    assert.equal(ratt.status, status);
    assert.deepEqual(tolkaSkoredovisning(ratt), ratt);
    assert.deepEqual(tolkaSkoredovisning(JSON.parse(JSON.stringify(ratt))), JSON.parse(JSON.stringify(ratt)));
    assert.equal(Object.hasOwn(ratt, 'proof'), status === 'verified');
  }
  const { verified } = utfall;
  assert.equal(JSON.stringify(tolkaSkoredovisning(verified).proof), JSON.stringify(verified.proof), 'beviset är ordagrant: dess text hashas');
  const sparad = { ...verified, sparning: { status: 'verified', references: [ovrigt] } };
  assert.deepEqual(tolkaSkoredovisning(sparad), sparad);
});

test('skobeviset prövas fält för fält, och ett bevis utan verified nekas', () => {
  const ratt = redovisningen();
  const sparad = (andrat: Post, mer: Post = {}): Post => ({ ...ratt, ...mer, sparning: { status: 'verified', references: [{ ...ovrigt, ...andrat }] } });
  const bevis = ratt.proof as Post;
  const oppen = redovisningen(({ vald }) => { vald.closedAt = null; });
  for (const trasig of [
    ...(['open', 'incomplete', 'failed'] as const).map((status) => ({ ...ratt, status })), { ...oppen, proof: bevis }, { ...oppen, proof: null },
    { ...ratt, proof: undefined }, { ...ratt, proof: null }, { ...ratt, proof: 'bevis' }, { ...ratt, proof: { ...bevis, shoeId: kommandoId(9) } },
    { ...ratt, proof: { ...bevis, commitment: 'b'.repeat(64) } }, { ...ratt, proof: { ...bevis, closed: undefined } },
    { ...oppen, stangd: 5 }, { ...ratt, stangd: null }, { ...ratt, stangd: undefined }, { ...ratt, oppnad: '1' }, { ...ratt, status: 'ja' },
    { ...ratt, skoId: 'sko' }, { ...ratt, skoId: undefined }, { ...ratt, commitment: 'A'.repeat(64) }, { ...ratt, commitment: 'a'.repeat(63) },
    { ...ratt, sparning: null }, { ...ratt, sparning: { status: 'open' } }, { ...ratt, sparning: { status: 'failed' } }, { ...ratt, sparning: { status: 'verified' } },
    { ...ratt, sparning: { status: 'unavailable', reason: 'x'.repeat(257) } },
    sparad({ roomId: 'bord' }), sparad({ shoeId: kommandoId(9) }), sparad({ roundId: null }), sparad({ configVersion: 0 }), sparad({ configVersion: '1' }),
    { ...sparad({}), status: 'failed', proof: undefined }, null, undefined, [], 'svar',
  ]) nekat(() => tolkaSkoredovisning(trasig), 'svar_ogiltigt', JSON.stringify(trasig)?.slice(0, 90));
});

test('inget utanför listan följer med i skobevisets svar, och raderna i listan bär aldrig ett bevis', () => {
  const vald = redovisningen();
  const { skoId, commitment, oppnad, stangd } = vald;
  const rad = { skoId, commitment, oppnad, stangd };
  const oppen = { ...rad, skoId: kommandoId(9), stangd: null };
  const svar = { skor: [oppen, rad], vald };
  assert.deepEqual(tolkaSkobevissvar(svar), svar);
  assert.deepEqual(tolkaSkobevissvar({ skor: [], vald: null }), { skor: [], vald: null });
  const hemligt = { nonce: 'hemligt', samples: [1], proof: { nonce: 'hemligt' }, kedja: ['hemligt'] };
  const smutsigt = { skor: [{ ...oppen, ...hemligt }, { ...rad, ...hemligt }], vald: { ...vald, kedja: ['hemligt'], sparning: { ...vald.sparning, kedja: ['hemligt'] } }, kedja: ['hemligt'] };
  assert.deepEqual(tolkaSkobevissvar(smutsigt), svar);
  for (const trasigt of [
    null, [], {}, { skor: [] }, { vald: null }, { skor: null, vald: null }, { skor: [{ ...rad, skoId: 'sko' }], vald: null }, { skor: [{ ...rad, oppnad: 0.5 }], vald: null },
    { skor: Array.from({ length: 51 }, () => rad), vald: null }, { skor: [], vald: { ...vald, status: 'failed' } },
  ]) nekat(() => tolkaSkobevissvar(trasigt), 'svar_ogiltigt', JSON.stringify(trasigt).slice(0, 90));
});

test('svaret från en äldre spelserver utan listan är ett fel, aldrig en tom lista', () => {
  // 421 med tom kropp, ett fel med kod, och redovisningen av en enda sko utan listan omkring.
  for (const aldre of [undefined, '', { kod: 'saknas', begaran: kommandoId(503) }, redovisningen()]) {
    nekat(() => tolkaSkobevissvar(aldre), 'svar_ogiltigt', JSON.stringify(aldre)?.slice(0, 90));
  }
});
