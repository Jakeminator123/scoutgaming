// Den spelade handen mot spelarens historik: två händer genom webben, kanalen och spelservern, och sedan det som sidan
// Historik läser. Rundorna ska vara kvittots och plånbokens, och summan av dem det som saldot har ändrats.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { transaktion, type Tx } from '@scout/grund-databas';
import { provaSida, skapaApp, type SpelarAktor } from '@scout/grund-konton';
import type { Spelarhistorik, Spelarrunda } from '@scout/grund-planbok/rapport';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { type Anslutning, BORDET, type Kedja, nyKedja, platsen, PUBLIK, SALDO, type Webblasare } from './kedja.ts';

// Webben är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till.
type Historiken = {
  spelare: { namn: string; saldo: number | null; valuta: string | null };
  summor: Spelarhistorik | null;
  rundor: readonly Spelarrunda[];
  namn: ReadonlyMap<string, string>;
};
type Bild = { summor: unknown; rader: readonly { spel: string; utfall: string | null }[]; fler: boolean };
type Sidan = {
  lasHistoriken(tx: Tx, aktor: SpelarAktor): Promise<Historiken>;
  visaHistoriken(h: Historiken, sprak: 'sv' | 'en'): Bild;
};
const { lasHistoriken, visaHistoriken } = (await import(
  pathToFileURL(join(import.meta.dirname, '../../ytor/webb/app/historik/historiken.ts')).href
)) as Sidan;

const [SPELARENS, MEDSPELARENS] = [2, 4];
const VAG = '/historik';

/** Sidans läsning, med webbens roll, spelarens egen kaka och kedjans klocka, som inloggningarna gäller efter. */
function sidan(k: Kedja): (vem: Webblasare) => Promise<Historiken> {
  const pool = k.bas.som('webb');
  const app = skapaApp({
    ursprung: PUBLIK, pool: async () => pool, mejl: null, lankvag: '/valj', sidor: [{ vag: '/valj', sok: ['t'] }, { vag: VAG, sok: [] }],
    klientadress: () => null, klocka: () => new Date(k.klocka.nu()),
  });
  return async ({ kaka }) => {
    const utfall = await provaSida(app, { yta: 'player' }, { huvuden: new Headers({ cookie: kaka }), vag: VAG }, lasHistoriken);
    return 'data' in utfall ? utfall.data : assert.fail(`Sidan sa ${utfall.nej}`);
  };
}

type Rabord = { game: { shoe: { cards: object[] } } };
/** Lägger korten överst i skon, i den ordning de dras, som i delat-bord.test.ts. */
async function laggSko({ bas }: Kedja, kort: readonly string[]): Promise<void> {
  await transaktion(bas.admin, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: Rabord }>('SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [BORDET]);
    const overst = kort.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-overst.length, overst.length, ...overst.toReversed());
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  });
}

type Bokfort = { saldo: number; avrakningar: { rundaId: string; insats: number; ater: number; vid: Date }[]; rorelser: Record<string, number> };
/** Det plånboken har skrivit om spelaren: saldot, varje avräkning och rörelserna per runda, utan startkrediten. */
async function bokfort({ bas }: Kedja, kontoId: string): Promise<Bokfort> {
  const { rows: [spelaren] } = await bas.admin.query<{ saldo: number }>('SELECT balance_minor::int AS saldo FROM play.players WHERE id = $1', [kontoId]);
  const { rows: avrakningar } = await bas.admin.query<Bokfort['avrakningar'][number]>(
    `SELECT round_id AS "rundaId", staked_minor::int AS insats, returned_minor::int AS ater, settled_at AS vid
     FROM play.settlements WHERE player_id = $1 ORDER BY settled_at DESC`, [kontoId],
  );
  const { rows: rorelser } = await bas.admin.query<{ runda: string; summa: number }>(
    `SELECT round_id AS runda, sum(amount_minor)::int AS summa FROM play.ledger
     WHERE player_id = $1 AND kind <> 'start_credit' GROUP BY round_id`, [kontoId],
  );
  return { saldo: spelaren!.saldo, avrakningar, rorelser: Object.fromEntries(rorelser.map(({ runda, summa }) => [runda, summa])) };
}

type Val = { chip: number; kort: readonly string[]; drag: 'stand' | 'double' };
type Slut = { given: Bordslage; pagar: Historiken; slut: Bordslage; kvitto: NonNullable<Bordslage['me']['lastSettlement']> };
/** En hel hand för den ena spelaren. pagar är historiken när korten är givna och insatsen är dragen. */
async function spelaHanden(
  k: Kedja, vem: Webblasare, lyssnaren: Anslutning, windowId: string, { chip, kort, drag }: Val, las: () => Promise<Historiken>,
): Promise<Slut> {
  await vem.skicka('bet', { windowId, seat: SPELARENS, field: 'main', chip });
  await laggSko(k, kort);
  const { result } = await vem.skicka('ready', { windowId });
  assert.ok(result.op === 'ready' && result.started, 'den som inte har satsat håller inte upp rundan');
  const { snapshot: given } = await lyssnaren.ram(({ snapshot }) => snapshot.phase === 'round' && snapshot.roundId === result.roundId);
  const pagar = await las();
  const { roundId, turnSeq, round, plan } = given;
  k.klocka.till(plan!.turnAt);
  const spelad = await vem.skicka('act', { roundId, turnSeq, box: SPELARENS, handIndex: round!.active, action: drag });
  k.klocka.till(spelad.snapshot.plan!.endAt);
  const { snapshot: slut } = await lyssnaren.ram(({ snapshot }) => snapshot.phase === 'settled' && snapshot.roundId === roundId);
  return { given, pagar, slut, kvitto: slut.me.lastSettlement! };
}

test('en vunnen och en förlorad hand står i historiken som i kvittot och plånboken, och den som inte satsade har ingen', async (t) => {
  const k = await nyKedja(t);
  const [spelaren, medspelaren] = [await k.webblasare('a1'), await k.webblasare('a2')];
  const las = sidan(k);
  const lyssnaren = await spelaren.lyssna();
  await medspelaren.lyssna();
  await spelaren.skicka('join', platsen(SPELARENS));
  const { snapshot: { windowId } } = await medspelaren.skicka('join', platsen(MEDSPELARENS));

  // Dealern får 7 och 9 och drar 2: 18. Först står spelaren på 19 och vinner.
  const vunnen = await spelaHanden(k, spelaren, lyssnaren, windowId, { chip: 1_000, kort: ['10♠', '7♣', '9♦', '9♥', '2♣'], drag: 'stand' }, () => las(spelaren));
  // Insatsen är dragen, men handen är inte avgjord.
  assert.deepEqual([vunnen.pagar.spelare.saldo, vunnen.pagar.rundor, vunnen.pagar.summor?.rundor], [SALDO - 1_000, [], 0]);

  // Sedan dubblar spelaren 11, får 13 och förlorar båda insatserna.
  const nasta = await spelaren.skicka('next', { roundId: vunnen.kvitto.roundId });
  const forlorad = await spelaHanden(
    k, spelaren, lyssnaren, nasta.snapshot.windowId, { chip: 2_500, kort: ['6♠', '7♣', '5♦', '9♥', '2♠', '2♣'], drag: 'double' }, () => las(spelaren),
  );
  assert.deepEqual(forlorad.pagar.rundor.map(({ rundaId }) => rundaId), [vunnen.kvitto.roundId], 'den pågående handen står inte i historiken');

  const [h, bocker] = [await las(spelaren), await bokfort(k, spelaren.kontoId)];
  // Egen uträkning. Senast först.
  const [ID_FORLORAD, ID_VUNNEN] = [forlorad.given.roundId!, vunnen.given.roundId!];
  const vantat = [{ rundaId: ID_FORLORAD, insats: 5_000, ater: 0 }, { rundaId: ID_VUNNEN, insats: 1_000, ater: 2_000 }];
  const baraPengar = (rader: readonly { rundaId: string; insats: number; ater: number }[]) => rader.map(({ rundaId, insats, ater }) => ({ rundaId, insats, ater }));
  assert.deepEqual(baraPengar(h.rundor), vantat);
  assert.deepEqual(h.rundor.map(({ netto, spelId, valuta }) => [netto, spelId, valuta]), [[-5_000, ID.spel.oppet, 'SEK'], [1_000, ID.spel.oppet, 'SEK']]);
  assert.deepEqual([...h.namn], [[ID.spel.oppet, 'Spel A1']]);

  // Bordets kvitto och plånbokens rader säger samma sak om varje runda, med samma tid.
  assert.deepEqual(baraPengar([forlorad, vunnen].map(({ kvitto }) => ({ ...kvitto, rundaId: kvitto.roundId }))), vantat);
  assert.deepEqual(baraPengar(bocker.avrakningar), vantat);
  assert.deepEqual(h.rundor.map(({ vid }) => vid), bocker.avrakningar.map(({ vid }) => vid));
  assert.deepEqual(bocker.rorelser, { [ID_FORLORAD]: -5_000, [ID_VUNNEN]: 1_000 });

  // Summan av raderna är summorna överst, och det som saldot har ändrats, i sidan, vid bordet och i plånboken.
  const { senaste, ...summor } = h.summor!;
  assert.deepEqual(summor, { valuta: 'SEK', rundor: 2, vunna: 1, forlorade: 1, insats: 6_000, ater: 2_000, netto: -4_000 });
  assert.deepEqual(senaste, { insats: 5_000, ater: 0, netto: -5_000, utfall: 'loss', vid: h.rundor[0]!.vid });
  const netto = h.rundor.reduce((summa, runda) => summa + runda.netto, 0);
  assert.deepEqual([h.spelare.saldo, forlorad.slut.me.available, bocker.saldo], [SALDO + netto, SALDO + netto, SALDO + netto]);
  assert.equal(h.spelare.valuta, 'SEK');

  // Så visar sidan dem.
  const bild = visaHistoriken(h, 'sv');
  assert.deepEqual(bild.rader.map(({ spel, utfall }) => [spel, utfall]), [['Spel A1', 'forlust'], ['Spel A1', 'vinst']]);
  assert.equal(bild.fler, false);

  // Medspelaren satt med hela tiden utan att satsa.
  const tom = await las(medspelaren);
  assert.deepEqual([tom.spelare.saldo, tom.rundor, tom.summor], [
    SALDO, [], { valuta: 'SEK', rundor: 0, vunna: 0, forlorade: 0, insats: 0, ater: 0, netto: 0, senaste: null },
  ]);
  assert.deepEqual(visaHistoriken(tom, 'sv').rader, []);
});
