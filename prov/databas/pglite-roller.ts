// Pooler ovanpå PGlites enda session. Varje pool kör som sin roll, så PostgreSQL prövar själv varje rättighet.
//
// Sessionen lånas ut till en i taget, i tur och ordning. Transaktioner går därför efter varandra, aldrig om varandra.
// Kod som håller en klient och väntar på en till skulle hänga. Den väntan faller efter vantaMs i stället.
// Det här bevisar rättigheter och ägande, inte inloggning, lösenord, TLS, lås mellan klienter eller anslutningstak.
import type { PGlite } from '@electric-sql/pglite';
import type { Databaspool, Klient, Rad, Svar } from '@scout/grund-databas';
import { TOLKAR, tillDatabasen } from './tolkar.ts';

export interface Rollpooler {
  /** null är superanvändaren: bara för att ordna data och läsa facit. */
  som(roll: string | null): Databaspool;
  stang(): Promise<void>;
}

const citera = (namn: string): string => `"${namn.replaceAll('"', '""')}"`;

interface Resultat {
  rows: unknown[];
  rowCount?: number | null;
  command?: string;
}
const forma = ({ rows, rowCount, command }: Resultat): Svar =>
  ({ rows: rows as Rad[], rowCount: rowCount ?? null, command: command ?? '' });

export async function skapaRollpooler(db: PGlite, vantaMs = 5_000): Promise<Rollpooler> {
  // RESET SESSION AUTHORIZATION går inte tillbaka till PGlites superanvändare, så namnet behövs.
  const [forst] = (await db.query<{ namn: string }>('SELECT session_user AS namn')).rows;
  const superanvandare = forst?.namn ?? 'postgres';
  let ko: Promise<void> = Promise.resolve();
  let stangd = false;

  async function kor(sql: string, varden?: readonly unknown[]): Promise<Svar> {
    if (stangd) throw new Error('PGlite är stängd.');
    if (varden?.length) return forma(await db.query(sql, tillDatabasen(varden), TOLKAR));
    // Som i pg: utan värden får texten ha flera satser, och då blir svaret en lista.
    const svar = (await db.exec(sql, TOLKAR)).map(forma);
    return svar.length === 1 ? svar[0]! : (svar as unknown as Svar);
  }

  function lana(): Promise<() => void> {
    const las = Promise.withResolvers<void>();
    const fore = ko;
    ko = fore.then(() => las.promise);
    return new Promise((klar, fel) => {
      let uppgiven = false;
      const vakt = setTimeout(() => {
        uppgiven = true;
        fel(new Error('PGlite har en enda session, och den är upptagen. En klient inuti en annan skulle hänga.'));
      }, vantaMs);
      void fore.then(() => {
        clearTimeout(vakt);
        if (uppgiven) las.resolve();
        else klar(las.resolve);
      });
    });
  }

  /** En riktig pool hade lämnat en öppen transaktion till nästa. Här hålls proven isär. */
  async function lamna(slapp: () => void): Promise<void> {
    try {
      if (!stangd && db.isInTransaction()) await db.exec('ROLLBACK');
    } finally {
      slapp();
    }
  }

  function som(roll: string | null): Databaspool {
    const bliRollen = (): Promise<unknown> => db.exec(`SET SESSION AUTHORIZATION ${citera(roll ?? superanvandare)}`);
    return {
      async query<R extends Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>> {
        const slapp = await lana();
        try {
          await bliRollen();
          return (await kor(sql, varden)) as Svar<R>;
        } finally {
          await lamna(slapp);
        }
      },
      async connect(): Promise<Klient> {
        const slapp = await lana();
        try {
          await bliRollen();
        } catch (fel) {
          slapp();
          throw fel;
        }
        let slappt = false;
        return {
          async query<R extends Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>> {
            if (slappt) throw new Error('Klienten är redan lämnad tillbaka.');
            return (await kor(sql, varden)) as Svar<R>;
          },
          release() {
            if (slappt) return;
            slappt = true;
            void lamna(slapp);
          },
        };
      },
      // Databasen stängs en gång, av den som skapade den.
      async end() {},
    };
  }

  return {
    som,
    async stang() {
      if (stangd) return;
      // En klient som aldrig lämnades tillbaka får inte hänga provet. Den fäller det, som i en riktig databas.
      const vakt = Promise.withResolvers<true>();
      const klocka = setTimeout(() => vakt.resolve(true), vantaMs);
      const ute = await Promise.race([ko.then(() => false), vakt.promise]);
      clearTimeout(klocka);
      stangd = true;
      await db.close();
      if (ute) throw new Error('En klient lämnades aldrig tillbaka med release().');
    },
  };
}
