// Transaktionen. Nästlat arbete på samma pool delar klient, och ett fel i det fäller allt även om felet fångas.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Lagringsfel } from './fel.ts';
import type { Databaspool, Klient, Rad, Svar, Tidsgranser, Transaktionsval, Tx } from './typer.ts';

export const SPELGRANSER: Tidsgranser = Object.freeze({ satsMs: 15_000, lasMs: 5_000 });
export const STUDIOGRANSER: Tidsgranser = Object.freeze({ satsMs: 5_000, lasMs: 3_000, vilaMs: 10_000 });

type Globaltlas = 'spel' | 'studio';

/** Dagens globala lås, i den ordning de alltid tas. Spelets nummer är det gamla. Tas bort i steg 8. */
const GLOBALA_LAS: readonly (readonly [Globaltlas, number])[] = [
  ['spel', 1129467984],
  ['studio', 1129467985],
];

interface Tillstand {
  readonly pool: Databaspool;
  readonly klient: Klient;
  readonly tx: Tx;
  readonly las: ReadonlySet<Globaltlas>;
  /** Nästlat arbete som inte är klart än. */
  nastlade: number;
  /** Det första felet. Finns det kan transaktionen bara rullas tillbaka. */
  fel: { readonly orsak: unknown } | null;
  stangd: boolean;
}

const pagaende = new AsyncLocalStorage<Tillstand>();

function forgifta(orsak: unknown, tillstand: Tillstand): unknown {
  if (!tillstand.stangd) tillstand.fel ??= { orsak };
  return orsak;
}

/** Start och slut hör till transaktion(). En sparpunkt är tillåten: SAVEPOINT, ROLLBACK TO och RELEASE. */
const STYRSATS =
  /^(?:BEGIN|START|COMMIT|END|ABORT|PREPARE\s+TRANSACTION|ROLLBACK(?!\s+(?:(?:WORK|TRANSACTION)\s+)?TO\b))\b/i;

/**
 * Det i en SQL-text som inte är kod: kommentarer, texter, citerade namn och funktionskroppar. Reglerna är PostgreSQL:s:
 * en radkommentar slutar också vid CR, och $ eller E mitt i ett namn börjar ingen text.
 */
export const INTE_KOD =
  /--[^\n\r]*|\/\*(?:(?!\/\*)[\s\S])*?\*\/|(?<![\w$\u0080-\uffff])(?:\$((?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?)\$[\s\S]*?\$\1\$|[eE]'(?:[^'\\]|\\[\s\S]|'')*')|'(?:[^']|'')*'|"(?:[^"]|"")*"/g;

/** Utan värden får en text ha flera satser, så var och en prövas. */
function styrTransaktionen(sql: string): boolean {
  const kod = sql.replace(INTE_KOD, ' ');
  // Kvar är en kommentar i en kommentar. Var den slutar avgörs inte här, så texten nekas.
  return kod.includes('/*') || kod.split(';').some((sats) => STYRSATS.test(sats.trim()));
}

/** Drivrutinen vet efter varje svar om en transaktion pågår. PGlite säger det inte. */
const utanTransaktion = (klient: Klient): boolean =>
  (klient as { getTransactionStatus?: () => unknown }).getTransactionStatus?.() === 'I';

function skapaTx(lage: Tx['lage'], tillstand: () => Tillstand): Tx {
  return Object.freeze({
    lage,
    async query<R extends Rad = Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>> {
      const mitt = tillstand();
      if (mitt.stangd) throw new Lagringsfel('ogiltig_transaktion');
      if (mitt.fel) throw mitt.fel.orsak;
      // tx som har lämnat sin transaktion, till exempel in i en annan, eller som styr transaktionen själv.
      if (pagaende.getStore() !== mitt || styrTransaktionen(sql)) throw forgifta(new Lagringsfel('ogiltig_transaktion'), mitt);
      try {
        const svar = await mitt.klient.query<R>(sql, varden);
        // Har frågan ändå avslutat transaktionen hade nästa sparats för sig.
        if (utanTransaktion(mitt.klient)) throw new Lagringsfel('ogiltig_transaktion');
        return svar;
      } catch (fel) {
        throw forgifta(fel, mitt);
      }
    },
  });
}

/** Kastar om tx inte är den öppna transaktion som koden står i. Ett eget objekt med samma form är aldrig det. */
export function kravOppen(tx: Tx): void {
  const mitt = pagaende.getStore();
  if (!mitt || mitt.tx !== tx || mitt.stangd) throw new Lagringsfel('ogiltig_transaktion');
  if (mitt.fel) throw mitt.fel.orsak;
}

/** Sant när koden står i en öppen transaktion på just den poolen. Frågar aldrig databasen, kastar aldrig, ändrar inget. */
export function pagar(pool: Databaspool): boolean {
  const yttre = pagaende.getStore();
  return yttre !== undefined && !yttre.stangd && yttre.pool === pool;
}

/** Transaktionen som koden redan står i, om det finns en. En annan pool hade gett en andra transaktion bredvid. */
function pagaendeFor(pool: Databaspool): Tillstand | null {
  const yttre = pagaende.getStore();
  if (!yttre) return null;
  if (yttre.stangd) throw new Lagringsfel('ogiltig_transaktion');
  if (yttre.fel) throw yttre.fel.orsak;
  if (yttre.pool !== pool) throw forgifta(new Lagringsfel('ogiltig_transaktion'), yttre);
  return yttre;
}

async function nastlat<T>(yttre: Tillstand, arbete: (tx: Tx) => Promise<T>, val: Transaktionsval): Promise<T> {
  yttre.nastlade += 1;
  try {
    // Nästlat arbete ärver det yttre och får aldrig utöka det: då hade låsen kunnat tas i fel ordning.
    const skriver = (val.lage ?? 'skriv') === 'skriv';
    if ((skriver && yttre.tx.lage === 'las') || val.globalaLas?.some((namn) => !yttre.las.has(namn))) {
      throw new Lagringsfel('laseskalering');
    }
    return await arbete(yttre.tx);
  } catch (fel) {
    throw forgifta(fel, yttre);
  } finally {
    yttre.nastlade -= 1;
  }
}

function millisekunder(varde: number): string {
  // 0 betyder ingen gräns alls i PostgreSQL.
  if (!Number.isInteger(varde) || varde < 1 || varde > 2_147_483_647) throw new RangeError('En tidsgräns är minst 1 ms');
  return `'${varde}ms'`;
}

/** Start, tidsgränser och globala lås i ett enda anrop. Allt gäller bara transaktionen, så det går genom en delad pool. */
function startsats(lage: Tx['lage'], granser: Tidsgranser, las: ReadonlySet<Globaltlas>): string {
  // Ett lås i en ögonblicksbild hade gett en bild från före väntan.
  if (lage === 'las' && las.size > 0) throw new Lagringsfel('ogiltig_transaktion');
  return [
    lage === 'las' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN',
    `SET LOCAL statement_timeout = ${millisekunder(granser.satsMs)}`,
    `SET LOCAL lock_timeout = ${millisekunder(granser.lasMs)}`,
    ...(granser.vilaMs === undefined
      ? []
      : [`SET LOCAL idle_in_transaction_session_timeout = ${millisekunder(granser.vilaMs)}`]),
    ...GLOBALA_LAS.filter(([namn]) => las.has(namn)).map(([, nummer]) => `SELECT pg_advisory_xact_lock(${nummer})`),
  ].join('; ');
}

/**
 * Nästlat arbete på samma pool delar klient, och ett nästlat fel rullar tillbaka allt även om det fångas.
 * Originalfelet når anroparen. Efter commit kastar tx ogiltig_transaktion.
 * Det yttre arbetets tidsgränser gäller också för det nästlade. En nästlad 'las' i en skrivande transaktion är ingen
 * ögonblicksbild: den ser det som det yttre har skrivit.
 */
export async function transaktion<T>(
  pool: Databaspool,
  arbete: (tx: Tx) => Promise<T>,
  val: Transaktionsval = {},
): Promise<T> {
  const yttre = pagaendeFor(pool);
  if (yttre) return nastlat(yttre, arbete, val);

  const lage = val.lage ?? 'skriv';
  const las: ReadonlySet<Globaltlas> = new Set(val.globalaLas);
  const start = startsats(lage, val.granser ?? SPELGRANSER, las);
  const klient = await pool.connect();
  const tillstand: Tillstand = {
    pool,
    klient,
    tx: skapaTx(lage, () => tillstand),
    las,
    nastlade: 0,
    fel: null,
    stangd: false,
  };
  let kasta = false;
  try {
    await klient.query(start);
    const svar = await pagaende.run(tillstand, () => arbete(tillstand.tx));
    if (tillstand.fel) throw tillstand.fel.orsak;
    // Nästlat arbete som ingen väntade på hade blivit sparat till hälften.
    if (tillstand.nastlade > 0) throw new Lagringsfel('ogiltig_transaktion');
    // Stängs före COMMIT, så att inget som har lämnat arbetet kan fråga medan databasen sparar.
    tillstand.stangd = true;
    const slut = await klient.query('COMMIT');
    // En avbruten transaktion svarar ROLLBACK på COMMIT, utan fel.
    if (slut.command !== 'COMMIT') throw new Lagringsfel('ogiltig_transaktion');
    return svar;
  } catch (fel) {
    tillstand.stangd = true;
    try {
      await klient.query('ROLLBACK');
    } catch {
      // Originalfelet är det som betyder något. En klient som inte gick att rulla tillbaka får inte återanvändas.
      kasta = true;
    }
    throw fel;
  } finally {
    try {
      klient.release(kasta);
    } catch {
      // Ett fel här får inte dölja resultatet av en sparad transaktion.
    }
  }
}
