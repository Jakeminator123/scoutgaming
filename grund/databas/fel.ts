// Säkra databasfel. Det som når en användare eller en logg är en fast kod, aldrig SQL, värden eller en adress.
import type { Lagringskod, Lagringsstatus } from './typer.ts';

const STATUS: Readonly<Record<Lagringskod, Lagringsstatus>> = {
  konflikt: 409,
  ogiltig_data: 422,
  upptaget: 423,
  saknar_tabell: 503,
  saknar_schema: 503,
  fel_roll: 503,
  ogiltig_transaktion: 503,
  laseskalering: 409,
  otillganglig: 503,
};

/** Databasens felkoder (SQLSTATE). En kod som inte står här blir otillganglig. */
const KODER: ReadonlyMap<unknown, Lagringskod> = new Map([
  ['23505', 'konflikt'],
  ['23503', 'konflikt'],
  ['40001', 'konflikt'],
  ['40P01', 'konflikt'],
  ['23514', 'ogiltig_data'],
  ['22P02', 'ogiltig_data'],
  ['55P03', 'upptaget'],
  ['42P01', 'saknar_tabell'],
]);

const falt = (fel: unknown, namn: 'code' | 'constraint'): unknown =>
  typeof fel === 'object' && fel !== null ? (fel as Record<string, unknown>)[namn] : undefined;

/** Bara felkoden följer med som orsak: text, detalj och fråga i drivrutinens fel kan bära värden eller en adress. */
function sakerOrsak(orsak: unknown): unknown {
  if (orsak instanceof SakertFel) return orsak;
  const kod = falt(orsak, 'code');
  return typeof kod === 'string' && /^[A-Z0-9_]{3,64}$/.test(kod) ? kod : undefined;
}

/** Grunden för alla fel som får nå en användare: en fast kod och en status, aldrig SQL, värden eller en adress. */
export class SakertFel extends Error {
  override readonly name: string = 'SakertFel';
  readonly kod: string;
  readonly status: number;

  constructor(kod: string, status: number, val: { orsak?: unknown } = {}) {
    const orsak = sakerOrsak(val.orsak);
    super(kod, orsak === undefined ? undefined : { cause: orsak });
    this.kod = kod;
    this.status = status;
  }
}

export class Lagringsfel extends SakertFel {
  override readonly name = 'Lagringsfel';
  declare readonly kod: Lagringskod;
  declare readonly status: Lagringsstatus;
  /** Namnet på databasens spärr, till exempel wallet_balance_guard. Syns inte i JSON.stringify. */
  declare readonly regel: string | undefined;

  constructor(kod: Lagringskod, val: { regel?: string; orsak?: unknown } = {}) {
    super(kod, STATUS[kod], val);
    Object.defineProperty(this, 'regel', { value: val.regel, enumerable: false });
  }
}

/**
 * Gör om ett fel från drivrutinen till ett utan SQL, värden och adresser. Ett Lagringsfel går igenom.
 * Ett annat SakertFel blir otillganglig, så ytan frågar först om felet redan är ett SakertFel.
 */
export function saktDatabasfel(fel: unknown): Lagringsfel {
  if (fel instanceof Lagringsfel) return fel;
  const regel = falt(fel, 'constraint');
  return new Lagringsfel(KODER.get(falt(fel, 'code')) ?? 'otillganglig', {
    orsak: fel,
    ...(typeof regel === 'string' && /^[a-z_][a-z0-9_]{0,62}$/.test(regel) ? { regel } : {}),
  });
}
