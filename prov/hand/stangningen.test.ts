// Chefen pausar, stänger eller tar bort medan en hand är given, genom hela kedjan: ändringen går som chefens rutter gör den, i
// en transaktion som rollen webb, och bordet går vidare av klockan. Det är det som frågan före knappen lovar: draget nekas,
// handen avgörs en gång, och inga pengar blir kvar på bordet. Ett öppet fönster prövas i spel/blackjack/prov.
// Visa att provet faller: ta bort spelets eller bolagets läge ur provaSpelartilltrade i grund/bolag, eller låt klockan i
// koordinatorn vänta med en given hand tills spelet är öppet.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { hittaBolag, sattBolagslage, type ScoutAktor } from '@scout/grund-bolag';
import { transaktion, type Tx } from '@scout/grund-databas';
import { lasOmAktor } from '@scout/grund-konton';
import { sattSpelarstatus } from '@scout/grund-planbok/konto';
import { provaBolagsborttagning, provaBorttagning, sattLage, taBortBolagMedSpel, taBortSpel } from '@scout/grund-publicering';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { BORDET, type Kedja, laggSko, nyKedja, platsen, SALDO, tills, type Webblasare } from './kedja.ts';

const PLATS = 2;
const SPELET = { operatorId: ID.bolag.a, gameId: ID.spel.oppet };
const STANGT = [403, 'spelet_stangt'];

type Bocker = { saldo: number; summa: number; reserverat: number[]; hander: number; rorelser: [string, number][]; avrakningar: [string, number, number][] };
/** Allt som plånboken har om spelaren. summa är hela bokföringen, och hander är de som håller kontot. */
async function bockerna({ bas }: Kedja, spelarId: string): Promise<Bocker> {
  const { rows: [rad] } = await bas.admin.query<Bocker>(
    `SELECT p.balance_minor::int AS saldo,
       (SELECT sum(amount_minor)::int FROM play.ledger WHERE player_id = p.id) AS summa,
       (SELECT coalesce(json_agg(amount_minor), '[]') FROM play.wallet_reservations WHERE player_id = p.id) AS reserverat,
       (SELECT count(*)::int FROM play.wallet_hands WHERE player_id = p.id) AS hander,
       (SELECT coalesce(json_agg(json_build_array(kind, amount_minor) ORDER BY id), '[]') FROM play.ledger
          WHERE player_id = p.id AND round_id IS NOT NULL) AS rorelser,
       (SELECT coalesce(json_agg(json_build_array(round_id, staked_minor, returned_minor) ORDER BY settled_at), '[]') FROM play.settlements
          WHERE player_id = p.id) AS avrakningar
     FROM play.players p WHERE p.id = $1`, [spelarId],
  );
  return rad!;
}
/** Allt är avgjort: saldot är bokföringens, och hela är spelarens att använda. */
const klara = (saldo: number, rorelser: Bocker['rorelser'], avrakningar: Bocker['avrakningar']): Bocker =>
  ({ saldo, summa: saldo, reserverat: [], hander: 0, rorelser, avrakningar });

type Radlage = {
  phase: 'bets' | 'round' | 'settled'; roundPhase: string | null; roundId: string | null; deadline: number | null; actionDeadline: number | null;
  plan: { endAt: number } | null;
};
/** Bordet som det är sparat: ingen släpps in för att titta på ett stängt spel. */
async function raden({ bas }: Kedja): Promise<Radlage & { version: number }> {
  const { rows: [rad] } = await bas.admin.query<{ state: Radlage; version: number }>('SELECT state, version::int FROM play.tables WHERE id = $1', [BORDET]);
  return { ...rad!.state, version: rad!.version };
}
/** Ingen trycker: klockan stannar på handen, spelar dealerns och avräknar. */
async function latKlockanSpela(k: Kedja, roundId: string): Promise<void> {
  for (;;) {
    const { phase, roundPhase, plan, actionDeadline, version, roundId: nu } = await raden(k);
    assert.equal(nu, roundId, 'samma runda hela vägen');
    if (phase === 'settled') return;
    k.klocka.till((roundPhase === 'settled' ? plan!.endAt : actionDeadline)!);
    await tills(async () => (await raden(k)).version > version, 'bordets nästa steg');
  }
}

const kod = async (svar: Promise<{ status: number; json: () => unknown }>): Promise<unknown[]> => {
  const { status, json } = await svar;
  return [status, (json() as { kod: unknown }).kod];
};

type Chefen = { aktor: ScoutAktor; gor<T>(arbete: (tx: Tx) => Promise<T>): Promise<T> };
/** Varje knapp är en egen transaktion som rollen webb, som i rutterna. */
async function logganIn(k: Kedja): Promise<Chefen> {
  const { aktor } = await provaktor(k.bas, 'scout');
  if (aktor.slag !== 'scout') assert.fail('fel konto');
  const webb = k.bas.som('webb');
  return { aktor, gor: (arbete) => transaktion(webb, arbete) };
}

type Given = { given: Bordslage; draget: Readonly<Record<string, unknown>> };
/** Insatsen, korten och Klar. Ger läget när korten är givna, och draget som spelaren tänker göra. */
async function geHanden(vem: Webblasare, k: Kedja, { windowId, chip, kort }: { windowId: string; chip: number; kort: readonly string[] }): Promise<Given> {
  await vem.skicka('bet', { windowId, seat: PLATS, field: 'main', chip });
  await laggSko(k, kort);
  const { result, snapshot: given } = await vem.skicka('ready', { windowId });
  assert.ok(result.op === 'ready' && result.started, 'rundan började inte');
  return { given, draget: { roundId: given.roundId, turnSeq: given.turnSeq, box: PLATS, handIndex: given.round!.active, action: 'double' } };
}
async function sattSig(k: Kedja, vem: Provperson): Promise<{ vem: Webblasare; windowId: string }> {
  const webblasare = await k.webblasare(vem);
  const { snapshot: { windowId } } = await webblasare.skicka('join', platsen(PLATS));
  return { vem: webblasare, windowId };
}

test('en paus och en stängning mitt i en given hand: draget nekas, handen avgörs en gång, och efter Öppna går det att satsa', async (t) => {
  const k = await nyKedja(t);
  const chefen = await logganIn(k);
  const { vem: ett, windowId } = await sattSig(k, 'a1');
  const hennes = await ett.lyssna();
  const spelet = async (lage: 'live' | 'paused', expectedRevision: number): Promise<void> => {
    const fore = await bockerna(k, ett.kontoId);
    await chefen.gor((tx) => sattLage(tx, chefen.aktor, { ...SPELET, lage, expectedRevision, requestId: randomUUID() }));
    assert.deepEqual(await bockerna(k, ett.kontoId), fore, `${lage} rör inga pengar`);
  };
  const bolaget = async (lage: 'active' | 'suspended', expectedRevision: number): Promise<void> => {
    const fore = await bockerna(k, ett.kontoId);
    await chefen.gor((tx) => sattBolagslage(tx, chefen.aktor, { operatorId: ID.bolag.a, lage, expectedRevision, requestId: randomUUID() }));
    assert.deepEqual(await bockerna(k, ett.kontoId), fore, `${lage} rör inga pengar`);
  };

  // Hon har 19, och dealern får 7, 9 och 2: 18.
  const { given, draget } = await geHanden(ett, k, { windowId, chip: 1_000, kort: ['10♠', '7♣', '9♦', '9♥', '2♣'] });
  await spelet('paused', 1);
  assert.deepEqual(await kod(ett.fraga('act', draget)), STANGT);
  await latKlockanSpela(k, given.roundId!);
  assert.deepEqual(await hennes.stangd, { kod: 1008, skal: 'spelet_stangt' });
  const forsta = klara(SALDO + 1_000, [['stake', -1_000], ['payout', 2_000]], [[given.roundId!, 1_000, 2_000]]);
  assert.deepEqual(await bockerna(k, ett.kontoId), forsta, 'handen är avgjord en gång');
  assert.deepEqual(await kod(ett.fraga('next', { roundId: given.roundId })), STANGT);

  // Öppnat igen: klockan ger nästa fönster, och hon satsar i det. Den här gången stängs hela bolaget mitt i handen.
  await spelet('live', 2);
  k.klocka.till(k.klocka.nu() + 10_000);
  await tills(async () => (await raden(k)).phase === 'bets', 'ett nytt fönster');
  const igen = await ett.lyssna();
  const { snapshot: nasta } = await igen.ram(({ snapshot }) => snapshot.phase === 'bets');
  // Hon har 11 och får en tia när hon dubblar: 21. Dealern stannar på 17.
  const andra = await geHanden(ett, k, { windowId: nasta.windowId, chip: 500, kort: ['6♠', '7♣', '5♦', '10♥', '10♦'] });
  await bolaget('suspended', 1);
  assert.deepEqual(await kod(ett.fraga('act', andra.draget)), STANGT);
  assert.deepEqual((await bockerna(k, ett.kontoId)).rorelser, [...forsta.rorelser, ['stake', -500]], 'draget drog inget');

  // Öppnas bolaget medan handen är given är det samma hand, och draget som nekades gäller nu.
  await bolaget('active', 2);
  k.klocka.till(andra.given.plan!.turnAt);
  await ett.skicka('act', andra.draget);
  await latKlockanSpela(k, andra.given.roundId!);
  const bada = klara(
    SALDO + 2_000,
    [...forsta.rorelser, ['stake', -500], ['double', -500], ['payout', 2_000]],
    [...forsta.avrakningar, [andra.given.roundId!, 1_000, 2_000]],
  );
  assert.deepEqual(await bockerna(k, ett.kontoId), bada);
  k.klocka.till(k.klocka.nu() + 10_000);
  await tills(async () => (await raden(k)).phase === 'bets', 'ett nytt fönster');
});

type Borttagning = { vad: string; taBort(chefen: Chefen): Promise<void> };
const BORTTAGNINGAR: readonly Borttagning[] = [
  {
    vad: 'spelet',
    taBort: async ({ aktor, gor }) => {
      const { namn, paverkar, kvitto } = await gor((tx) => provaBorttagning(tx, aktor, SPELET));
      assert.deepEqual(paverkar, ['oppet']);
      await gor((tx) => taBortSpel(tx, aktor, { ...SPELET, namn, kvitto, requestId: randomUUID() }));
    },
  },
  {
    // Stängt, och bolagets egna spelare avslutade: då säger rutten inte nej.
    vad: 'bolaget',
    taBort: async ({ aktor, gor }) => {
      const operatorId = ID.bolag.a;
      await gor((tx) => sattBolagslage(tx, aktor, { operatorId, lage: 'suspended', expectedRevision: 1, requestId: randomUUID() }));
      for (const spelarId of [ID.spelare.a1, ID.spelare.a2]) {
        await gor(async (tx) => {
          await lasOmAktor(tx, aktor);
          await sattSpelarstatus(tx, { spelarId, status: 'closed', aktorId: aktor.kontoId, skal: 'Provet' });
        });
      }
      const { namn, kvitto } = await gor((tx) => provaBolagsborttagning(tx, aktor, operatorId));
      await gor((tx) => taBortBolagMedSpel(tx, aktor, { operatorId, namn, kvitto, requestId: randomUUID() }));
      assert.equal((await gor((tx) => hittaBolag(tx, { id: operatorId })))?.lage, 'removed');
    },
  },
];

for (const { vad, taBort } of BORTTAGNINGAR) {
  test(`${vad} tas bort när en av Scouts spelare har en given hand: draget nekas, handen avgörs en gång och hela saldot är hennes`, async (t) => {
    const k = await nyKedja(t);
    const chefen = await logganIn(k);
    const { vem, windowId } = await sattSig(k, 'scout1');
    const { given, draget } = await geHanden(vem, k, { windowId, chip: 1_000, kort: ['10♠', '7♣', '9♦', '9♥', '2♣'] });
    const mitt = await bockerna(k, vem.kontoId);
    assert.deepEqual([mitt.saldo, mitt.hander], [SALDO - 1_000, 1]);

    await taBort(chefen);
    assert.deepEqual(await bockerna(k, vem.kontoId), mitt, 'borttagningen rör inga pengar');
    assert.deepEqual(await kod(vem.fraga('act', draget)), STANGT);
    await latKlockanSpela(k, given.roundId!);
    const efter = klara(SALDO + 1_000, [['stake', -1_000], ['payout', 2_000]], [[given.roundId!, 1_000, 2_000]]);
    assert.deepEqual(await bockerna(k, vem.kontoId), efter);
    assert.deepEqual(await kod(vem.fraga('join', platsen(PLATS))), STANGT);

    // Ingenting håller kontot kvar vid bordet: det går att stänga, och det gör plånboken bara utan insats och hand.
    const { andrad } = await chefen.gor(async (tx) => {
      await lasOmAktor(tx, chefen.aktor);
      return sattSpelarstatus(tx, { spelarId: vem.kontoId, status: 'closed', aktorId: chefen.aktor.kontoId, skal: 'Provet' });
    });
    assert.equal(andrad, true);
    assert.deepEqual(await bockerna(k, vem.kontoId), efter);
  });
}
