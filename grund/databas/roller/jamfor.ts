// Jämför matrisen med databasens verkliga rättigheter. Läser bara systemkatalogen, så varje roll får köra den och ingen
// rad ur en tabell når utdata. Frågorna gäller det som rollen faktiskt kan, också det som kommer genom PUBLIC, ett
// medlemskap eller ett ägarskap, och inte bara det som är utdelat till den.
import type { Fragare, Ratt, Tabellratt } from '../typer.ts';
import { FUNKTIONER, MATRIS, ROLLER, SCHEMAN } from './matris.ts';

const TJANSTER = ROLLER.filter((roll) => roll !== 'migrator');
/** Hela objektet, till skillnad från namngivna kolumner. */
const HELT = '*';

/** Rollernas egna attribut och medlemskap. */
const ROLLFRAGA = `SELECT v.namn, r.oid IS NOT NULL AS finns,
    array_remove(ARRAY[CASE WHEN r.rolsuper THEN 'SUPERUSER' END, CASE WHEN r.rolcreatedb THEN 'CREATEDB' END,
      CASE WHEN r.rolcreaterole THEN 'CREATEROLE' END, CASE WHEN r.rolreplication THEN 'REPLICATION' END,
      CASE WHEN r.rolbypassrls THEN 'BYPASSRLS' END], NULL) AS attribut,
    ARRAY(SELECT pg_get_userbyid(m.roleid)::text FROM pg_auth_members m WHERE m.member = r.oid ORDER BY 1) AS medlem
  FROM unnest($1::text[]) WITH ORDINALITY AS v(namn, nr) LEFT JOIN pg_roles r ON r.rolname = v.namn ORDER BY v.nr`;

/** Objekten i de fem schemana, med ägare. En sekvens som en kolumn äger (serial) bär kolumnens tabell. */
const OBJEKTFRAGA = `SELECT 'databas' AS slag, 'databasen'::text AS namn, ''::text AS grupp, pg_get_userbyid(d.datdba)::text AS agare
    FROM pg_database d WHERE d.datname = current_database()
  UNION ALL SELECT 'schema', n.nspname, '', pg_get_userbyid(n.nspowner)::text FROM pg_namespace n WHERE n.nspname = ANY ($1::text[])
  UNION ALL SELECT 'tabell', n.nspname || '.' || c.relname, '', pg_get_userbyid(c.relowner)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  UNION ALL SELECT 'funktion', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      n.nspname || '.' || p.proname, pg_get_userbyid(p.proowner)::text
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = ANY ($1::text[])
  UNION ALL SELECT 'sekvens', n.nspname || '.' || c.relname,
      COALESCE((SELECT tn.nspname || '.' || t.relname FROM pg_depend d JOIN pg_class t ON t.oid = d.refobjid JOIN pg_namespace tn ON tn.oid = t.relnamespace
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass AND d.deptype = 'a'), ''),
      pg_get_userbyid(c.relowner)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ANY ($1::text[]) AND c.relkind = 'S'`;

/** Allt som tjänsterna och PUBLIC kan göra, och allt som är utdelat till en roll utanför de sex. */
const RATTFRAGA = `WITH vem AS (
    SELECT r.rolname::text AS roll, r.oid FROM pg_roles r WHERE r.rolname = ANY ($2::text[]) UNION ALL SELECT 'PUBLIC', 0::oid
  ), scheman AS (
    SELECT n.oid, n.nspname::text AS namn, n.nspacl, n.nspowner FROM pg_namespace n WHERE n.nspname = ANY ($1::text[]) OR n.nspname = 'public'
  ), relationer AS (
    SELECT c.oid, s.namn || '.' || c.relname AS namn, c.relkind, c.relacl, c.relowner FROM pg_class c JOIN scheman s ON s.oid = c.relnamespace
    WHERE s.namn <> 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  ), funktioner AS (
    SELECT p.oid, s.namn || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS namn, p.proacl, p.proowner
    FROM pg_proc p JOIN scheman s ON s.oid = p.pronamespace WHERE s.namn <> 'public'
  )
  SELECT v.roll, r.ratt, 'databasen' AS objekt, ARRAY['${HELT}'] AS omfang
    FROM vem v CROSS JOIN unnest(ARRAY['CONNECT', 'CREATE', 'TEMPORARY']) AS r(ratt)
    WHERE has_database_privilege(v.oid, current_database(), r.ratt)
  UNION ALL SELECT v.roll, r.ratt, 'schemat ' || s.namn, ARRAY['${HELT}']
    FROM vem v CROSS JOIN scheman s CROSS JOIN unnest(ARRAY['USAGE', 'CREATE']) AS r(ratt) WHERE has_schema_privilege(v.oid, s.oid, r.ratt)
  UNION ALL SELECT v.roll, 'EXECUTE', 'funktionen ' || f.namn, ARRAY['${HELT}']
    FROM vem v CROSS JOIN funktioner f WHERE has_function_privilege(v.oid, f.oid, 'EXECUTE')
  UNION ALL SELECT v.roll, r.ratt, 'sekvensen ' || k.namn, ARRAY['${HELT}']
    FROM vem v CROSS JOIN relationer k CROSS JOIN unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS r(ratt)
    WHERE k.relkind = 'S' AND CASE WHEN k.relkind = 'S' THEN has_sequence_privilege(v.oid, k.oid, r.ratt) END
  UNION ALL SELECT * FROM (
    SELECT v.roll, r.ratt, k.namn, CASE WHEN has_table_privilege(v.oid, k.oid, r.ratt) THEN ARRAY['${HELT}']
        WHEN r.per_kolumn THEN ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = k.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND CASE WHEN r.per_kolumn THEN has_column_privilege(v.oid, k.oid, a.attnum, r.ratt) END ORDER BY a.attnum)
        ELSE '{}' END AS omfang
      FROM vem v CROSS JOIN relationer k CROSS JOIN (VALUES ('SELECT', true), ('INSERT', true), ('UPDATE', true), ('REFERENCES', true),
        ('DELETE', false), ('TRUNCATE', false), ('TRIGGER', false), ('MAINTAIN', false)) AS r(ratt, per_kolumn)
      WHERE k.relkind <> 'S') t
    WHERE cardinality(t.omfang) > 0
  UNION ALL SELECT DISTINCT pg_get_userbyid(a.grantee)::text, a.privilege_type, u.objekt, u.omfang
    FROM (
      SELECT 'schemat ' || s.namn AS objekt, ARRAY['${HELT}'] AS omfang, s.nspacl AS acl, s.nspowner AS agare FROM scheman s WHERE s.namn <> 'public'
      UNION ALL SELECT CASE WHEN k.relkind = 'S' THEN 'sekvensen ' ELSE '' END || k.namn, ARRAY['${HELT}'], k.relacl, k.relowner FROM relationer k
      UNION ALL SELECT k.namn, ARRAY[a.attname::text], a.attacl, k.relowner FROM relationer k JOIN pg_attribute a ON a.attrelid = k.oid
      UNION ALL SELECT 'funktionen ' || f.namn, ARRAY['${HELT}'], f.proacl, f.proowner FROM funktioner f
    ) u CROSS JOIN LATERAL aclexplode(u.acl) a
    WHERE a.grantee NOT IN (0, u.agare) AND NOT EXISTS (SELECT FROM vem v WHERE v.oid = a.grantee)`;

/** Förval för det som migrator skapar senare: allt som går till någon annan, och om nya funktioner är stängda för PUBLIC. */
const FORVALSFRAGA = `SELECT CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS roll, a.privilege_type AS ratt,
    COALESCE(n.nspname || '.', '') || CASE d.defaclobjtype WHEN 'r' THEN 'tabeller' WHEN 'S' THEN 'sekvenser' WHEN 'f' THEN 'funktioner'
      WHEN 'T' THEN 'typer' WHEN 'n' THEN 'scheman' ELSE 'stora objekt' END AS slag
  FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a
  WHERE pg_get_userbyid(d.defaclrole) = 'migrator' AND a.grantee <> d.defaclrole
  UNION ALL SELECT 'PUBLIC', 'EXECUTE', 'funktioner' WHERE NOT EXISTS (SELECT FROM pg_default_acl d
    WHERE pg_get_userbyid(d.defaclrole) = 'migrator' AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f')
  ORDER BY 1, 2, 3`;

interface Rollrad extends Record<string, unknown> {
  namn: string;
  finns: boolean;
  attribut: string[];
  medlem: string[];
}
interface Objektrad extends Record<string, unknown> {
  slag: 'databas' | 'schema' | 'tabell' | 'funktion' | 'sekvens';
  namn: string;
  grupp: string;
  agare: string;
}
interface Rattrad extends Record<string, unknown> {
  roll: string;
  ratt: string;
  objekt: string;
  omfang: string[];
}

/** Rätt per roll och objekt, och vilka kolumner den gäller. */
class Rattigheter {
  readonly rader = new Map<string, { rubrik: string; omfang: Set<string> }>();

  ge(roll: string, ratt: string, objekt: string, omfang: readonly string[] = [HELT]): void {
    const rubrik = `${roll} ${ratt} på ${objekt}`;
    const rad = this.rader.get(rubrik) ?? { rubrik, omfang: new Set<string>() };
    for (const del of omfang) rad.omfang.add(del);
    this.rader.set(rubrik, rad);
  }

  /** Det som finns här men inte i den andra, en rad per roll, rätt och objekt. */
  utover(andra: Rattigheter, ord: string): string[] {
    return [...this.rader.values()].flatMap(({ rubrik, omfang }) => {
      const dar = andra.rader.get(rubrik)?.omfang ?? new Set<string>();
      const rest = [...omfang].filter((del) => !dar.has(HELT) && !dar.has(del));
      if (rest.length === 0) return [];
      return [`${ord}: ${rubrik}${rest.includes(HELT) ? '' : ` (${rest.join(', ')})`}`];
    });
  }
}

/** Det som matrisen kräver av de roller och objekt som finns i databasen. */
function vantade(objekt: readonly Objektrad[], finns: (roll: string) => boolean): { ratter: Rattigheter; saknas: string[] } {
  const ratter = new Rattigheter();
  const saknas: string[] = [];
  const namn = (slag: Objektrad['slag']): Set<string> => new Set(objekt.filter((rad) => rad.slag === slag).map((rad) => rad.namn));
  const scheman = namn('schema');
  const tabeller = namn('tabell');
  const schemat = (objektnamn: string): string => objektnamn.slice(0, objektnamn.indexOf('.'));

  for (const roll of TJANSTER) if (finns(roll)) ratter.ge(roll, 'CONNECT', 'databasen');
  for (const schema of SCHEMAN) if (!scheman.has(schema)) saknas.push(`saknas: schemat ${schema}`);

  for (const [tabell, perRoll] of Object.entries(MATRIS)) {
    const roller = Object.entries(perRoll) as [string, Tabellratt][];
    if (!scheman.has(schemat(tabell))) continue;
    if (!tabeller.has(tabell)) saknas.push(`saknas: tabellen ${tabell}`);
    for (const [roll, ratt] of roller) {
      if (!finns(roll)) continue;
      ratter.ge(roll, 'USAGE', `schemat ${schemat(tabell)}`);
      if (!tabeller.has(tabell)) continue;
      for (const [slag, omfang] of Object.entries(ratt) as [Ratt, true | readonly string[]][]) {
        ratter.ge(roll, slag, tabell, omfang === true ? [HELT] : omfang);
      }
      // En kolumn av typen serial hämtar sitt värde ur en sekvens, och INSERT nekas utan rätt på den.
      if (!ratt.INSERT) continue;
      for (const { slag, grupp, namn: sekvens } of objekt) {
        if (slag === 'sekvens' && grupp === tabell) ratter.ge(roll, 'USAGE', `sekvensen ${sekvens}`);
      }
    }
  }

  for (const [funktion, roller] of Object.entries(FUNKTIONER)) {
    if (!scheman.has(schemat(funktion))) continue;
    const varianter = objekt.filter((rad) => rad.slag === 'funktion' && rad.grupp === funktion);
    if (varianter.length === 0 && roller.length > 0) saknas.push(`saknas: funktionen ${funktion}`);
    for (const roll of roller.filter(finns)) {
      ratter.ge(roll, 'USAGE', `schemat ${schemat(funktion)}`);
      for (const variant of varianter) ratter.ge(roll, 'EXECUTE', `funktionen ${variant.namn}`);
    }
  }
  return { ratter, saknas };
}

/** En rad per skillnad mellan matrisen och databasens verkliga rättigheter. Tom lista betyder att de är lika. */
export async function jamforRattigheter(fragare: Fragare): Promise<readonly string[]> {
  const roller = (await fragare.query<Rollrad>(ROLLFRAGA, [ROLLER])).rows;
  const objekt = (await fragare.query<Objektrad>(OBJEKTFRAGA, [SCHEMAN])).rows;
  const verkliga = new Rattigheter();
  for (const { roll, ratt, objekt: namn, omfang } of (await fragare.query<Rattrad>(RATTFRAGA, [SCHEMAN, TJANSTER])).rows) {
    verkliga.ge(roll, ratt, namn, omfang);
  }
  const forval = (await fragare.query<{ roll: string; ratt: string; slag: string }>(FORVALSFRAGA)).rows;

  const fanns = new Set(roller.filter((rad) => rad.finns).map((rad) => rad.namn));
  const { ratter, saknas } = vantade(objekt, (roll) => fanns.has(roll));
  return [
    ...roller.filter((rad) => !rad.finns).map((rad) => `saknas: rollen ${rad.namn}`),
    ...roller.flatMap((rad) => rad.attribut.map((attribut) => `för mycket: ${rad.namn} har ${attribut}`)),
    ...roller.flatMap((rad) => rad.medlem.map((medlem) => `för mycket: ${rad.namn} är medlem i ${medlem}`)),
    ...objekt.filter((rad) => rad.agare !== 'migrator').map((rad) => `fel ägare: ${rad.namn} ägs av ${rad.agare}`).sort(),
    ...saknas,
    ...ratter.utover(verkliga, 'saknas').sort(),
    ...verkliga.utover(ratter, 'för mycket').sort(),
    ...forval.map((rad) => `för mycket: ${rad.roll} får ${rad.ratt} på nya ${rad.slag}`),
  ];
}
