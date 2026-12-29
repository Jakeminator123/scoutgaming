// Samma tolkning av svaren i PGlite som i den riktiga poolen: båda läser RADTOLKAR.
import { createRequire } from 'node:module';
import { RADTOLKAR } from '@scout/grund-databas';
import pg from 'pg';

const { prepareValue } = createRequire(import.meta.url)('pg/lib/utils') as { prepareValue(varde: unknown): unknown };
const INT8_LISTA = 1016;
const NUMERIC_LISTA = 1231;

// PGlite lägger listan ovanpå sin egen. Därför står varje inbyggd typ som pg tolkar med här, och de två listtyper som
// RADTOLKAR tolkar på ett eget sätt.
const parsers: Record<number, (text: string) => unknown> = Object.fromEntries(
  [...Object.values(pg.types.builtins).map(Number), INT8_LISTA, NUMERIC_LISTA].map((oid) => [oid, RADTOLKAR.getTypeParser(oid)]),
);

// Värdena är redan omgjorda av pg, så PGlite ska skicka dem som de är.
const serializers = new Proxy<Record<number, (varde: unknown) => string>>({}, { get: () => (varde: unknown) => varde });

export const TOLKAR = Object.freeze({ parsers, serializers });
export const tillDatabasen = (varden: readonly unknown[]): unknown[] => varden.map((varde) => prepareValue(varde));
