// En spärr medan spelaren har pengar på bordet, genom hela kedjan: spärren går som chefens rutt gör den, i en transaktion som
// rollen webb, och bordet går vidare av klockan. Det är det som frågan före spärren lovar. Regeln för varje lås och läge prövas
// i grund/planbok, och ett kommando som väntar på spärren i tjanster/spelserver.
// Visa att provet faller: ta bort lovat ur kravLage i avrakna eller i consume, i grund/planbok.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { lasOmAktor } from '@scout/grund-konton';
import { sattSpelarstatus, type Spelarstatus } from '@scout/grund-planbok/konto';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { type Anslutning, type Kedja, laggSko, nyKedja, platsen, SALDO } from './kedja.ts';

const PLATS = 2;

type Bocker = {
  lage: string; saldo: number; summa: number; reserverat: number[]; rorelser: [string, number][]; avrakningar: [string, number, number][];
};
/** Allt som plånboken har om spelaren. summa är hela bokföringen med startkrediten, och ska alltid vara saldot. */
async function bockerna({ bas }: Kedja, spelarId: string): Promise<Bocker> {
  const { rows: [rad] } = await bas.admin.query<Bocker>(
    `SELECT p.status AS lage, p.balance_minor::int AS saldo,
       (SELECT sum(amount_minor)::int FROM play.ledger WHERE player_id = p.id) AS summa,
       (SELECT coalesce(json_agg(amount_minor), '[]') FROM play.wallet_reservations WHERE player_id = p.id) AS reserverat,
       (SELECT coalesce(json_agg(json_build_array(kind, amount_minor) ORDER BY id), '[]') FROM play.ledger
          WHERE player_id = p.id AND round_id IS NOT NULL) AS rorelser,
       (SELECT coalesce(json_agg(json_build_array(round_id, staked_minor, returned_minor) ORDER BY settled_at), '[]') FROM play.settlements
          WHERE player_id = p.id) AS avrakningar
     FROM play.players p WHERE p.id = $1`, [spelarId],
  );
  return rad!;
}

/** Ingen trycker: klockan stänger fönstret, stannar på handen och avräknar. Ger läget där rundan är avgjord. */
async function latKlockanSpela(k: Kedja, tittaren: Anslutning): Promise<Bordslage> {
  for (;;) {
    const { phase, round, plan, deadline, actionDeadline, version } = tittaren.ramar.at(-1)!.snapshot;
    const nasta = phase === 'bets' ? deadline : round!.phase === 'dealer' ? plan!.endAt : actionDeadline;
    assert.ok(nasta, 'bordet väntar på något som har en tid');
    k.klocka.till(nasta);
    const { snapshot } = await tittaren.ram((ram) => ram.snapshot.version > version);
    if (snapshot.phase === 'settled') return snapshot;
  }
}

test('en spärrad spelares insats och hand gäller: klockan avgör dem en gång, och efter Öppna går det att satsa igen', async (t) => {
  const k = await nyKedja(t);
  const [ett, tittaren, { aktor: chefen }] = [await k.webblasare('a1'), await (await k.webblasare('a2')).lyssna(), await provaktor(k.bas, 'scout')];
  const webb = k.bas.som('webb');
  const satt = async (status: Spelarstatus): Promise<void> => {
    const fore = await bockerna(k, ett.kontoId);
    const { andrad } = await transaktion(webb, async (tx) => {
      await lasOmAktor(tx, chefen);
      return sattSpelarstatus(tx, { spelarId: ett.kontoId, status, aktorId: chefen.kontoId, skal: 'Provet' });
    });
    assert.equal(andrad, true, status);
    assert.deepEqual(await bockerna(k, ett.kontoId), { ...fore, lage: status }, `${status} rör inga pengar`);
  };
  const kod = async (svar: Promise<{ status: number; json: () => unknown }>): Promise<unknown[]> => {
    const { status, json } = await svar;
    return [status, (json() as { kod: unknown }).kod];
  };

  // Handen är given när spelaren spärras. Hon har 19, och dealern får 7, 9 och 2: 18.
  const hennes = await ett.lyssna();
  const { snapshot: { windowId } } = await ett.skicka('join', platsen(PLATS));
  await ett.skicka('bet', { windowId, seat: PLATS, field: 'main', chip: 1_000 });
  await laggSko(k, ['10♠', '7♣', '9♦', '9♥', '2♣']);
  const { result } = await ett.skicka('ready', { windowId });
  assert.ok(result.op === 'ready' && result.started, 'den som bara tittar håller inte upp rundan');
  const { snapshot: given } = await tittaren.ram(({ snapshot }) => snapshot.phase === 'round');
  const roundId = given.roundId!;
  await satt('blocked');

  // Hon är ute: varken draget eller en ny inloggning går, och anslutningen stängs så snart bordet ändras.
  const draget = { roundId, turnSeq: given.turnSeq, box: PLATS, handIndex: given.round!.active, action: 'double' };
  assert.deepEqual(await kod(ett.fraga('act', draget)), [401, 'ej_inloggad']);
  await assert.rejects(k.webblasare('a1'), { message: 'a1 kunde inte logga in: ej_inloggad' });
  const slut = await latKlockanSpela(k, tittaren);
  assert.equal(slut.roundId, roundId);
  assert.deepEqual(await hennes.stangd, { kod: 1008, skal: 'utloggad' });

  const vunnen: Bocker = {
    lage: 'blocked', saldo: SALDO + 1_000, summa: SALDO + 1_000, reserverat: [],
    rorelser: [['stake', -1_000], ['payout', 2_000]], avrakningar: [[roundId, 1_000, 2_000]],
  };
  assert.deepEqual(await bockerna(k, ett.kontoId), vunnen, 'handen är avgjord en gång');

  // Nästa fönster öppnas av klockan. Hennes gamla inloggning kan inte satsa i det, inte heller när kontot är öppet igen.
  k.klocka.till(slut.serverNow + 10_000);
  const { snapshot: nasta } = await tittaren.ram(({ snapshot }) => snapshot.phase === 'bets' && snapshot.version > slut.version);
  const insats = { windowId: nasta.windowId, seat: PLATS, field: 'main', chip: 500 };
  assert.deepEqual(await kod(ett.fraga('bet', insats)), [401, 'ej_inloggad']);
  await satt('active');
  assert.deepEqual(await kod(ett.fraga('bet', insats)), [401, 'ej_inloggad']);
  assert.deepEqual(await bockerna(k, ett.kontoId), { ...vunnen, lage: 'active' });

  const igen = await k.webblasare('a1');
  await igen.skicka('bet', insats);
  assert.deepEqual((await bockerna(k, ett.kontoId)).reserverat, [500]);

  // Nu spärras hon när insatsen ligger och inga kort är givna. Den gäller också: fönstret stängs och rundan spelas.
  await laggSko(k, ['10♠', '7♣', '7♦', '9♥', '2♣']);
  await tittaren.ram(({ snapshot }) => snapshot.windowId === nasta.windowId && snapshot.bets[PLATS]!.main === 500);
  await satt('blocked');
  const { roundId: andra } = await latKlockanSpela(k, tittaren);
  assert.deepEqual(await bockerna(k, ett.kontoId), {
    lage: 'blocked', saldo: SALDO + 500, summa: SALDO + 500, reserverat: [],
    rorelser: [...vunnen.rorelser, ['stake', -500]], avrakningar: [...vunnen.avrakningar, [andra, 500, 0]],
  });
});
