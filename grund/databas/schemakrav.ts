// Tjänsternas fråga vid start: finns de versioner jag behöver? Den installerar aldrig något.
import { Lagringsfel } from './fel.ts';
import type { Fragare } from './typer.ts';

/** Tjänstens krav vid start. Namnger de nummer som saknas, med koden saknar_schema. Installerar aldrig något. */
export async function kravSchema(fragare: Fragare, versioner: readonly number[]): Promise<void> {
  if (versioner.length === 0 || versioner.some((nummer) => !Number.isInteger(nummer) || nummer < 1 || nummer > 999)) {
    throw new RangeError('Kravet ska nämna minst ett versionsnummer mellan 1 och 999.');
  }
  // Frågan om tabellen finns ställs först. En saknad tabell hade annars fällt anroparens transaktion.
  const [lista] = (
    await fragare.query<{ finns: boolean }>(
      `SELECT EXISTS (SELECT FROM pg_catalog.pg_class t JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = 'ops' AND t.relname = 'schema_migrations') AS finns`,
    )
  ).rows;
  const korda = lista?.finns
    ? (await fragare.query<{ version: number }>('SELECT version FROM ops.schema_migrations')).rows
    : [];
  const finns = new Set(korda.map(({ version }) => version));
  const saknas = [...new Set(versioner)].filter((nummer) => !finns.has(nummer)).sort((a, b) => a - b);
  if (saknas.length === 0) return;
  const fel = new Lagringsfel('saknar_schema');
  fel.message = `Schemat saknar version ${saknas.map((nummer) => String(nummer).padStart(3, '0')).join(', ')}. Kör installationen.`;
  throw fel;
}
