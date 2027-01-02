// Borden och tillbehören i databasen. Bara för servern. Rollen studio skriver, och en sparad rad ändras aldrig.
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, lasFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import type { Bord, Tillbehor } from './format.ts';
import { HOGSTA_BORDSFIL, provaBord, provaTillbehor, text } from './kontroll.ts';
import { MATT } from './matt.ts';

export type Sparat = 'ny' | 'fanns';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const kameranamn = text(120);

/** Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. Databasens id är ett uuid. */
function krav(id: string, brister: readonly string[], ok: boolean): void {
  if (brister.length > 0 || !UUID.test(id) || !ok) throw new SakertFel('ogiltigt', 422);
}

/** Filen låses tills raden är sparad. En raderad fil ger FilFel saknas. Utan fil blir svaret null. */
async function lasFilen(tx: Tx, fil: string | null): Promise<Fil | null> {
  return fil === null ? null : ((await lasFilerForPekare(tx, [{ id: fil, slag: 'bord' }]))[0] ?? null);
}

/** Raden som redan finns på id:t. Databasen jämför, och allt annat än samma innehåll nekas. */
function fanns([rad]: readonly { samma: boolean }[]): Sparat {
  if (!rad?.samma) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/**
 * Sparar bordet med måtten ur MATT. `fil` är bordets 3D-fil i studio.assets, och utan den ritar koden bordet.
 * Samma bord en gång till ger `fanns`. En brist ger felet ogiltigt, och annat innehåll på samma id ger inaktuell.
 */
export async function sparaBord(tx: Tx, bord: Bord, { fil = null }: { fil?: string | null } = {}): Promise<Sparat> {
  // Ett bord med en annan form har andra mått, och dem finns det inga tal för.
  krav(bord.id, provaBord(bord), bord.form === MATT.form);
  await lasFilen(tx, fil);
  const varden = [bord.id, bord.namn, bord.form, bord.filt, bord.tryck, bord.tra, JSON.stringify(MATT), fil];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.table_designs (id, label, table_shape, felt, print, surface, measures, asset_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (label, table_shape, felt, print, surface, measures, asset_id)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::uuid) AS samma
    FROM studio.table_designs WHERE id = $1`,
    varden,
  );
  return fanns(rows);
}

/** Som `sparaBord`. `kameror` är namnen på de kameror som tillbehöret är gjort för, 1 till 12. Utan fil ritar koden det. */
export async function sparaTillbehor(
  tx: Tx,
  tillbehor: Tillbehor,
  { kameror, fil = null }: { kameror: readonly string[]; fil?: string | null },
): Promise<Sparat> {
  const kamerorna = kameror.length >= 1 && kameror.length <= 12 && kameror.every((en) => kameranamn(en) === null);
  krav(tillbehor.id, provaTillbehor(tillbehor), kamerorna);
  await lasFilen(tx, fil);
  const varden = [tillbehor.id, tillbehor.slag, tillbehor.namn, tillbehor.form, kameror, fil];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.table_props (id, kind, label, table_shape, cameras, asset_id)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (kind, label, table_shape, cameras, asset_id)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text[], $6::uuid) AS samma
    FROM studio.table_props WHERE id = $1`,
    varden,
  );
  return fanns(rows);
}

// Biblioteket: utvecklarens egna bord. Bara `sparaEgetBord` och `harEgetBord` nämner kolumnen created_by, som kom med databasfil 073.

/** Ett slumpat uuid, version 4. Startinnehållets id:n är uträknade (version 8), och ett eget bord får aldrig ta ett av dem. */
const SLUMPAT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const egetOk = (bord: Bord, skapadAv: string): boolean => bord.form === MATT.form && SLUMPAT.test(bord.id) && UUID.test(skapadAv);
const falten = (bord: Bord): readonly string[] => [bord.id, bord.namn, bord.form, bord.filt, bord.tryck, bord.tra, JSON.stringify(MATT)];

/**
 * Sparar ett eget bord åt kontot `skapadAv`, med måtten ur MATT. `fil` är 3D-filens id, eller null när koden ska rita bordet.
 * Filen ska ligga i det publika lagret och vara högst HOGSTA_BORDSFIL byte. Samma bord från samma konto en gång till ger
 * `fanns`. Annat innehåll, en annan fil eller ett annat konto på samma id ger inaktuell. En brist, ett id som inte är slumpat
 * och en fil som inte duger ger ogiltigt, och en raderad fil FilFel saknas.
 */
export async function sparaEgetBord(tx: Tx, bord: Bord, { fil, skapadAv }: { fil: string | null; skapadAv: string }): Promise<Sparat> {
  krav(bord.id, provaBord(bord), egetOk(bord, skapadAv) && (fil === null || UUID.test(fil)));
  const finns = await lasFilen(tx, fil);
  if (finns && (finns.store !== 'public' || finns.bytes > HOGSTA_BORDSFIL)) throw new SakertFel('ogiltigt', 422);

  const varden = [...falten(bord), fil, skapadAv];
  // Sparar någon annan samma id just nu väntar satsen tills den raden är sparad eller borta.
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.table_designs (id, label, table_shape, felt, print, surface, measures, asset_id, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  return nya.length > 0 ? 'ny' : fanns([{ samma: await arSamma(tx, varden, 't.asset_id::text') }]);
}

/**
 * Är bordet redan sparat av samma konto, med samma fält och samma 3D-fil? `avtryck` är filens sha256, och null är ingen fil.
 * Filens id är nytt vid varje försök och jämförs därför inte. Sant också när filen har raderats efteråt: raden är sparad.
 */
export async function harEgetBord(db: Las, bord: Bord, { avtryck, skapadAv }: { avtryck: string | null; skapadAv: string }): Promise<boolean> {
  if (provaBord(bord).length > 0 || !egetOk(bord, skapadAv)) return false;
  return arSamma(db, [...falten(bord), avtryck, skapadAv], 'a.sha256');
}

/** `filen` är kolumnen som $8 jämförs med. Ett bord utan fil har null i båda. */
async function arSamma(db: Las, varden: readonly unknown[], filen: string): Promise<boolean> {
  const { rows } = await db.query<{ samma: boolean }>(
    `SELECT (t.label, t.table_shape, t.felt, t.print, t.surface, t.measures, ${filen}, t.created_by)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::text, $9::uuid) AS samma
    FROM studio.table_designs t LEFT JOIN studio.assets a ON a.id = t.asset_id WHERE t.id = $1`,
    varden,
  );
  return rows[0]?.samma === true;
}

/**
 * Ett sparat bord och dess 3D-fil. `fil` är null när bordet inte har någon, och `borttagen` när den är raderad eller på väg bort.
 * Null i stället för svaret: raden finns inte, eller har en annan form eller andra mått än MATT. Då hade korten legat fel.
 */
export async function lasSparatBord(db: Las, id: string): Promise<{ bord: Bord; fil: Fil | 'borttagen' | null } | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query<Bord & { fil: string | null }>(
    `SELECT id, label AS namn, table_shape AS form, felt AS filt, print AS tryck, surface AS tra, asset_id AS fil
    FROM studio.table_designs WHERE id = $1 AND table_shape = $2 AND measures = $3::jsonb`,
    [id, MATT.form, JSON.stringify(MATT)],
  );
  const [rad] = rows;
  if (!rad) return null;
  const { fil, ...bord } = rad;
  if (fil === null) return { bord, fil };
  try {
    return { bord, fil: await lasFil(db, fil) };
  } catch (fel) {
    if (fel instanceof FilFel && fel.kod === 'saknas') return { bord, fil: 'borttagen' };
    throw fel;
  }
}
