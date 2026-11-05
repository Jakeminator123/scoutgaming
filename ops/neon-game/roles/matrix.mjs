// Approllens matris som den står i grant-filerna (03-grants.sql och ops/neon-studio/roles/01-grants.sql)
// och en läsande jämförelse mot databasens faktiska rättigheter. tools/check-migration-readiness.mjs
// kör jämförelsen i CI med läsrollen, så en PR som vidgar matrisen inte blir grön förrän grant-filen
// körts i miljön (docs/operations/DATABASE-ROLES.md#releaseordning-för-rättigheter).
import { readFile } from 'node:fs/promises';

export const ROLE_FILES = Object.freeze({
  game: new URL('./03-grants.sql', import.meta.url),
  studio: new URL('../../neon-studio/roles/01-grants.sql', import.meta.url),
});
/** Rollnamn per databas, samma tabell som överst i varje rollfil (test/storage/database-roles.mjs
 * kontrollerar att kopiorna stämmer). `scoutgaming_main` är produktionens nya databas efter
 * nystarten; `croupier_game` är dagens produktion och `croupier_staging` preview. */
export const ROLE_NAMES = Object.freeze({
  croupier_game: Object.freeze({ migrator: 'croupier_game', app: 'croupier_game_app', readonly: 'croupier_game_readonly' }),
  croupier_staging: Object.freeze({ migrator: 'croupier_staging_migrator', app: 'croupier_staging_app', readonly: 'croupier_staging_readonly' }),
  scoutgaming_main: Object.freeze({ migrator: 'scoutgaming_main_migrator', app: 'scoutgaming_main_app', readonly: 'scoutgaming_main_readonly' }),
});
export const MATRIX_PRIVILEGES = Object.freeze(['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
const MATRIX_SCHEMAS = Object.freeze(['croupier_auth', 'croupier_game', 'croupier_studio']);

/** Raderna i en fils matris: `('schema', 'tabell', 'RÄTTIGHETER')`, eller `('tabell', 'RÄTTIGHETER')` i Studios fil. */
export function parseRoleMatrix(text, { studio = false } = {}) {
  const rows = new Map();
  const pattern = studio ? /\('([a-z_]+)',\s*'([A-Z, ]*)'\)/g : /\('(croupier_[a-z]+)',\s*'([a-z_]+)',\s*'([A-Z, ]*)'\)/g;
  for (const match of String(text).matchAll(pattern)) {
    const [name, privileges] = studio ? ['croupier_studio.' + match[1], match[2]] : [match[1] + '.' + match[2], match[3]];
    if (rows.has(name)) throw new Error(`roles_matrix_duplicate: ${name}`);
    const list = privileges ? privileges.split(', ') : [];
    if (list.some(privilege => !MATRIX_PRIVILEGES.includes(privilege))) throw new Error(`roles_matrix_invalid: ${name}`);
    rows.set(name, list);
  }
  return rows;
}

/** Hela matrisen ur båda grant-filerna, sorterad på `schema.tabell`. */
export async function loadRoleMatrix() {
  const read = url => readFile(url, 'utf8').then(text => text.replace(/\r\n/g, '\n'));
  const game = parseRoleMatrix(await read(ROLE_FILES.game)), studio = parseRoleMatrix(await read(ROLE_FILES.studio), { studio: true });
  return new Map([...game, ...studio].sort(([a], [b]) => a.localeCompare(b)));
}

// Namn i rapporten: tecken utanför mönstret blir '?', så en udda tabell aldrig fäller rapporten.
const reportName = name => String(name).replace(/[^A-Za-z0-9_.$-]/g, '?').slice(0, 200);

/** Jämför matrisen med approllens rättigheter i den anslutna databasen. Bara katalogläsningar
 * (`has_table_privilege` och liknande fungerar för vilken roll som helst), så läsrollen räcker.
 * - `unknown_database`: databasen saknas i ROLE_NAMES (till exempel en restore).
 * - `role_missing`: approllen finns inte än (före Jakobs rollbyte); inget kontrolleras.
 * - `checked`: `missing` är det som ger 42501 i runtime: matrisens rättigheter som saknas på
 *   befintliga tabeller, `USAGE` på de tre schemana och `USAGE` på en serial-sekvens till en tabell
 *   som matrisen ger `INSERT`. `extra` är tabellrättigheter utöver matrisen och `unlisted` tabeller
 *   utan matrisrad.
 * Tabeller som matrisen nämner men som inte finns (valfria migreringar) ignoreras. */
export async function readAppGrants({ pool, matrix }) {
  const rows = (await pool.query('SELECT current_database() AS database'))?.rows;
  const database = rows?.[0]?.database;
  const names = Object.hasOwn(ROLE_NAMES, database) ? ROLE_NAMES[database] : null;
  if (!names) return { status: 'unknown_database', database: typeof database === 'string' ? database : null, app: null, missing: [], extra: [], unlisted: [] };
  const exists = (await pool.query('SELECT to_regrole($1) IS NOT NULL AS exists', [names.app])).rows[0]?.exists === true;
  if (!exists) return { status: 'role_missing', database, app: names.app, missing: [], extra: [], unlisted: [] };
  const { rows: tables } = await pool.query(`SELECT n.nspname || '.' || c.relname AS name, ${MATRIX_PRIVILEGES.map(privilege =>
    `has_table_privilege($1, c.oid, '${privilege}') AS "${privilege}"`).join(', ')}
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY($2::text[]) AND c.relkind IN ('r', 'p')
    ORDER BY 1`, [names.app, MATRIX_SCHEMAS]);
  const missing = [], extra = [], unlisted = [];
  const { rows: schemas } = await pool.query(`SELECT s.name, n.oid IS NOT NULL AND has_schema_privilege($1, n.oid, 'USAGE') AS usage
    FROM unnest($2::text[]) AS s(name) LEFT JOIN pg_namespace n ON n.nspname = s.name ORDER BY 1`, [names.app, MATRIX_SCHEMAS]);
  for (const schema of schemas) if (schema.usage !== true) missing.push(`${schema.name}:USAGE`);
  for (const table of tables) {
    const held = MATRIX_PRIVILEGES.filter(privilege => table[privilege] === true);
    if (!matrix.has(table.name)) { unlisted.push(reportName(table.name)); continue; }
    const granted = matrix.get(table.name);
    const lacking = granted.filter(privilege => !held.includes(privilege)), beyond = held.filter(privilege => !granted.includes(privilege));
    if (lacking.length) missing.push(`${table.name}:${lacking.join(',')}`);
    if (beyond.length) extra.push(`${table.name}:${beyond.join(',')}`);
  }
  // serial/bigserial: INSERT uses the column default nextval(), which needs USAGE on the sequence.
  // Identity columns need nothing (deptype 'i'), so only 'a' (OWNED BY) sequences count.
  const { rows: sequences } = await pool.query(`SELECT tn.nspname || '.' || t.relname AS table_name, sn.nspname || '.' || s.relname AS name,
      has_sequence_privilege($1, s.oid, 'USAGE') AS usage
    FROM pg_class s JOIN pg_namespace sn ON sn.oid = s.relnamespace
    JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = s.oid AND d.refclassid = 'pg_class'::regclass AND d.deptype = 'a'
    JOIN pg_class t ON t.oid = d.refobjid JOIN pg_namespace tn ON tn.oid = t.relnamespace
    WHERE s.relkind = 'S' AND tn.nspname = ANY($2::text[]) ORDER BY 2`, [names.app, MATRIX_SCHEMAS]);
  for (const sequence of sequences) {
    if (matrix.get(sequence.table_name)?.includes('INSERT') && sequence.usage !== true) missing.push(`${reportName(sequence.name)}:USAGE`);
  }
  return { status: 'checked', database, app: names.app, missing, extra, unlisted };
}
