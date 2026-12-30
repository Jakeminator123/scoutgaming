// Plånboken för spelbordet: saldo, reservation, förbrukning, debitering, påfyllning och öppna händer.
//
// Varje nej prövas här, före den SQL som annars hade fallit. Ett fel i tx.query() fäller hela transaktionen, och då kan
// spelbordet inte gå tillbaka till sin sparpunkt och skriva ett nekat kvitto.
import type { Las, Tx } from '@scout/grund-databas';
import { avrakna } from './avrakning.ts';
import { kravBelopp, kravBeloppEllerNoll } from './belopp.ts';
import { PlanbokFel } from './fel.ts';
import { fingeravtryck, LANGSTA_NYCKEL, tolkaNyckel } from './nyckel.ts';
import { bokfor, kravId, kravLage, lasKonto, nekat, tidigareRorelse } from './spelare.ts';
import type { Planbok, Planbokskrav, Planbokslasning, Reservation } from './typer.ts';

type Laskrav = Pick<Planbokskrav, 'assertPlayer' | 'assertRoom'>;

function kravSlag(varde: unknown, tillatna: readonly string[]): void {
  if (!tillatna.includes(varde as string)) throw new TypeError('Okänt slag av rörelse.');
}

function kravReservationsId(varde: unknown): void {
  if (typeof varde !== 'string' || varde === '' || varde.length > LANGSTA_NYCKEL) throw new TypeError('Ogiltigt id för reservationen.');
}

const annanAgare = (): PlanbokFel =>
  new PlanbokFel('RESERVATION_OWNER', 'Reservationen hör till en annan spelare, ett annat bord eller ett annat slag.');

/** Prövar id:t och sedan låset, i den ordningen och före varje fråga. */
const lasprov = ({ assertPlayer, assertRoom }: Laskrav) => ({
  spelare(p: string): void {
    kravId(p, 'spelaren');
    assertPlayer(p);
  },
  bord(bordId: string): void {
    kravId(bordId, 'bordet');
    assertRoom(bordId);
  },
});

function lasning(las: Las, krav: Laskrav): Planbokslasning {
  const last = lasprov(krav);
  const konto = async (p: string) => {
    last.spelare(p);
    return lasKonto(las, p);
  };
  return {
    // Beloppet och valutan ur samma läsning.
    async funds(p) {
      const { tillgangligt, valuta } = await konto(p);
      return { available: tillgangligt, currency: valuta };
    },
    available: async (p) => (await konto(p)).tillgangligt,
    currency: async (p) => (await konto(p)).valuta,
    gen: async (p) => (await konto(p)).gen,
    async reservation(id) {
      kravReservationsId(id);
      const { rows } = await las.query<Reservation>(
        `SELECT r.player_id AS "playerId", r.table_id AS "roomId", r.kind, r.amount_minor AS amount, r.generation::text AS gen
         FROM play.wallet_reservations r WHERE r.reservation_id = $1`,
        [id],
      );
      const [rad] = rows;
      if (!rad) return null;
      last.spelare(rad.playerId);
      last.bord(rad.roomId);
      return rad;
    },
  };
}

/** Bara läsning, utan krav på lås. */
export const lasPlanbok = (las: Las): Planbokslasning => lasning(las, { assertPlayer() {}, assertRoom() {} });

/** Anroparen äger transaktionen, låsen och sparpunkterna. */
export function oppnaPlanbok(tx: Tx, krav: Planbokskrav): Planbok {
  const las = lasning(tx, krav);
  const last = lasprov(krav);

  /** Bordet i nyckeln. Det måste vara låst. */
  function bordUr(key: string, p: string): string {
    const { bordId } = tolkaNyckel(key, { spelarId: p, namnrymd: krav.namnrymd });
    last.bord(bordId);
    return bordId;
  }

  const taBort = (reservationId: string): Promise<unknown> =>
    tx.query('DELETE FROM play.wallet_reservations WHERE reservation_id = $1', [reservationId]);

  return {
    ...las,

    async reserve(p, { reservationId, roomId, kind, amount }) {
      last.spelare(p);
      last.bord(roomId);
      kravSlag(kind, ['stake', 'insurance']);
      const nytt = kravBeloppEllerNoll(amount);
      const nu = await las.reservation(reservationId);
      if (nu && (nu.playerId !== p || nu.roomId !== roomId || nu.kind !== kind)) throw annanAgare();
      if (nytt === 0) {
        if (nu) await taBort(reservationId);
        return;
      }
      const konto = await lasKonto(tx, p);
      kravLage(konto, { reservationId });
      if (nytt - (nu?.amount ?? 0) > konto.tillgangligt) throw nekat(konto, 'insufficient available', reservationId);
      if (nu?.amount === nytt) return;
      // Två satser i stället för ON CONFLICT: hinner en annan spelare före med samma id ska det falla, inte skriva över.
      if (nu) {
        await tx.query('UPDATE play.wallet_reservations SET amount_minor = $2 WHERE reservation_id = $1', [reservationId, nytt]);
      } else {
        await tx.query(
          'INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ($1, $2, $3, $4, $5)',
          [reservationId, p, roomId, kind, nytt],
        );
      }
    },

    async release(p, { reservationId }) {
      last.spelare(p);
      const nu = await las.reservation(reservationId);
      if (!nu) return;
      if (nu.playerId !== p) throw annanAgare();
      await taBort(reservationId);
    },

    async consume(p, { reservationId, key, rundaId }) {
      last.spelare(p);
      const bordId = bordUr(key, p);
      kravReservationsId(reservationId);
      kravId(rundaId, 'rundan');
      const avtryck = fingeravtryck(['consume', p, reservationId, rundaId]);
      // En omspelning behöver ingen reservation: den första gången tog bort den.
      const gjord = await tidigareRorelse(tx, key, avtryck);
      if (gjord) return gjord;
      const konto = await lasKonto(tx, p);
      kravLage(konto, { reservationId, lovat: true });
      const nu = await las.reservation(reservationId);
      if (!nu || nu.playerId !== p) throw nekat(konto, 'no reservation', reservationId);
      if (nu.roomId !== bordId) throw new PlanbokFel('RESERVATION_ROOM', 'Reservationen hör till ett annat bord.');
      // Reservationen är redan avdragen. Under noll räcker saldot inte till den och de andra reservationerna.
      if (konto.tillgangligt < 0) throw nekat(konto, 'insufficient balance', reservationId);
      // Bort före dragningen. Databasens spärr vaktar då resten av reservationerna.
      await taBort(reservationId);
      const ledgerId = await bokfor(tx, konto, { slag: nu.kind, andring: -nu.amount, bordId, rundaId, key, avtryck });
      return { ledgerId, amount: nu.amount };
    },

    async debit(p, { amount, kind, key, rundaId }) {
      last.spelare(p);
      const bordId = bordUr(key, p);
      const belopp = kravBelopp(amount);
      kravSlag(kind, ['double', 'split']);
      kravId(rundaId, 'rundan');
      const avtryck = fingeravtryck(['debit', p, kind, belopp, rundaId]);
      const gjord = await tidigareRorelse(tx, key, avtryck);
      if (gjord) return { ledgerId: gjord.ledgerId };
      const konto = await lasKonto(tx, p);
      kravLage(konto);
      if (belopp > konto.tillgangligt) throw nekat(konto, 'insufficient available');
      return { ledgerId: await bokfor(tx, konto, { slag: kind, andring: -belopp, bordId, rundaId, key, avtryck }) };
    },

    async credit(p, { amount, kind, key }) {
      last.spelare(p);
      const bordId = bordUr(key, p);
      const belopp = kravBelopp(amount);
      kravSlag(kind, ['refill']);
      const avtryck = fingeravtryck(['credit', p, kind, belopp, null]);
      const gjord = await tidigareRorelse(tx, key, avtryck);
      if (gjord) return { ledgerId: gjord.ledgerId };
      const konto = await lasKonto(tx, p);
      kravLage(konto);
      return { ledgerId: await bokfor(tx, konto, { slag: kind, andring: belopp, bordId, rundaId: null, key, avtryck }) };
    },

    async avrakna(p, i) {
      last.spelare(p);
      last.bord(i.bordId);
      if (bordUr(i.key, p) !== i.bordId) throw new TypeError('Nyckeln gäller ett annat bord än avräkningen.');
      return avrakna(tx, p, i);
    },

    async syncHands(roomId, playerIds) {
      last.bord(roomId);
      if (!Array.isArray(playerIds)) throw new TypeError('Händernas spelare är ingen lista.');
      for (const p of playerIds) kravId(p, 'spelaren');
      const { rows } = await tx.query<{ id: string }>('SELECT h.player_id AS id FROM play.wallet_hands h WHERE h.table_id = $1', [roomId]);
      const fore = new Set(rows.map(({ id }) => id));
      const efter = new Set(playerIds);
      const bort = [...fore].filter((p) => !efter.has(p));
      const nya = [...efter].filter((p) => !fore.has(p));
      // Hela ändringen prövas före första skrivningen. En hand som är oförändrad behöver inget lås.
      for (const p of [...bort, ...nya]) last.spelare(p);
      if (bort.length > 0) {
        await tx.query('DELETE FROM play.wallet_hands WHERE table_id = $1 AND player_id = ANY($2::uuid[])', [roomId, bort]);
      }
      if (nya.length > 0) {
        await tx.query('INSERT INTO play.wallet_hands (table_id, player_id) SELECT $1::uuid, unnest($2::uuid[])', [roomId, nya]);
      }
    },
  };
}
