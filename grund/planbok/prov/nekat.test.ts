// Allt som plånboken säger nej till. Numren är fallen i planen för steget.
//
// Ett nej får inte ändra något, och transaktionen ska gå att fortsätta: spelbordet går tillbaka till sin sparpunkt och
// skriver ett kvitto. Därför läses tabellerna i samma transaktion efter nejet, och den sparas sedan med commit.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import {
  type Avrakning,
  hamtaSpelare,
  lasPlanbok,
  type Nekandeskal,
  oppnaPlanbok,
  type Planbok,
  PlanbokFel,
  type Planbokskod,
  taSpelarlas,
  WalletDenied,
} from '../index.ts';
import { bokslut, medPlanbok, nyckel, type Provbas, rigga, UtanforLas } from './hjalp.ts';

const { a1, a2, b1, b2 } = ID.spelare;
const { oppet, pausat } = ID.bord;
const RUNDA = '00000000-0000-4000-8000-000000000901';
const RUNDA2 = '00000000-0000-4000-8000-000000000902';
const OKAND = '00000000-0000-4000-8000-000000000999';
const MAX = Number.MAX_SAFE_INTEGER;

type Anrop = (planbok: Planbok) => Promise<unknown>;
type Prov = (fel: unknown) => boolean;

const nej = (playerId: string, reason: Nekandeskal, reservationId: string | null = null): Prov => (fel) => {
  assert.ok(fel instanceof WalletDenied, String(fel));
  assert.deepEqual([fel.playerId, fel.reason, fel.reservationId], [playerId, reason, reservationId]);
  return true;
};
const bokfel = (code: Planbokskod): Prov => (fel) => {
  assert.ok(fel instanceof PlanbokFel, String(fel));
  assert.equal(fel.code, code);
  return true;
};

/** Fyra spelare och två bord är låsta, så att det är plånboken som nekar och inte låset. */
async function nekas({ admin, som }: Provbas, anrop: Anrop, svar: Prov): Promise<void> {
  const fore = await bokslut(admin);
  await medPlanbok(som('spelserver'), { spelare: [a1, a2, b1, b2], bord: [oppet, pausat] }, async (planbok, tx) => {
    const fel = await anrop(planbok).then(
      () => assert.fail('Anropet gick igenom.'),
      (orsak: unknown) => orsak,
    );
    svar(fel);
    if (fel instanceof WalletDenied) assert.equal(fel.walletGen, await planbok.gen(fel.playerId));
    assert.deepEqual(await bokslut(tx), fore);
  });
  assert.deepEqual(await bokslut(admin), fore);
}

const avrakning = (p: string, val: Partial<Avrakning> = {}): Avrakning => ({
  rundaId: RUNDA,
  bordId: oppet,
  spelId: ID.spel.oppet,
  spelbolagId: ID.bolag.a,
  insats: 10_000,
  ater: 15_000,
  vid: NU,
  key: nyckel(p, 'payout'),
  ...val,
});
const reservera = (p: string, reservationId: string, amount: number, val: { bord?: string; kind?: 'stake' | 'insurance' } = {}): Anrop =>
  (planbok) => planbok.reserve(p, { reservationId, roomId: val.bord ?? oppet, kind: val.kind ?? 'stake', amount });
const forbruka = (p: string, reservationId: string, val: { key?: string; rundaId?: string } = {}): Anrop =>
  (planbok) => planbok.consume(p, { reservationId, key: val.key ?? nyckel(p, 'consume:stake', { identitet: 'ny' }), rundaId: val.rundaId ?? RUNDA });
const debitera = (p: string, amount: number, val: { kind?: 'double' | 'split'; key?: string; rundaId?: string } = {}): Anrop =>
  (planbok) =>
    planbok.debit(p, { amount, kind: val.kind ?? 'double', key: val.key ?? nyckel(p, 'debit', { identitet: 'ny' }), rundaId: val.rundaId ?? RUNDA });
const fyllPa = (p: string, amount = 5_000, key = nyckel(p, 'refill', { identitet: 'ny' })): Anrop =>
  (planbok) => planbok.credit(p, { amount, kind: 'refill', key });
const avrakna = (p: string, val: Partial<Avrakning> = {}): Anrop => (planbok) => planbok.avrakna(p, avrakning(p, val));

/** a1 har 100 000, varav 60 000 är reserverat. a2 har 10 000 reserverat. b1 är blockerad och b2 stängd. */
async function medReservationer(t: TestContext): Promise<Provbas> {
  const bas = await rigga(t);
  await laggInRunda(bas.admin, { bord: oppet, id: RUNDA });
  await medPlanbok(bas.som('spelserver'), { spelare: [a1, a2, b1], bord: [oppet] }, async (planbok) => {
    await reservera(a1, 'a1-insats', 60_000)(planbok);
    await reservera(a2, 'a2-insats', 10_000)(planbok);
    await reservera(b1, 'b1-insats', 10_000)(planbok);
  });
  await bas.admin.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [b1]);
  await bas.admin.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [b2]);
  return bas;
}

test('pengar som inte finns eller redan är lovade', async (t) => {
  const bas = await medReservationer(t);
  await t.test('fall 1: ny reservation över tillgängligt', () =>
    nekas(bas, reservera(a1, 'ny', 40_001), nej(a1, 'insufficient available', 'ny')));
  await t.test('fall 2: höjd reservation över tillgängligt', () =>
    nekas(bas, reservera(a1, 'a1-insats', 100_001), nej(a1, 'insufficient available', 'a1-insats')));
  await t.test('fall 14: dubbla och dela över tillgängligt', async () => {
    await nekas(bas, debitera(a1, 40_001), nej(a1, 'insufficient available'));
    await nekas(bas, debitera(a1, 40_001, { kind: 'split' }), nej(a1, 'insufficient available'));
  });
});

test('blockerade och stängda spelare', async (t) => {
  const bas = await medReservationer(t);
  const inaktiv = (p: string, id: string | null = null): Prov => nej(p, 'player account is inactive', id);
  await t.test('fall 3: reservation av blockerad, också med samma belopp som förut', async () => {
    await nekas(bas, reservera(b1, 'ny', 1), inaktiv(b1, 'ny'));
    await nekas(bas, reservera(b1, 'b1-insats', 10_000), inaktiv(b1, 'b1-insats'));
  });
  await t.test('fall 4: reservation av stängd', () => nekas(bas, reservera(b2, 'ny', 1), inaktiv(b2, 'ny')));
  await t.test('fall 13: förbruka som stängd', () => nekas(bas, forbruka(b2, 'ny'), inaktiv(b2, 'ny')));
  await t.test('fall 15: dubbla och dela som blockerad', async () => {
    await nekas(bas, debitera(b1, 1), inaktiv(b1));
    await nekas(bas, debitera(b1, 1, { kind: 'split' }), inaktiv(b1));
  });
  await t.test('fall 16: dubbla som stängd', () => nekas(bas, debitera(b2, 1), inaktiv(b2)));
  await t.test('fall 17: påfyllning som blockerad', () => nekas(bas, fyllPa(b1), inaktiv(b1)));
  await t.test('fall 18: påfyllning som stängd', () => nekas(bas, fyllPa(b2), inaktiv(b2)));
  await t.test('fall 19: avräkning av stängd, med och utan utbetalning', async () => {
    await nekas(bas, avrakna(b2), inaktiv(b2));
    await nekas(bas, avrakna(b2, { ater: 0 }), inaktiv(b2));
  });
});

test('någon annans reservation', async (t) => {
  const bas = await medReservationer(t);
  const agare = bokfel('RESERVATION_OWNER');
  await t.test('fall 5: en annan spelares, också för att släppa med noll', async () => {
    await nekas(bas, reservera(a2, 'a1-insats', 1), agare);
    await nekas(bas, reservera(a2, 'a1-insats', 0), agare);
  });
  await t.test('fall 6: ett annat bord', () => nekas(bas, reservera(a1, 'a1-insats', 60_000, { bord: pausat }), agare));
  await t.test('fall 7: ett annat slag', () => nekas(bas, reservera(a1, 'a1-insats', 60_000, { kind: 'insurance' }), agare));
  await t.test('fall 8: släppa en annans reservation', () =>
    nekas(bas, (planbok) => planbok.release(a2, { reservationId: 'a1-insats' }), agare));
  await t.test('fall 9: förbruka en reservation som saknas', () => nekas(bas, forbruka(a1, 'finns-inte'), nej(a1, 'no reservation', 'finns-inte')));
  await t.test('fall 10: förbruka en annans reservation', () => nekas(bas, forbruka(a2, 'a1-insats'), nej(a2, 'no reservation', 'a1-insats')));
  await t.test('fall 11: förbruka med nyckel för ett annat bord', () =>
    nekas(bas, forbruka(a1, 'a1-insats', { key: nyckel(a1, 'consume:stake', { bord: pausat }) }), bokfel('RESERVATION_ROOM')));
});

test('fall 12: förbruka när saldot är lägre än det som är lovat', async (t) => {
  const bas = await medReservationer(t);
  await medPlanbok(bas.som('spelserver'), { spelare: [a1], bord: [oppet] }, reservera(a1, 'a1-forsakring', 5_000, { kind: 'insurance' }));
  // Databasens spärr gör det här omöjligt i drift. Den stängs av för att visa att koden ändå svarar utan att falla.
  const sank = async (belopp: number): Promise<void> => {
    await bas.admin.query('ALTER TABLE play.players DISABLE TRIGGER player_guard');
    await bas.admin.query('UPDATE play.players SET balance_minor = $2 WHERE id = $1', [a1, belopp]);
    await bas.admin.query('ALTER TABLE play.players ENABLE TRIGGER player_guard');
  };
  await sank(59_999);
  await nekas(bas, forbruka(a1, 'a1-insats'), nej(a1, 'insufficient balance', 'a1-insats'));
  // Räcker till insatsen men inte till båda reservationerna: spärren hade fällt dragningen.
  await sank(64_999);
  await nekas(bas, forbruka(a1, 'a1-insats'), nej(a1, 'insufficient balance', 'a1-insats'));
});

test('en nyckel eller en runda som redan är använd', async (t) => {
  const bas = await medReservationer(t);
  await laggInRunda(bas.admin, { bord: oppet, id: RUNDA2 });
  await laggInRunda(bas.admin, { bord: pausat, id: '00000000-0000-4000-8000-000000000903' });
  const insats = nyckel(a1, 'consume:stake');
  const dubbling = nyckel(a1, 'debit');
  const pafyllning = nyckel(a1, 'refill');
  await medPlanbok(bas.som('spelserver'), { spelare: [a1, a2], bord: [oppet] }, async (planbok) => {
    await reservera(a1, 'klar', 10_000)(planbok);
    await forbruka(a1, 'klar', { key: insats })(planbok);
    await debitera(a1, 1_000, { key: dubbling })(planbok);
    await fyllPa(a1, 5_000, pafyllning)(planbok);
    await avrakna(a1)(planbok);
    await avrakna(a2, { ater: 0 })(planbok);
  });
  const ateranvand = bokfel('LEDGER_KEY_REUSED');
  await t.test('fall 20: annat belopp', async () => {
    await nekas(bas, debitera(a1, 1_001, { key: dubbling }), ateranvand);
    await nekas(bas, fyllPa(a1, 4_999, pafyllning), ateranvand);
  });
  await t.test('fall 21: annat slag eller annan runda', async () => {
    await nekas(bas, debitera(a1, 1_000, { key: dubbling, kind: 'split' }), ateranvand);
    await nekas(bas, debitera(a1, 1_000, { key: dubbling, rundaId: RUNDA2 }), ateranvand);
    await nekas(bas, forbruka(a1, 'klar', { key: insats, rundaId: RUNDA2 }), ateranvand);
    await nekas(bas, fyllPa(a1, 1_000, dubbling), ateranvand);
    // Utbetalningens nyckel i en ny runda hade annars betalat två gånger med samma nyckel.
    await nekas(bas, avrakna(a1, { rundaId: RUNDA2 }), ateranvand);
  });
  await t.test('fall 22: annan reservation', () => nekas(bas, forbruka(a1, 'a1-insats', { key: insats }), ateranvand));
  await t.test('fall 23: samma runda avräknad med andra tal, eller med en annan nyckel', async () => {
    const krockar = bokfel('AVRAKNING_KROCKAR');
    const annatBord = { bordId: pausat, key: nyckel(a1, 'payout', { bord: pausat }) };
    const andra: Partial<Avrakning>[] = [
      { insats: 10_001 },
      { ater: 15_001 },
      { ater: 0 },
      { spelId: ID.spel.pausat },
      { spelbolagId: ID.bolag.b },
      annatBord,
      { key: nyckel(a1, 'payout', { identitet: 'ny' }) },
      { key: insats },
    ];
    for (const val of andra) await nekas(bas, avrakna(a1, val), krockar);
    // En förlust har ingen rad i ledgern. Där är det bara avräkningen som säger nej.
    await nekas(bas, avrakna(a2, { ater: 1 }), krockar);
    await nekas(bas, avrakna(a2, { ater: 0, insats: 1 }), krockar);
    await nekas(bas, avrakna(a2, { ater: 0, bordId: pausat, key: nyckel(a2, 'payout', { bord: pausat }) }), krockar);
  });
});

test('fall 24: spelaren finns inte', async (t) => {
  const bas = await rigga(t);
  const fore = await bokslut(bas.admin);
  const spelserver = bas.som('spelserver');
  const saknas = bokfel('PLAYER_UNAVAILABLE');
  await transaktion(spelserver, async (tx) => {
    await assert.rejects(taSpelarlas(tx, [a1, OKAND]), saknas);
    const planbok = oppnaPlanbok(tx, { assertPlayer() {}, assertRoom() {}, namnrymd: 'command' });
    const anrop: Anrop[] = [
      reservera(OKAND, 'ny', 1),
      forbruka(OKAND, 'ny'),
      debitera(OKAND, 1),
      fyllPa(OKAND),
      avrakna(OKAND),
      ({ funds }) => funds(OKAND),
      ({ available }) => available(OKAND),
      ({ currency }) => currency(OKAND),
      ({ gen }) => gen(OKAND),
    ];
    for (const gor of anrop) await assert.rejects(gor(planbok), saknas);
    assert.deepEqual(await bokslut(tx), fore);
  });
  await assert.rejects(lasPlanbok(spelserver).funds(OKAND), saknas);
  assert.equal(await hamtaSpelare(spelserver, OKAND), null);
  assert.deepEqual(await bokslut(bas.admin), fore);
});

test('fall 30: saldot skulle passera ett säkert heltal', async (t) => {
  const bas = await rigga(t);
  await laggInRunda(bas.admin, { bord: oppet, id: RUNDA });
  await bas.admin.query('UPDATE play.players SET balance_minor = $2 WHERE id = $1', [a1, MAX - 1]);
  const forStort: Prov = (fel) => fel instanceof RangeError;
  await nekas(bas, fyllPa(a1, 2), forStort);
  await nekas(bas, avrakna(a1, { ater: 2 }), forStort);
  await nekas(bas, avrakna(a1, { ater: MAX }), forStort);
});

test('fall 31: öppen hand för en stängd spelare nekas av databasen', async (t) => {
  const bas = await medReservationer(t);
  const fore = await bokslut(bas.admin);
  const gor = (spelare: string[], lista: string[]) =>
    medPlanbok(bas.som('spelserver'), { spelare, bord: [oppet] }, (planbok) => planbok.syncHands(oppet, lista));
  // Det enda nejet som databasen ger. Transaktionen är då slut, och inget av listan blir kvar.
  await assert.rejects(gor([a1, b2], [a1, b2]), { code: '23514', constraint: 'wallet_hand_guard' });
  assert.deepEqual(await bokslut(bas.admin), fore);
  await assert.rejects(gor([a1], [a1, a2]), UtanforLas);
  assert.deepEqual(await bokslut(bas.admin), fore);
});

// Programfelen ---------------------------------------------------------------------------------------------------
// De ska upptäckas före den första frågan. Den här transaktionen faller på varje fråga.

const UTAN_DATABAS: Tx = {
  lage: 'skriv',
  query: () => Promise.reject(new Error('En fråga ställdes till databasen.')),
};
const provbok = oppnaPlanbok(UTAN_DATABAS, {
  assertPlayer(p) {
    if (p !== a1) throw new UtanforLas(p);
  },
  assertRoom(bordId) {
    if (bordId !== oppet) throw new UtanforLas(bordId);
  },
  namnrymd: 'command',
});

test('fall 25: en spelare utanför låsen', async () => {
  const anrop: Anrop[] = [
    reservera(a2, 'ny', 1),
    ({ release }) => release(a2, { reservationId: 'ny' }),
    forbruka(a2, 'ny'),
    debitera(a2, 1),
    fyllPa(a2),
    avrakna(a2),
    ({ funds }) => funds(a2),
    ({ available }) => available(a2),
    ({ currency }) => currency(a2),
    ({ gen }) => gen(a2),
  ];
  for (const gor of anrop) await assert.rejects(gor(provbok), UtanforLas, String(gor));
});

test('fall 26: ett bord utanför låsen', async () => {
  const key = nyckel(a1, 'effekt', { bord: pausat });
  const anrop: Anrop[] = [
    reservera(a1, 'ny', 1, { bord: pausat }),
    forbruka(a1, 'ny', { key }),
    debitera(a1, 1, { key }),
    fyllPa(a1, 1, key),
    avrakna(a1, { bordId: pausat, key }),
    avrakna(a1, { key }),
    ({ syncHands }) => syncHands(pausat, []),
  ];
  for (const gor of anrop) await assert.rejects(gor(provbok), UtanforLas, String(gor));
});

test('en reservation som läses måste höra till en låst spelare och ett låst bord', async (t) => {
  const bas = await medReservationer(t);
  const las = (spelare: string[], bord: string[]) => medPlanbok(bas.som('spelserver'), { spelare, bord }, ({ reservation }) => reservation('a1-insats'));
  assert.equal((await las([a1], [oppet]))?.amount, 60_000);
  await assert.rejects(las([a2], [oppet]), UtanforLas);
  await assert.rejects(las([a1], [pausat]), UtanforLas);
});

test('fall 27: belopp som inte är hela ören', async () => {
  const aldrig = [-1, 0.5, 100.01, NaN, Infinity, MAX + 1, '100', null] as number[];
  for (const belopp of aldrig) {
    const anrop = [reservera(a1, 'ny', belopp), debitera(a1, belopp), fyllPa(a1, belopp), avrakna(a1, { insats: belopp }), avrakna(a1, { ater: belopp })];
    for (const gor of anrop) await assert.rejects(gor(provbok), TypeError, `${String(belopp)} ${String(gor)}`);
  }
  // Noll släpper en reservation och är en förlust i avräkningen, men är aldrig en dragning eller en påfyllning.
  for (const gor of [debitera(a1, 0), fyllPa(a1, 0)]) await assert.rejects(gor(provbok), TypeError);
});

test('fall 28: en nyckel eller ett id som är fel', async () => {
  const nycklar: [string, string][] = [
    ['trasig', 'consume:stake'],
    ['för lång', nyckel(a1, 'x'.repeat(1_024))],
    ['en annan spelare', nyckel(a2, 'effekt')],
    ['klockans namnrymd', nyckel(a1, 'effekt', { namnrymd: 'tick' })],
    ['bordet är inget id', nyckel(a1, 'effekt', { bord: 'bord-1' })],
  ];
  for (const [namn, key] of nycklar) {
    const anrop = [forbruka(a1, 'ny', { key }), debitera(a1, 1, { key }), fyllPa(a1, 1, key), avrakna(a1, { key })];
    for (const gor of anrop) await assert.rejects(gor(provbok), TypeError, namn);
  }
  // I klockan är det tvärtom: där nekas kommandots nyckel.
  const klocka = oppnaPlanbok(UTAN_DATABAS, { assertPlayer() {}, assertRoom() {}, namnrymd: 'tick' });
  await assert.rejects(avrakna(a1)(klocka), TypeError);
  await assert.rejects(avrakna(a1, { bordId: pausat })(klocka), TypeError);
  // Nyckelns bord och avräkningens bord är samma bord.
  const tvaBord = oppnaPlanbok(UTAN_DATABAS, { assertPlayer() {}, assertRoom() {}, namnrymd: 'command' });
  await assert.rejects(avrakna(a1, { bordId: pausat })(tvaBord), TypeError);

  // Ett id som databasen inte kan tolka hade fällt transaktionen.
  const anrop: Anrop[] = [
    ...['', 'x'.repeat(1_025), null as unknown as string].flatMap((id) => [
      reservera(a1, id, 1),
      forbruka(a1, id),
      ({ release }: Planbok) => release(a1, { reservationId: id }),
      ({ reservation }: Planbok) => reservation(id),
    ]),
    reservera('spelare-1', 'ny', 1),
    reservera(a1, 'ny', 1, { bord: 'bord-1' }),
    forbruka(a1, 'ny', { rundaId: 'runda-1' }),
    debitera(a1, 1, { rundaId: 'runda-1' }),
    avrakna(a1, { rundaId: 'runda-1' }),
    avrakna(a1, { spelId: 'spel-1' }),
    avrakna(a1, { spelbolagId: 'bolag-1' }),
    avrakna(a1, { vid: new Date(NaN) }),
    ({ syncHands }) => syncHands(oppet, ['spelare-1']),
    ({ syncHands }) => syncHands(oppet, null as unknown as string[]),
  ];
  for (const gor of anrop) await assert.rejects(gor(provbok), TypeError, String(gor));
  await assert.rejects(taSpelarlas(UTAN_DATABAS, [a1, 'spelare-1']), TypeError);
  await assert.rejects(hamtaSpelare(UTAN_DATABAS, 'spelare-1'), TypeError);
});

test('fall 29: ett okänt slag, också payout till credit', async () => {
  const anrop: Anrop[] = [
    ...['payout', 'double', 'start_credit', ''].map((kind): Anrop => ({ credit }) => credit(a1, { amount: 1, kind: kind as 'refill', key: nyckel(a1, 'payout') })),
    ...['stake', 'payout', 'refill', undefined].map((kind): Anrop => ({ debit }) =>
      debit(a1, { amount: 1, kind: kind as 'double', key: nyckel(a1, 'debit'), rundaId: RUNDA })),
    ...['double', 'payout'].map((kind): Anrop => reservera(a1, 'ny', 1, { kind: kind as 'stake' })),
  ];
  for (const gor of anrop) await assert.rejects(gor(provbok), TypeError, String(gor));
});
