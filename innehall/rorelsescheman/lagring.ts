// Skrivningen av ett rörelseschema. Bara för servern, och bara rollen studio skriver.
import { isDeepStrictEqual } from 'node:util';
import { SakertFel, type Las, type Tx } from '@scout/grund-databas';
import { text } from '@scout/innehall-bord/kontroll';
import type { Klipptider, Schemarad } from './format.ts';
import { forLanga, ospelbara, provaSchema } from './kontroll.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Schemat ligger under blackjack/. Ett annat spel får ett eget argument när det finns. */
const SPEL = 'blackjack';

type Rorelse = { readonly id: string; readonly version: number };
type Schema = {
  id: string; version: number; namn: string; bordsform: string; tider: Klipptider;
  rader: readonly { readonly rad: Schemarad; readonly rorelse: Rorelse }[];
};

const arVersion = (v: number): boolean => Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;
const arTid = (ms: number): boolean => Number.isSafeInteger(ms) && ms > 0;

const harRattForm = ({ id, version, namn, bordsform, tider, rader }: Schema): boolean =>
  UUID.test(id) && arVersion(version) && text(120)(namn) === null && text(40)(bordsform) === null && arTid(tider.ledMs) && arTid(tider.kortMs) &&
  rader.every(({ rorelse }) => UUID.test(rorelse.id) && arVersion(rorelse.version));

/** Raderna har inga brister, varje krävd uppgift går att spela från vilan och tillbaka, och allt annat har en väg hem. */
const garAttSpela = (rader: readonly Schemarad[]): boolean => provaSchema(rader).length === 0 && ospelbara(rader).length === 0;

/** Rörelsernas egna uppgifter, under samma namn som i `somRorelse`. */
const RORELSER = `SELECT v.motion_id AS id, v.version, v.fps, m.action, m.seat, m.hand, m.card, m.direction,
  v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version, v.frames, v.table_shape
  FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE v.motion_id = ANY ($1::uuid[])`;
type Rorelserad = { id: string; version: number; fps: number } & ReturnType<typeof somRorelse>;

const somRorelse = ({ handling, mal, fran, till, rutor }: Schemarad, bordsform: string) => ({
  action: handling, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null,
  start_anchor: fran.namn, start_anchor_version: fran.version, end_anchor: till.namn, end_anchor_version: till.version,
  frames: rutor, table_shape: bordsform,
});

/** Varje rad ska stämma med sin rörelse och rymmas i bordets tider, räknat i rörelsens egen takt. */
async function rorelsernaStammer(tx: Tx, { bordsform, tider, rader }: Schema): Promise<boolean> {
  const { rows } = await tx.query<Rorelserad>(RORELSER, [[...new Set(rader.map(({ rorelse }) => rorelse.id))]]);
  const finns = new Map(rows.map((rorelse) => [`${rorelse.id} ${rorelse.version}`, rorelse]));
  return rader.every(({ rad, rorelse }) => {
    const rorelsen = finns.get(`${rorelse.id} ${rorelse.version}`);
    if (!rorelsen) return false;
    const { id: _id, version: _version, fps, ...uppgifterna } = rorelsen;
    return isDeepStrictEqual({ ...uppgifterna }, somRorelse(rad, bordsform)) && forLanga([rad], tider, fps).length === 0;
  });
}

const somRad = ({ rad, rorelse }: Schema['rader'][number], position: number) => ({
  position, level: rad.niva, action: rad.handling, required: rad.kravs, motion_id: rorelse.id, motion_version: rorelse.version,
  seat: rad.mal.plats ?? null, hand: rad.mal.hand ?? null, card: rad.mal.kort ?? null, direction: rad.mal.riktning ?? null,
  choice: rad.val, frequency: rad.hurOfta, description: rad.beskrivning, mood: rad.stamning, steerable: rad.styrs, suffix: rad.slutord,
});
const KOLUMNER = `position, level, action, required, motion_id, motion_version, seat, hand, card, direction, choice, frequency,
  description, mood, steerable, suffix`;

/**
 * Fryser en version av schemat med alla rader. Allt prövas före första skrivningen. Samma innehåll en gång till ger `fanns`,
 * och annat innehåll på samma version ger inaktuell. En brist ger ogiltigt: i schemat, i vägen från vilan och tillbaka, mot
 * rörelsens egen rad eller mot bordets tider. Rollen webb får inte läsa ankarna, så bara här prövas vägarna.
 */
export async function frysSchema(tx: Tx, schema: Schema): Promise<'ny' | 'fanns'> {
  if (!harRattForm(schema) || !garAttSpela(schema.rader.map(({ rad }) => rad)) || !(await rorelsernaStammer(tx, schema))) throw new SakertFel('ogiltigt', 422);
  const { id, version, namn, bordsform } = schema;
  const rader = schema.rader.map(somRad);
  // Skriver någon annan samma version väntar raden på den, och läsningen nedan ser hela dess schema.
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (id, version) DO NOTHING RETURNING version`,
    [id, version, SPEL, namn, bordsform],
  );
  if (nya.length > 0) {
    await tx.query(
      `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, ${KOLUMNER})
      SELECT $1, $2, ${KOLUMNER} FROM jsonb_populate_recordset(NULL::studio.motion_schedule_items, $3::jsonb)`,
      [id, version, JSON.stringify(rader)],
    );
    return 'ny';
  }
  const { rows: [finns] } = await tx.query(
    'SELECT game_kind, label, table_shape FROM studio.motion_schedules WHERE id = $1 AND version = $2', [id, version],
  );
  const { rows: lagda } = await tx.query(
    `SELECT ${KOLUMNER} FROM studio.motion_schedule_items WHERE schedule_id = $1 AND schedule_version = $2 ORDER BY position`, [id, version],
  );
  const lika = isDeepStrictEqual({ ...finns }, { game_kind: SPEL, label: namn, table_shape: bordsform }) &&
    isDeepStrictEqual(lagda.map((rad) => ({ ...rad })), rader);
  if (!lika) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/** Är versionen låst? En låst version försvinner aldrig. Säger inget om dockan kan spela den. */
export async function schematFinns(db: Las, { id, version }: { id: string; version: number }): Promise<boolean> {
  if (!UUID.test(id) || !arVersion(version)) return false;
  const { rows } = await db.query('SELECT FROM studio.motion_schedules WHERE id = $1 AND version = $2', [id, version]);
  return rows.length > 0;
}
