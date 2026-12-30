// Bordet i en egen process, för proven som dödar den mitt i ett kommando eller en klockhändelse. Den startas av
// startaProcess() i klusterhjalp.ts med ett enda uppdrag i miljön, och skriver en enda rad: svar, nej eller stannar.
import process from 'node:process';
import { type Databaspool, type Klient, type Rad, skapaPool } from '@scout/grund-databas';
import { skapaBordslager } from '@scout/grund-spelbord';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { bordMot } from './bordshjalp.ts';

/**
 * insatsen: pengarna är dragna men bordets rad är inte skriven, och inget är sparat.
 * avrakningen: den första spelaren är avräknad men inte den andra, och inget är sparat.
 * svaret: allt är sparat, men den som frågade har inte fått något svar.
 */
export type Stopp = 'insatsen' | 'avrakningen' | 'svaret';
export type Uppdrag = {
  /** Anslutningens namn i databasen, och fröet. Två processer mot samma databas får aldrig ha samma. */
  namn: string;
  /** Klockan, som står still. */
  tid: number;
  stanna?: Stopp;
  /** Ett kommando, eller allt som är i tur just då. */
  arbete: { spelare: string; kommando: Record<string, unknown> } | 'klockan';
};

const [RORELSE, AVRAKNING] = [/\bINSERT INTO play\.ledger\b/, /\bINSERT INTO play\.settlements\b/];
/**
 * Stoppet är vid den första satsen vid som kommer efter en sats efter. Insatsens stopp ligger en bit efter dragningen: sparas
 * pengarna för sig, före rundan, syns det då.
 */
const STOPP: Record<Stopp, { efter: RegExp; vid: RegExp; kors: boolean }> = {
  insatsen: { efter: RORELSE, vid: /\bUPDATE play\.tables\b/, kors: false },
  avrakningen: { efter: AVRAKNING, vid: AVRAKNING, kors: false },
  svaret: { efter: RORELSE, vid: /^COMMIT$/, kors: true },
};

/** Blir aldrig klar. Klienten är ute ur poolen, så processen lever tills provet dödar den. */
function stannar(): Promise<never> {
  console.log('stannar');
  return new Promise(() => {});
}

/** Samma pool, där en vald sats i en transaktion aldrig kommer vidare. */
function medStopp(pool: Databaspool, stanna: Stopp): Databaspool {
  const { efter, vid, kors } = STOPP[stanna];
  let framme = false;
  return {
    query: (sql, varden) => pool.query(sql, varden),
    end: () => pool.end(),
    async connect(): Promise<Klient> {
      const klient = await pool.connect();
      return {
        async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
          const har = framme && vid.test(sql);
          framme ||= efter.test(sql);
          if (har && !kors) await stannar();
          const svar = await klient.query<R>(sql, varden);
          if (har) await stannar();
          return svar;
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
}

const { ADRESS = '', CA = '', UPPDRAG = '' } = process.env;
const { namn, tid, stanna, arbete } = JSON.parse(UPPDRAG) as Uppdrag;
const pool = skapaPool({ adress: ADRESS, ca: CA, namn });
const lager = skapaBordslager({ pool: stanna ? medStopp(pool, stanna) : pool, behorig: async () => true });
const bord = bordMot(lager, { start: tid, random: deterministicRandom(namn) });
try {
  const svar = arbete === 'klockan'
    ? await bord.tomKlockan()
    : await bord.koordinator.command({ actorId: arbete.spelare }, arbete.kommando);
  console.log(`svar ${JSON.stringify(svar)}`);
} catch (fel) {
  const { code, message } = fel as Error & { code?: string };
  console.log(`nej ${code ?? message}`);
}
await pool.end();
