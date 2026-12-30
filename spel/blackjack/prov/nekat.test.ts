// Bordets nej, ett prov per kod, och felen som inte är ett nej. Ett nekat kommando lämnar lagret exakt som det var.
//
// Ett fel i en runda som redan är dragen är aldrig ett nej: allt rullas tillbaka, bordet syns i hälsan och nästa försök betalar
// en gång. Sparades händelsen som avvisad kom den aldrig tillbaka, och ingen fick betalt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type Planbok, PlanbokFel } from '@scout/grund-planbok/regler';
import type { Bordslager, Klockenhet, Koordinator } from '@scout/grund-spelbord/portar';
import { provversion } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Valor } from '../kontrakt/lage.ts';
import { skapaKoordinator } from '../spelbord/koordinator.ts';
import { BORD, type Bordsval, kommandoId, korningen, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
const ANNAT_BORD = '00000000-0000-4000-8000-000000000999';

/** Allt som är sparat, och det som ligger utanför bordets rader: pausen och när spelaren senast syntes. */
const allt = async (bord: Provbord): Promise<unknown> => ({
  ...(await bord.helaLagret()),
  ovrigt: await Promise.all(Object.values(SPELARE).map(async (p) => [await bord.lager.read.pausedUntil(p), await bord.lager.read.presence(BORD, p)])),
});

/** Spelarna sätter sig, satsar tio marker på varje plats och blir klara. Korten kommer i den ordning de dras. */
async function runda(bord: Provbord, platser: readonly (readonly [string, number])[], kort: readonly Valor[]): Promise<void> {
  const spelare = [...new Set(platser.map(([vem]) => vem))];
  for (const vem of spelare) await bord.anslut(vem, platser.flatMap(([p, plats]) => (p === vem ? [plats] : [])));
  for (const [vem, plats] of platser) await bord.satsa(vem, plats, 1000);
  bord.laggSko(kort);
  for (const vem of spelare) await bord.klar(vem);
  assert.equal((await bord.lage()).phase, 'round');
}
/** Två platser delas från höger: 4, 3, dealern, 4, 3, dealerns dolda. */
const VANLIGA: readonly Valor[] = ['10', '10', '9', '9', '8', '10'];
const DEALERNS_ESS: readonly Valor[] = ['10', '10', 'A', '9', '8', '9'];
const tillTuren = async (bord: Provbord): Promise<void> => bord.tidigast((await bord.lage()).plan!.turnAt);
/** Kommandot för handen som är i tur, med det som provet ändrar. */
async function drag(bord: Provbord, vem: string, andrat: Record<string, unknown> = {}) {
  const { roundId, turnSeq, round } = await bord.lage(vem);
  const { active, hands } = round!;
  return bord.skicka(vem, 'act', { roundId, turnSeq, box: hands[active]!.box, handIndex: active, action: 'stand', ...andrat });
}

// Ett prov per kod ------------------------------------------------------------------------------------------------

type Fall = {
  kod: string; nar: string; val?: Bordsval;
  /** Ordnar bordet och ger kommandot som ska nekas. */
  ordna: (bord: Provbord) => Promise<() => Promise<unknown>>;
};
const enVid = async (bord: Provbord): Promise<void> => void (await bord.anslut(ett, [3]));
const enIRundan = (bord: Provbord, kort: readonly Valor[] = ['10', '9', '9', '10']): Promise<void> => runda(bord, [[ett, 3]], kort);
const tvaIRundan = (bord: Provbord, kort = VANLIGA): Promise<void> => runda(bord, [[ett, 3], [tva, 4]], kort);
const medSaldo = (saldo: number): Bordsval => ({ spelare: [{ id: ett, saldo }, { id: tva, saldo: 100_000 }, { id: SPELARE.tre, saldo: 0 }, { id: SPELARE.fyra, saldo: 0 }] });
const iEuro = { spelare: Object.values(SPELARE).map((id) => ({ id, saldo: 100_000, valuta: id === tva ? 'EUR' : 'SEK' })) } satisfies Bordsval;

let slapper = true;
const FALL: readonly Fall[] = [
  { kod: 'ACTOR_REQUIRED', nar: 'den som skickar är ingen spelare', ordna: async (bord) => { await enVid(bord); return () => bord.skicka('system', 'refill'); } },
  { kod: 'INVALID_ROOM', nar: 'bordets id är ogiltigt', ordna: async (bord) => () => bord.koordinator.command({ actorId: ett }, { roomId: 'bord:1', commandId: kommandoId(1), op: 'join' }) },
  { kod: 'REQUEST_ID_REQUIRED', nar: 'kommandot saknar ett giltigt id', ordna: async (bord) => { await enVid(bord); return () => bord.skicka(ett, 'refill', {}, { commandId: '' }); } },
  { kod: 'UNKNOWN_COMMAND', nar: 'kommandot inte finns', ordna: async (bord) => { await enVid(bord); return () => bord.skicka(ett, 'constructor' as never); } },
  {
    kod: 'AUTHORITY_REJECTED', nar: 'behörigheten svarar annat än true, också för ett kommando som redan är gjort',
    val: { behorig: async () => slapper || ('ja' as unknown as boolean) },
    ordna: async (bord) => {
      slapper = true;
      await enVid(bord);
      await bord.skicka(ett, 'refill', {}, { commandId: kommandoId(900) });
      slapper = false;
      return async () => {
        await nekas(bord.skicka(ett, 'refill', {}, { commandId: kommandoId(900) }), 'AUTHORITY_REJECTED');
        await bord.skicka(ett, 'refill');
      };
    },
  },
  {
    kod: 'REQUEST_REUSED', nar: 'samma id kommer med en annan insats',
    ordna: async (bord) => {
      await enVid(bord);
      const falt = { windowId: (await bord.lage()).windowId, seat: 3, field: 'main' };
      await bord.skicka(ett, 'bet', { ...falt, chip: 500 }, { commandId: kommandoId(900) });
      return () => bord.skicka(ett, 'bet', { ...falt, chip: 1000 }, { commandId: kommandoId(900) });
    },
  },
  { kod: 'PAUSED', nar: 'spelaren har en paus', ordna: async (bord) => { await enVid(bord); await bord.skicka(ett, 'pause'); return () => bord.satsa(ett, 3, 1000); } },
  {
    kod: 'PAUSED', nar: 'en pausad spelare vill dubbla sin hand',
    ordna: async (bord) => { await enIRundan(bord, ['5', '9', '6', '10']); await bord.skicka(ett, 'pause'); await tillTuren(bord); return () => drag(bord, ett, { action: 'double' }); },
  },
  { kod: 'NO_ROOM', nar: 'ingen har öppnat bordet', ordna: async (bord) => () => bord.skicka(ett, 'refill') },
  { kod: 'WRONG_CURRENCY', nar: 'den första vid bordet har en annan valuta än spelet', val: iEuro, ordna: async (bord) => () => bord.anslut(tva, [3]) },
  { kod: 'WRONG_CURRENCY', nar: 'bordet är öppnat av en annan spelare', val: iEuro, ordna: async (bord) => { await enVid(bord); return () => bord.anslut(tva, [4]); } },
  {
    kod: 'LEAVING', nar: 'spelaren har lämnat mitt i handen och vill sitta kvar eller dubbla',
    ordna: async (bord) => {
      await enIRundan(bord, ['5', '9', '6', '10']);
      await bord.skicka(ett, 'leave', { memberGen: 1 });
      await tillTuren(bord);
      return async () => { await nekas(bord.anslut(ett, [3]), 'LEAVING'); await drag(bord, ett, { action: 'double' }); };
    },
  },
  {
    kod: 'STALE_COMMAND', nar: 'medlemskapet eller platsen har ändrats',
    ordna: async (bord) => {
      await enVid(bord);
      return async () => {
        await nekas(bord.skicka(ett, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 1 } }), 'STALE_COMMAND');
        await nekas(bord.skicka(tva, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } }), 'STALE_COMMAND');
        await bord.skicka(ett, 'leave', { memberGen: 0 });
      };
    },
  },
  {
    kod: 'STALE_COMMAND', nar: 'insatsen eller klar gäller ett annat fönster',
    ordna: async (bord) => {
      await enVid(bord);
      await bord.satsa(ett, 3, 1000);
      return async () => {
        await nekas(bord.skicka(ett, 'bet', { windowId: ANNAT_BORD, seat: 3, field: 'main', chip: 1000 }), 'STALE_COMMAND');
        await bord.skicka(ett, 'ready', { windowId: ANNAT_BORD });
      };
    },
  },
  {
    kod: 'STALE_COMMAND', nar: 'draget gäller en annan runda, en annan tur eller en annan hand',
    ordna: async (bord) => {
      await enIRundan(bord);
      await tillTuren(bord);
      return async () => {
        for (const fel of [{ roundId: ANNAT_BORD }, { turnSeq: 99 }, { handIndex: 1 }, { box: 2 }]) await nekas(drag(bord, ett, fel), 'STALE_COMMAND');
        await drag(bord, ett, { turnSeq: '1' });
      };
    },
  },
  {
    kod: 'STALE_COMMAND', nar: 'försäkringen gäller en annan runda eller ett annat skede',
    ordna: async (bord) => {
      await enIRundan(bord, ['10', 'A', '9', '9']);
      await tillTuren(bord);
      const { roundId } = await bord.lage();
      return async () => {
        await nekas(bord.skicka(ett, 'insurance', { roundId, phase: 'decisions', take: true }), 'STALE_COMMAND');
        await bord.skicka(ett, 'insurance', { roundId: ANNAT_BORD, phase: 'insurance', take: true });
      };
    },
  },
  {
    kod: 'STALE_COMMAND', nar: 'nästa fönster begärs för en annan runda',
    ordna: async (bord) => { await enIRundan(bord); await bord.spelaKlart(); return () => bord.skicka(ett, 'next', { roundId: ANNAT_BORD }); },
  },
  {
    kod: 'INVALID_SEATS', nar: 'platserna är inga, för många, dubbla eller finns inte',
    ordna: async (bord) => {
      await enVid(bord);
      const sitt = (seats: unknown): Promise<unknown> => bord.skicka(ett, 'join', { memberGen: 1, seats, seatGens: {} });
      return async () => {
        for (const seats of [[], [7], [-1], [1.5], ['3'], [3, 3], [0, 1, 2, 3, 4, 5, 6, 0], '3', { length: 1 }, null]) await nekas(sitt(seats), 'INVALID_SEATS');
        await sitt(undefined);
      };
    },
  },
  { kod: 'SEAT_TAKEN', nar: 'platsen har en annan spelares insats', ordna: async (bord) => { await enVid(bord); await bord.satsa(ett, 3, 1000); return () => bord.anslut(tva, [3]); } },
  { kod: 'CLEAR_FIRST', nar: 'platsen som lämnas har en insats', ordna: async (bord) => { await enVid(bord); await bord.satsa(ett, 3, 1000); return () => bord.anslut(ett, [2]); } },
  { kod: 'NOT_SEATED', nar: 'den som inte sitter vill bli klar', ordna: async (bord) => { await enVid(bord); await bord.satsa(ett, 3, 1000); return () => bord.klar(tva); } },
  { kod: 'NOT_SEATED', nar: 'den som inte sitter vill satsa eller fylla på', ordna: async (bord) => { await enVid(bord); return async () => { await nekas(bord.satsa(tva, 4, 1000), 'NOT_SEATED'); await bord.skicka(tva, 'refill'); }; } },
  { kod: 'REFILL_REFUSED', nar: 'kontot är spärrat', ordna: async (bord) => { await enVid(bord); bord.kontroll.sattStatus(ett, 'blocked'); return () => bord.skicka(ett, 'refill'); } },
  { kod: 'BETTING_CLOSED', nar: 'rundan har börjat', ordna: async (bord) => { await enIRundan(bord); return () => bord.satsa(ett, 3, 1000); } },
  {
    kod: 'BETTING_CLOSED', nar: 'fönstrets tid är slut',
    ordna: async (bord) => { await enVid(bord); await bord.satsa(ett, 3, 1000); bord.tidigast((await bord.lage()).deadline); return async () => { await nekas(bord.satsa(ett, 3, 1000), 'BETTING_CLOSED'); await bord.klar(ett); }; },
  },
  {
    kod: 'READY', nar: 'spelaren redan är klar',
    ordna: async (bord) => { await enVid(bord); await bord.anslut(tva, [4]); await bord.satsa(ett, 3, 1000); await bord.satsa(tva, 4, 1000); await bord.klar(ett); return () => bord.satsa(ett, 3, 1000); },
  },
  {
    kod: 'NOT_YOUR_BOX', nar: 'insatsen läggs på en annans plats, utanför bordet eller på ett fält som inte finns',
    ordna: async (bord) => {
      await enVid(bord);
      await bord.anslut(tva, [4]);
      await bord.satsa(tva, 4, 1000);
      const { windowId } = await bord.lage();
      return async () => {
        for (const [seat, field] of [[4, 'main'], [7, 'main'], [-1, 'main'], ['3', 'main'], [3, 'constructor'], [3, undefined]]) {
          await nekas(bord.skicka(ett, 'bet', { windowId, seat, field, chip: 1000 }), 'NOT_YOUR_BOX');
        }
        await bord.satsa(ett, 5, 1000, { field: 'pp' });
      };
    },
  },
  {
    kod: 'INVALID_CHIP', nar: 'markern inte finns vid bordet',
    ordna: async (bord) => {
      await enVid(bord);
      const { windowId } = await bord.lage();
      return async () => {
        for (const chip of [300, 501, -500, 0, 500.5, '500', null, undefined, Number.NaN, [500]]) {
          await nekas(bord.skicka(ett, 'bet', { windowId, seat: 3, field: 'main', chip }), 'INVALID_CHIP');
        }
        await bord.skicka(ett, 'allSeats', { windowId, chip: -500 });
      };
    },
  },
  {
    kod: 'NO_BETS', nar: 'en sidoinsats eller klar saknar huvudinsats, också när en annan spelare har satsat',
    ordna: async (bord) => {
      await enVid(bord);
      await bord.anslut(tva, [4]);
      await bord.satsa(tva, 4, 1000);
      return async () => { await nekas(bord.satsa(ett, 3, 500, { field: 'tp' }), 'NO_BETS'); await bord.klar(ett); };
    },
  },
  { kod: 'NO_REPEAT', nar: 'det inte finns någon insats att upprepa', ordna: async (bord) => { await enVid(bord); const { windowId } = await bord.lage(); return () => bord.skicka(ett, 'repeat', { windowId }); } },
  {
    kod: 'LIMITS', nar: 'insatsen blir under minst eller över mest, på en plats eller alla',
    val: { bord: [{ id: BORD, versioner: [provversion({ granser: { ...provversion().granser, maxMinor: 1500, sidoMaxMinor: 500 } })] }] },
    ordna: async (bord) => {
      await enVid(bord);
      await nekas(bord.satsa(ett, 3, 100), 'LIMITS');
      await bord.satsa(ett, 3, 1000);
      await bord.satsa(ett, 3, 500, { field: 'pp' });
      const { windowId } = await bord.lage();
      return async () => {
        await nekas(bord.satsa(ett, 3, 1000), 'LIMITS');
        await nekas(bord.satsa(ett, 3, 100, { field: 'pp' }), 'LIMITS');
        await nekas(bord.satsa(ett, 3, 1000, { field: 'tp' }), 'LIMITS');
        await nekas(bord.skicka(ett, 'doubleBets', { windowId }), 'LIMITS');
        await bord.skicka(ett, 'allSeats', { windowId, chip: 1000 });
      };
    },
  },
  {
    kod: 'INSUFFICIENT_BALANCE', nar: 'insatsen är större än det som är ledigt', val: medSaldo(1500),
    ordna: async (bord) => { await enVid(bord); await bord.satsa(ett, 3, 1000); return async () => { await nekas(bord.satsa(ett, 2, 1000), 'INSUFFICIENT_BALANCE'); await bord.satsa(ett, 3, 1000, { field: 'pp' }); }; },
  },
  {
    kod: 'INSUFFICIENT_BALANCE', nar: 'saldot inte räcker till en dubbling eller en delning', val: medSaldo(1999),
    ordna: async (bord) => { await enIRundan(bord, ['8', '9', '8', '10']); await tillTuren(bord); return async () => { await nekas(bord.gor(ett, 'double'), 'INSUFFICIENT_BALANCE'); await bord.gor(ett, 'split'); }; },
  },
  {
    kod: 'INSUFFICIENT_BALANCE', nar: 'kontot spärrades under rundan och spelaren vill dubbla',
    ordna: async (bord) => { await enIRundan(bord, ['5', '9', '6', '10']); bord.kontroll.sattStatus(ett, 'blocked'); await tillTuren(bord); return () => bord.gor(ett, 'double'); },
  },
  {
    kod: 'INSUFFICIENT_BALANCE', nar: 'saldot inte räcker till försäkringen', val: medSaldo(1499),
    ordna: async (bord) => { await tvaIRundan(bord, DEALERNS_ESS); await tillTuren(bord); return () => bord.forsakra(ett, true); },
  },
  {
    kod: 'NOT_YOUR_TURN', nar: 'korten delas än, eller en annan spelare är i tur',
    ordna: async (bord) => { await tvaIRundan(bord); await nekas(drag(bord, tva), 'NOT_YOUR_TURN'); await tillTuren(bord); return () => drag(bord, ett); },
  },
  {
    kod: 'DEADLINE_PASSED', nar: 'tiden för draget är slut',
    ordna: async (bord) => { await enIRundan(bord); bord.tidigast((await bord.lage()).actionDeadline); return () => drag(bord, ett); },
  },
  {
    kod: 'DEADLINE_PASSED', nar: 'tiden för försäkringen är slut',
    ordna: async (bord) => { await enIRundan(bord, ['10', 'A', '9', '9']); bord.tidigast((await bord.lage()).actionDeadline); return () => bord.forsakra(ett, true); },
  },
  {
    kod: 'INSURANCE_UNAVAILABLE', nar: 'ingen försäkring erbjuds, den redan är besvarad eller svaret inte är ja eller nej',
    ordna: async (bord) => {
      await tvaIRundan(bord, DEALERNS_ESS);
      await nekas(bord.skicka(ett, 'insurance', { roundId: (await bord.lage()).roundId, phase: 'insurance', take: true }), 'INSURANCE_UNAVAILABLE');
      await tillTuren(bord);
      await bord.forsakra(ett, true);
      const { roundId } = await bord.lage();
      return async () => {
        await nekas(bord.forsakra(ett, false), 'INSURANCE_UNAVAILABLE');
        await nekas(bord.skicka(SPELARE.tre, 'insurance', { roundId, phase: 'insurance', take: false }), 'NOT_SEATED');
        await bord.skicka(tva, 'insurance', { roundId, phase: 'insurance', take: 'ja' });
      };
    },
  },
  {
    kod: 'INSURANCE_NOT_FUNDED', nar: 'en annan spelares lovade försäkring inte går att dra',
    ordna: async (bord) => {
      await tvaIRundan(bord, DEALERNS_ESS);
      await tillTuren(bord);
      await bord.forsakra(ett, true);
      bord.kontroll.mutateReservations((rader) => rader.clear());
      return () => bord.forsakra(tva, false);
    },
  },
  { kod: 'ROUND_IN_PROGRESS', nar: 'rundan pågår eller resultatet visas', ordna: async (bord) => { await enIRundan(bord); return () => bord.nasta(ett); } },
];

test('varje kod i koordinatorn har ett prov, och de är 29', () => {
  const kalla = readFileSync(new URL('../spelbord/koordinator.ts', import.meta.url), 'utf8');
  const iKoden = new Set([...kalla.matchAll(/\bneka\('([A-Z_]+)'/g)].map(([, kod]) => kod!));
  assert.deepEqual([...iKoden].sort(), [...new Set(FALL.map(({ kod }) => kod))].sort());
  assert.equal(iKoden.size, 29);
});

for (const { kod, nar, val, ordna } of FALL) {
  test(`${kod}: ${nar}`, async () => {
    const bord = nyttBord(val);
    const skicka = await ordna(bord);
    const fore = await allt(bord);
    await nekas(skicka(), kod);
    assert.deepEqual(await allt(bord), fore);
  });
}

test('ett id som blev nekat går att använda igen, och insatsen läggs då en gång', async () => {
  const bord = nyttBord(medSaldo(500));
  await enVid(bord);
  const falt = { windowId: (await bord.lage()).windowId, seat: 3, field: 'main', chip: 1000 };
  const skicka = () => bord.skicka(ett, 'bet', falt, { commandId: kommandoId(900) });
  await nekas(skicka(), 'INSUFFICIENT_BALANCE');
  bord.kontroll.fund(ett, 1000);
  assert.equal((await skicka()).replay, false);
  assert.equal((await skicka()).replay, true);
  assert.deepEqual(bord.kontroll.reservations().map(({ playerId, amount }) => [playerId, amount]), [[ett, 1000]]);
});

// Plånbokens och kärnans fel --------------------------------------------------------------------------------------

test('i ett kommando blir kärnans och bokföringens nej bordets nej med samma kod, och inget sparas', async () => {
  const bord = nyttBord();
  await enIRundan(bord);
  await tillTuren(bord);
  const iRundan = await allt(bord);
  await assert.rejects(bord.gor(ett, 'split'), { name: 'TableError', code: 'ILLEGAL_ACTION' });
  await nekas(drag(bord, ett, { action: 'surrender' }), 'ILLEGAL_ACTION');
  assert.deepEqual(await allt(bord), iRundan);

  const annat = nyttBord();
  await enVid(annat);
  await annat.satsa(ett, 3, 1000);
  annat.kontroll.mutateReservations((rader) => rader.forEach((rad) => { rad.kind = 'insurance'; }));
  const fore = await allt(annat);
  await assert.rejects(annat.satsa(ett, 3, 1000), { name: 'TableError', code: 'RESERVATION_OWNER' });
  assert.deepEqual(await allt(annat), fore);
});

/** Lagret som det är, men ett av plånbokens anrop från klockan faller en gång när provet ber om det. */
function fallande(bord: Provbord) {
  let vantar: { port: 'consume' | 'avrakna'; forbi: number } | null = null;
  const enhet = (tx: Klockenhet): Klockenhet => ({
    ...tx,
    wallet: new Proxy(tx.wallet, {
      get(planbok, port: keyof Planbok) {
        if (port !== vantar?.port || vantar.forbi-- > 0) return planbok[port];
        vantar = null;
        return () => Promise.reject(new PlanbokFel('LEDGER_KEY_REUSED', 'Provets fel.'));
      },
    }),
  });
  const runLocked = ((plan, slag, gor) =>
    slag === 'klocka' ? bord.lager.runLocked(plan, slag, (tx) => gor(enhet(tx) as never)) : bord.lager.runLocked(plan, slag, gor as never)
  ) as Bordslager['runLocked'];
  return {
    lager: { ...bord.lager, runLocked },
    fall(port: 'consume' | 'avrakna', forbi = 0): void {
      vantar = { port, forbi };
    },
    get vantar(): boolean {
      return vantar !== null;
    },
  };
}

const rorelser = (bord: Provbord, slag: string): (readonly [string, number])[] =>
  bord.kontroll.ledger().filter((rad) => rad.slag === slag).map(({ spelarId, belopp }) => [spelarId, belopp] as const).sort();
const saldon = (bord: Provbord): number[] => [ett, tva].map((p) => bord.kontroll.balance(p));

test('window.close: en insats utan täckning väntar, inget dras, och rundan börjar en gång när saldot är tillbaka', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(tva, 4, 1000);
  bord.kontroll.uncoveredDebit(tva, 99_500);
  await bord.klar(ett);
  assert.deepEqual((await bord.klar(tva)).result, { op: 'ready', started: false, waitingOn: tva, version: (await bord.lage()).version });
  const fore = await allt(bord);
  bord.tidigast((await bord.lage()).deadline);

  const [blockerad, ...fler] = await bord.tomKlockan();
  assert.deepEqual([blockerad?.outcome, fler], ['blocked', []]);
  const efter = await allt(bord) as Record<string, unknown>;
  const { kedja: _a, klockrader: _b, ...ovrigt } = efter;
  const { kedja: _c, klockrader: _d, ...innan } = fore as Record<string, unknown>;
  assert.deepEqual(ovrigt, innan, 'bara händelsens egen rad och dess utfall är sparade');
  assert.deepEqual(bord.kontroll.ticks().map(({ outcome, result }) => [outcome, result]), [['blocked', { waitingOn: tva }]]);
  assert.deepEqual(await bord.tomKlockan(), [], 'inget har ändrats, så inget prövas igen');

  bord.kontroll.fund(tva, 99_500);
  assert.deepEqual((await bord.tomKlockan()).map(({ outcome }) => outcome), ['applied']);
  assert.deepEqual(rorelser(bord, 'stake'), [[ett, -1000], [tva, -1000]].sort());
  assert.equal(bord.kontroll.rundor().length, 1);
});

test('window.close: bokföringens fel avvisar starten, inget är draget och spelaren får tillbaka sin insats', async () => {
  const bord = nyttBord();
  await enVid(bord);
  await bord.satsa(ett, 3, 1000);
  const provat = fallande(bord);
  const koordinator: Koordinator = skapaKoordinator({ store: provat.lager, clock: () => bord.tid, random: deterministicRandom('avvisad') });
  bord.tidigast((await bord.lage()).deadline);
  provat.fall('consume');
  const [handelse] = await koordinator.dueTicks(bord.tid, {});
  const svar = await koordinator.tick(handelse!);
  assert.deepEqual([svar.outcome, 'result' in svar && svar.result], ['rejected', { code: 'LEDGER_KEY_REUSED' }]);
  assert.deepEqual([bord.kontroll.ledger(), bord.kontroll.rundor(), saldon(bord)], [[], [], [100_000, 100_000]]);
  assert.equal((await bord.lage()).phase, 'bets');
  await bord.skicka(ett, 'clear', { windowId: (await bord.lage()).windowId });
  assert.deepEqual(bord.kontroll.reservations(), []);
});

/** Båda vinner mot 17. Mot dealerns blackjack får bara den som försäkrade sig tillbaka det han drog. */
const BADA_VINNER: readonly Valor[] = ['10', '10', '9', '10', '9', '8'];
const DEALERN_BLACKJACK: readonly Valor[] = ['10', '10', 'A', '9', '8', 'K'];
const vantarPaForsakring = async (bord: Provbord): Promise<void> => {
  await tvaIRundan(bord, DEALERN_BLACKJACK);
  await tillTuren(bord);
  await bord.forsakra(ett, true);
  bord.tidigast((await bord.lage()).actionDeadline);
};

test('insurance.timeout: en försäkring utan täckning väntar och dras sedan en gång', async () => {
  const bord = nyttBord();
  await vantarPaForsakring(bord);
  bord.kontroll.uncoveredDebit(ett, 98_800);
  assert.deepEqual((await bord.tomKlockan()).map(({ outcome }) => outcome), ['blocked']);
  assert.deepEqual([rorelser(bord, 'insurance'), (await bord.lage()).round?.phase], [[], 'insurance']);
  assert.deepEqual(await bord.tomKlockan(), []);
  bord.kontroll.fund(ett, 98_800);
  assert.deepEqual((await bord.tomKlockan()).map(({ outcome }) => outcome), ['applied']);
  await bord.spelaKlart();
  assert.deepEqual(rorelser(bord, 'insurance'), [[ett, -500]]);
  assert.deepEqual(rorelser(bord, 'payout'), [[ett, 1500]]);
  assert.deepEqual(saldon(bord), [100_000, 99_000]);
});

/** Kärnan nekar varje steg tills provet har lagat läget. */
const skada = (bord: Provbord, contract: string): void =>
  bord.kontroll.mutateRoom(BORD, (rad) => { (rad as unknown as { game: { contract: string } }).game.contract = contract; });

const tillAvrakningen = async (bord: Provbord): Promise<void> => {
  await tvaIRundan(bord, BADA_VINNER);
  await bord.gor(tva, 'stand');
  await bord.gor(ett, 'stand');
  bord.tidigast((await bord.lage()).plan!.endAt);
};
const tillAutomatiken = async (bord: Provbord): Promise<void> => {
  await tvaIRundan(bord, BADA_VINNER);
  bord.tidigast((await bord.lage()).actionDeadline);
};
type Dragenfall = { handelse: string; fel: 'plånbokens' | 'kärnans'; fram: (bord: Provbord) => Promise<void>; port?: 'consume' | 'avrakna'; forbi?: number; saldon: number[]; ut: [string, number][] };
const DRAGNA: readonly Dragenfall[] = [
  // Den första spelaren är redan betald när den andra faller. Också det rullas tillbaka.
  { handelse: 'round.settle', fel: 'plånbokens', fram: tillAvrakningen, port: 'avrakna', forbi: 1, saldon: [101_000, 101_000], ut: [[ett, 2000], [tva, 2000]] },
  { handelse: 'round.settle', fel: 'kärnans', fram: tillAvrakningen, saldon: [101_000, 101_000], ut: [[ett, 2000], [tva, 2000]] },
  { handelse: 'turn.autostand', fel: 'kärnans', fram: tillAutomatiken, saldon: [101_000, 101_000], ut: [[ett, 2000], [tva, 2000]] },
  { handelse: 'insurance.timeout', fel: 'plånbokens', fram: vantarPaForsakring, port: 'consume', saldon: [100_000, 99_000], ut: [[ett, 1500]] },
  { handelse: 'insurance.timeout', fel: 'kärnans', fram: vantarPaForsakring, saldon: [100_000, 99_000], ut: [[ett, 1500]] },
];
for (const { handelse, fel, fram, port, forbi, saldon: vantade, ut } of DRAGNA) {
  test(`${handelse}: ${fel} fel sparar inget, bordet syns i hälsan och nästa försök betalar en gång`, async (t) => {
    const bord = nyttBord();
    await fram(bord);
    const provat = fallande(bord);
    const korning = await korningen(t, bord, provat.lager);
    assert.deepEqual((await bord.koordinator.dueTicks(bord.tid, {})).map(({ kind }) => kind), [handelse]);
    if (port) provat.fall(port, forbi);
    else skada(bord, 'trasig/1');
    const fore = await allt(bord);
    await korning.pumpa();
    assert.equal(provat.vantar, false, 'felet kom aldrig fram');
    assert.deepEqual(await allt(bord), fore);
    assert.deepEqual([korning.bordshalsa(BORD)?.fel, korning.halsa().failed], [1, false]);

    if (!port) skada(bord, 'blackjack-core/1');
    bord.tid = korning.bordshalsa(BORD)!.nastaForsok;
    await korning.pumpa();
    assert.equal(korning.bordshalsa(BORD), null);
    await bord.spelaKlart();
    assert.deepEqual(rorelser(bord, 'payout'), [...ut].sort());
    assert.deepEqual(saldon(bord), vantade);
    assert.deepEqual(bord.kontroll.settlements().map(({ spelarId }) => spelarId).sort(), [ett, tva].sort());
    assert.deepEqual(bord.kontroll.rundor().map(({ avgjord }) => avgjord !== null), [true]);
  });
}
