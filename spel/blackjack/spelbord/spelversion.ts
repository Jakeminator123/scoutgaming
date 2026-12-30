// Från en fryst spelversion till bordets regler, prövningen av talen när ett spel publiceras, och vilka som är i spel.
import type { Regelprov, Spelversion } from '@scout/grund-spelbord/portar';
import { spelgranser, type Gransniva, type Sprak } from '../kontrakt/granser.ts';
import { speltider } from '../kontrakt/tider.ts';
import type { Bordstillstand } from './typer.ts';

/** Belopp i hela ören. configVersion är spelversionens nummer. */
export type Bordsregler = {
  configVersion: number; language: 'en' | 'sv';
  limits: { min: number; max: number; sideMax: number }; chips: readonly number[]; refill: number;
  betMs: number; actionMs: number; leadMs: number; cardMs: number;
};

type Felkod = 'spel_ogiltigt' | 'granser_ogiltiga' | 'tider_ogiltiga' | 'sprak_ogiltigt';
export class SpelversionFel extends Error {
  override readonly name = 'SpelversionFel';
  readonly kod: Felkod;

  constructor(kod: Felkod) {
    super(kod);
    this.kod = kod;
  }
}

/** Databasens högsta antal marker, och de längsta tiderna i millisekunder. */
const FLEST_MARKER = 12;
const LANGSTA_VAL_MS = 600_000;
const LANGSTA_RORELSE_MS = 60_000;

const helt = (varde: unknown, minst: number, hogst: number = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(varde) && (varde as number) >= minst && (varde as number) <= hogst;
/** Hela kronor: försäkringen är halva insatsen och blackjack betalar 3:2, och båda ska bli hela ören. */
const belopp = (varde: unknown, minst: 0 | 1): boolean => helt(varde, minst) && (varde as number) % 100 === 0;
const arSprak = (varde: unknown): varde is Sprak => varde === 'sv' || varde === 'en';

/**
 * Prövar form och samma intervall som databasens spärr, aldrig mot dagens förval. Kastar SpelversionFel.
 * Strängare än databasen på en punkt: högsta sidoinsats är aldrig 0, för då nekar kärnan varje start.
 */
export function regler({ spel, version, sprak, granser, tider }: Spelversion): Bordsregler {
  // Databasen har bord också för andra speltyper. Ett sådant bord får aldrig öppnas med blackjackens regler.
  if (spel !== 'blackjack') throw new SpelversionFel('spel_ogiltigt');
  if (!arSprak(sprak)) throw new SpelversionFel('sprak_ogiltigt');
  // Raden kommer ur databasen. Ett tal som saknas är undefined, och det är inget helt tal.
  const { minMinor: min, maxMinor: max, sidoMaxMinor: sideMax, pafyllningMinor: refill, markerMinor: chips } = granser ?? {};
  const ratt = [min, max, sideMax].every((tal) => belopp(tal, 1)) && min <= max && belopp(refill, 0)
    && Array.isArray(chips) && helt(chips.length, 1, FLEST_MARKER) && chips.every((tal) => belopp(tal, 1));
  if (!ratt) throw new SpelversionFel('granser_ogiltiga');
  const { insatsMs: betMs, beslutMs: actionMs, ledMs: leadMs, kortMs: cardMs } = tider ?? {};
  if (![betMs, actionMs].every((ms) => helt(ms, 1, LANGSTA_VAL_MS)) || !helt(leadMs, 0, LANGSTA_RORELSE_MS) || !helt(cardMs, 1, LANGSTA_RORELSE_MS)) {
    throw new SpelversionFel('tider_ogiltiga');
  }
  return { configVersion: version, language: sprak, limits: { min, max, sideMax }, chips: [...chips], refill, betMs, actionMs, leadMs, cardMs };
}

/** Vid publicering. Hämtar själv talen ur spelgranser(forval) och speltider(), så att inget tal kommer utifrån. Okänd nivå kastar. */
export function provaRegler({ sprak, forval }: { sprak: Sprak; forval: string }): Regelprov {
  if (!arSprak(sprak)) throw new SpelversionFel('sprak_ogiltigt');
  return { spel: 'blackjack', sprak, granser: spelgranser(forval as Gransniva), tider: speltider() } as Regelprov;
}

/** Spelarna med en dragen insats i en öppen hand, sorterade. Plånboken stänger inget konto medan de är med. */
export const iSpel = ({ phase, owners, bets }: Pick<Bordstillstand, 'phase' | 'owners' | 'bets'>): readonly string[] =>
  phase === 'round'
    ? [...new Set(owners.filter((vem, plats): vem is string => vem !== null && Object.values(bets[plats]!).some((insats) => insats > 0)))].sort()
    : [];
