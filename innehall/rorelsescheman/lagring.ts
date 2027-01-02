// Klippvalen, direktiven och skrivningen av ett rörelseschema. Bara för servern, och bara rollen studio skriver.
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel.
import { isDeepStrictEqual } from 'node:util';
import { innehallshash, type Rad, SakertFel, saktDatabasfel, type Las, type Tx } from '@scout/grund-databas';
import { text } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { PersonFel } from '@scout/innehall-personer/fel';
import type { Personlage } from '@scout/innehall-personer/format';
import { taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
import { sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import { BORDETS_TIDER, listansRad, STANDARD_1 } from './blackjack/standard-1.ts';
import type {
  Andrad, Aterstalld, Borttagen, Borttagning, Direktivsvar, Kartklipp, Klippfoljd, Klippkort, Klippmal, Klippref, Klipptider, Klippuppgift, Klippval, Kortkrav,
  Kortrad, Flyttforslag, Overflytt, Overflyttsvar, Schemarad, Schemasvar, Valfalt, Valrad, Valsvar, Vilandeval, Visatforval,
} from './format.ts';
import { arUppgift, forLanga, hogstMs, ospelbara, passar, provaSchema } from './kontroll.ts';
import { SLUTORD } from './lasbar-rad.ts';
import { rorelseId } from './rorelse-id.ts';
import { type Dealernsval, eftertradaren, klippnyckel, type Listval, provaUrvalet, radenGarAttValja, type Urval, type Urvalsklipp, urvalet } from './urval.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Schemat ligger under blackjack/. Ett annat spel får ett eget argument när det finns. */
const SPEL = 'blackjack';

// Schemat ------------------------------------------------------------------------------------------------------------------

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
const RORELSER = `SELECT v.motion_id AS id, v.version, v.fps, m.action, m.seat, m.hand, m.card, m.direction, m.source_hand,
  v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version, v.frames, v.table_shape
  FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE v.motion_id = ANY ($1::uuid[])`;
type Rorelserad = { id: string; version: number; fps: number } & ReturnType<typeof somRorelse>;

const somRorelse = ({ handling, mal, fran, till, rutor }: Schemarad, bordsform: string) => ({
  action: handling, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null,
  source_hand: sparadKallhand(mal), start_anchor: fran.namn, start_anchor_version: fran.version, end_anchor: till.namn, end_anchor_version: till.version,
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
  calm: rad.lugn ?? false, source_hand: sparadKallhand(rad.mal),
});
const KOLUMNER = `position, level, action, required, motion_id, motion_version, seat, hand, card, direction, choice, frequency,
  description, mood, steerable, suffix, calm, source_hand`;

/** Skriver versionen med sina rader. Falskt när versionen redan finns, och då är inget skrivet. */
async function laggInSchemat(tx: Tx, { id, version, namn, bordsform }: Omit<Schema, 'tider' | 'rader'>, rader: readonly ReturnType<typeof somRad>[]): Promise<boolean> {
  // Skriver någon annan samma version väntar raden på den, och frysSchema läser sedan hela dess schema.
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (id, version) DO NOTHING RETURNING version`,
    [id, version, SPEL, namn, bordsform],
  );
  if (nya.length === 0) return false;
  await tx.query(
    `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, ${KOLUMNER})
    SELECT $1, $2, ${KOLUMNER} FROM jsonb_populate_recordset(NULL::studio.motion_schedule_items, $3::jsonb)`,
    [id, version, JSON.stringify(rader)],
  );
  return true;
}

/**
 * Fryser en version av schemat med alla rader. Allt prövas före första skrivningen. Samma innehåll en gång till ger `fanns`,
 * och annat innehåll på samma version ger inaktuell. En brist ger ogiltigt: i schemat, i vägen från vilan och tillbaka, mot
 * rörelsens egen rad eller mot bordets tider. Rollen webb får inte läsa ankarna, så bara här prövas vägarna.
 */
export async function frysSchema(tx: Tx, schema: Schema): Promise<'ny' | 'fanns'> {
  if (!harRattForm(schema) || !garAttSpela(schema.rader.map(({ rad }) => rad)) || !(await rorelsernaStammer(tx, schema))) throw new SakertFel('ogiltigt', 422);
  const { id, version, namn, bordsform } = schema;
  const rader = schema.rader.map(somRad);
  if (await laggInSchemat(tx, schema, rader)) return 'ny';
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

// Klippvalen och direktiven --------------------------------------------------------------------------------------------------

const inaktuell = (): SakertFel => new SakertFel('inaktuell', 409);
const saknas = (): SakertFel => new SakertFel('saknas', 404);

/** Drivrutinens eget fel kan bära hela raden, också beskrivningen. Det byts mot ett utan värden. */
async function utanVarden<T>(arbete: Promise<T>): Promise<T> {
  try {
    return await arbete;
  } catch (fel) {
    throw fel instanceof SakertFel ? fel : saktDatabasfel(fel);
  }
}
const fraga = async <R extends Rad>(db: Las, sql: string, varden: readonly unknown[]): Promise<R[]> => (await utanVarden(db.query<R>(sql, varden))).rows;

type Kortfalt = {
  action: string; seat: number | null; hand: number | null; card: number | null; direction: 'ut' | 'in' | null; start_anchor: string; end_anchor: string;
  source_hand: number | null;
};
/** Ett klipp utan plats har inget kort. */
const INGEN_PLATS: { readonly [falt in keyof Kortfalt]: null } = {
  action: null, seat: null, hand: null, card: null, direction: null, start_anchor: null, end_anchor: null, source_hand: null,
};
const kortfalt = ({ handling, mal, fran, till }: Klippkort): Kortfalt => ({
  action: handling, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null, start_anchor: fran, end_anchor: till,
  source_hand: sparadKallhand(mal),
});
const malet = ({ seat, hand, card, direction, source_hand }: Kortfalt): Klippmal => ({
  ...(seat === null ? {} : { plats: seat }), ...(hand === null ? {} : { hand }), ...(card === null ? {} : { kort: card }),
  ...(direction === null ? {} : { riktning: direction }), ...(source_hand === null ? {} : { franHand: source_hand }),
});
const kortetUr = (rad: Kortfalt): Klippkort => ({ handling: rad.action, mal: malet(rad), fran: rad.start_anchor, till: rad.end_anchor });
const kortnyckel = (kort: Klippkort): string => JSON.stringify(Object.values(kortfalt(kort)));
/** Kortet som ett klipp är gjort för. */
const egetKort = ({ handling, mal, fran, till }: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>): Klippkort =>
  ({ handling, mal, fran: fran.namn, till: till.namn });

/** Paketets rörelser delar listans fil. En hel film har sitt eget avtryck, och en kedja får ett som räknas ur bitarna. */
const listansAvtryck = ({ kedja }: Schemarad): string =>
  kedja.length === 1 ? kedja[0]!.avtryck : innehallshash(kedja.map(({ avtryck, start, rutor }) => ({ avtryck, start, rutor })));

type Listklipp = { readonly id: string; readonly rad: Schemarad; readonly avtryck: string };
/** En av paketets listor, så som valen räknas mot den. */
export type Paketlista = {
  /** Listans kort med ankarnas versioner. Har vägen flera filmer gäller förvalets. */
  readonly kort: ReadonlyMap<string, NonNullable<Kortkrav['versioner']>>;
  readonly ankare: ReadonlySet<string>;
  /** På rörelsens id. */
  readonly klipp: ReadonlyMap<string, Listklipp>;
  /** På källans avtryck. En film kan stå på flera kort. */
  readonly filmer: ReadonlyMap<string, readonly Listklipp[]>;
};
export function paketlistan(rader: readonly Schemarad[]): Paketlista {
  const klippen = rader.map((rad): Listklipp => ({ id: rorelseId(rad), rad, avtryck: listansAvtryck(rad) }));
  return {
    kort: new Map(
      rader.toSorted((a, b) => Number(a.val === 'forval') - Number(b.val === 'forval'))
        .map((rad) => [kortnyckel(egetKort(rad)), { fran: rad.fran.version, till: rad.till.version }]),
    ),
    ankare: new Set(rader.flatMap(({ fran, till }) => [fran.namn, till.namn])),
    klipp: new Map(klippen.map((ett) => [ett.id, ett])), filmer: Map.groupBy(klippen, ({ avtryck }) => avtryck),
  };
}
/** Dagens lista. Dörrarna tar den som sitt sista argument, och bara proven ger en annan. */
const DAGENS = paketlistan(STANDARD_1);

/** Alla kort och val hos en dealer, också vilande, tillbakadragna och raderade: avtrycket är minnet av ett klipp som är borta. */
export async function lasKlippval(db: Las, dealerId: string): Promise<{ kort: readonly Kortrad[]; val: readonly Valrad[] }> {
  if (!UUID.test(dealerId)) throw new SakertFel('ogiltigt', 422);
  const ordning = 'action, seat, hand, card, direction, start_anchor, end_anchor, source_hand';
  const kort = await fraga<Kortfalt & Pick<Kortrad, 'beskrivning' | 'stamning' | 'lugn' | 'revision'>>(
    db,
    `SELECT ${ordning}, description AS beskrivning, mood AS stamning, calm AS lugn, revision
    FROM studio.clip_cards WHERE dealer_id = $1 ORDER BY ${ordning}`,
    [dealerId],
  );
  type Rorelsen = { motion_id: string; motion_version: number; clip_id: null };
  type Filmen = { motion_id: null; motion_version: null; clip_id: string };
  type Platsen = Kortfalt | { [falt in keyof Kortfalt]: null };
  const val = await fraga<(Rorelsen | Filmen) & Platsen & Omit<Valrad, 'klipp' | 'kort'>>(
    db,
    `SELECT motion_id, motion_version, clip_id, ${ordning}, sha256 AS avtryck, choice AS val, frequency AS "hurOfta", steerable AS styrs, suffix AS slutord,
      description AS beskrivning, mood AS stamning, resting AS vilande, revision,
      CASE WHEN removed_at IS NOT NULL THEN 'raderad' WHEN withdrawn_at IS NOT NULL THEN 'tillbakadragen' ELSE 'kvar' END AS lage
    FROM studio.clip_choices WHERE dealer_id = $1 ORDER BY ${ordning}, id`,
    [dealerId],
  );
  return {
    kort: kort.map((rad) => ({ kort: kortetUr(rad), beskrivning: rad.beskrivning, stamning: rad.stamning, lugn: rad.lugn, revision: rad.revision })),
    val: val.map((rad): Valrad => ({
      klipp: rad.motion_id === null ? { slag: 'film', id: rad.clip_id } : { slag: 'rorelse', id: rad.motion_id, version: rad.motion_version },
      avtryck: rad.avtryck, kort: rad.action === null ? null : kortetUr(rad), val: rad.val, hurOfta: rad.hurOfta, slutord: rad.slutord, styrs: rad.styrs,
      beskrivning: rad.beskrivning, stamning: rad.stamning, vilande: rad.vilande, lage: rad.lage, revision: rad.revision,
    })),
  };
}

type Dealern = { readonly id: string; readonly slag: 'docka' | 'film' };

/**
 * Personens lås delat, om dealern har en, och sedan dealerns ensamt. Allt annat läses efter låsen. En person som raderas nekas
 * här: databasen låter en rad som finns ändras ända tills raderingen är klar. Fick dealern sin person under väntan är den
 * personen inte låst, och då blir svaret inaktuell.
 */
async function taKlippvalslas(tx: Tx, dealerId: string): Promise<Dealern> {
  const las = async (): Promise<Dealern & { person: string | null; lage: Personlage | null }> => {
    const [rad] = await fraga<Dealern & { person: string | null; lage: Personlage | null }>(
      tx,
      `SELECT d.id, d.kind AS slag, d.person_id AS person, p.status AS lage
      FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id WHERE d.id = $1`,
      [dealerId],
    );
    if (!rad) throw saknas();
    return rad;
  };
  const { person } = await las();
  if (person !== null) await utanVarden(taPersonlas(tx, person, 'delat'));
  await utanVarden(taDealerlas(tx, dealerId, 'ensamt'));
  const dealer = await las();
  if (dealer.person !== person) throw inaktuell();
  if (dealer.lage === 'erasing') throw new PersonFel('person_raderas');
  if (dealer.lage === 'erased') throw new PersonFel('raderad');
  return dealer;
}

/**
 * Läser ett filmklipp hos en dealer. innehall/filmklipp äger tabellen, så den som anropar skickar med läsningen. `kanSpelas` är
 * falskt för ett klipp som kartan alltid visar som bortvalt: underkänt, spärrat eller gjort för en annan kamera eller bordsform.
 */
export type LasFilm = (db: Las, val: { id: string; dealerId: string }) =>
  Promise<{ uppgift: Klippuppgift; avtryck: string; underkant: boolean; kanSpelas: boolean } | null>;
type Klippet = { readonly id: string; readonly uppgift: Klippuppgift; readonly avtryck: string; readonly paketets: boolean; readonly underkant: boolean; readonly kanSpelas: boolean };

/** En rörelse med sin källa. Uppgiften är rörelsens egen, och `paketets` säger att ingen dealer äger den. */
const KLIPPRADEN = `v.motion_id AS id, m.action, m.seat, m.hand, m.card, m.direction, m.source_hand, v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version, v.frames AS rutor,
      v.fps AS "bilderPerSekund", v.table_shape AS bordsform, v.rights AS rattighet, f.sha256 AS avtryck, m.dealer_id IS NULL AS paketets
    FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id JOIN studio.assets f ON f.id = v.asset_id`;
type Klippraden = Kortfalt & Pick<Klippuppgift, 'rutor' | 'bilderPerSekund' | 'bordsform' | 'rattighet'> & Pick<Klippet, 'avtryck' | 'paketets'> & {
  id: string; start_anchor_version: string; end_anchor_version: string;
};
const klippetUr = (rad: Klippraden): Klippet => {
  const { id, rutor, bilderPerSekund, bordsform, rattighet, avtryck, paketets } = rad;
  return {
    id, avtryck, paketets, underkant: false, kanSpelas: true,
    uppgift: {
      slag: 'rorelse', handling: rad.action, mal: malet(rad), fran: { namn: rad.start_anchor, version: rad.start_anchor_version },
      till: { namn: rad.end_anchor, version: rad.end_anchor_version }, rutor, bilderPerSekund, bordsform, kamera: null, rattighet,
    },
  };
};

/**
 * Klippet som dealern får välja, annars null. Dockans dealer väljer rörelser och filmdealern filmklipp. En rörelse är paketets
 * eller dealerns egen: på en annan dealers rörelse hade texten i valet inte tömts när den dealerns person raderas.
 */
async function lasKlippet(tx: Tx, dealer: Dealern, klipp: Klippref, lasFilm: LasFilm): Promise<Klippet | null> {
  if ((dealer.slag === 'film') !== (klipp.slag === 'film')) return null;
  if (klipp.slag === 'film') {
    const film = await utanVarden(lasFilm(tx, { id: klipp.id, dealerId: dealer.id }));
    return film && { ...film, id: klipp.id, paketets: false };
  }
  const [rad] = await fraga<Klippraden>(
    tx,
    `SELECT ${KLIPPRADEN} WHERE v.motion_id = $1 AND v.version = $2 AND (m.dealer_id IS NULL OR m.dealer_id = $3)`,
    [klipp.id, klipp.version, dealer.id],
  );
  return rad ? klippetUr(rad) : null;
}

/** Raden i dagens lista för en av paketets rörelser, och källans avtryck i dag. Avtrycket är null när listan inte har rörelsen. */
const dagens = ({ id, avtryck, paketets }: Klippet, paket: Paketlista): { readonly lista: Schemarad | null; readonly avtryck: string | null } => {
  const lista = paketets ? paket.klipp.get(id) ?? null : null;
  return { lista: lista?.rad ?? null, avtryck: paketets ? lista?.avtryck ?? null : avtryck };
};

const kortText = (v: string | null | undefined, hogst: number): boolean => v === null || v === undefined || (text(hogst)(v) === null && !v.includes('\0'));
const arRevision = (v: number | null): boolean => v === null || (Number.isSafeInteger(v) && v >= 1);
/** Utelämnat ändras inte, och null tömmer. */
const eller = <T>(nytt: T | undefined, gammalt: T): T => (nytt === undefined ? gammalt : nytt);

// Valen som följer listan --------------------------------------------------------------------------------------------------------

const RANG: Readonly<Record<Klippval, number>> = { forval: 0, variant: 1, bortvald: 2 };
/** Raden när ett annat klipp tar över. Databasen räknar också vilande förval, så den blir variant i samma ändring. */
const vilad = (rad: Valrad): Valrad => ({ ...rad, val: rad.val === 'forval' ? 'variant' : rad.val, vilande: true, revision: rad.revision + 1 });

/** `egen` är raden som klippet redan har. Den vilar, och `som` är den som den blir. */
type Arv = { readonly fran: Valrad; readonly egen: Valrad | null; readonly som: Valrad };
/** Har den vilande raden samma innehåll som valet, så som `vilad` lämnar det? Då är det den som valet flyttades från. */
const arKopia = (rad: Valrad, egen: Valrad): boolean => {
  const det = ({ hurOfta, slutord, styrs, beskrivning, stamning }: Valrad): Valfalt => ({ hurOfta, slutord, styrs, beskrivning, stamning });
  return vilad(rad).val === egen.val && isDeepStrictEqual(det(rad), det(egen));
};
/**
 * Klippen i dagens lista som tar över ett val vars eget klipp inte står där, det närmaste först:
 *
 * - **Samma film under ett annat id.** Id:t räknas också ur vägen, så en film som har tolkats om är en ny rörelse. Den ska ligga på
 *   kortet där valet ligger, eller ha en rad som vilar: då har filmen fått tillbaka sitt id. Är valet raderat eller tillbakadraget är
 *   filmen borta på varje kort.
 * - **Ett klipp på samma kort med en rad som vilar.** Filmen är tillbaka, och klippet som tog över valet är utbytt. Var klippet
 *   bortvalt får det bara ett bortval: en film som ägaren har sagt nej till börjar aldrig spelas av sig själv.
 *
 * Ett klipp med ett val som inte vilar har alltid det. En egen rörelse har sin egen fils avtryck, som aldrig står i listan, och den
 * byts aldrig ut.
 */
async function lasArvet(db: Las, val: readonly Valrad[], paket: Paketlista): Promise<readonly Arv[]> {
  const perId = new Map(val.map((rad) => [rad.klipp.id, rad]));
  const vilarDen = (rad: Valrad | undefined): rad is Valrad => rad !== undefined && rad.vilande && rad.lage === 'kvar';
  const vilar = Map.groupBy(
    [...paket.klipp.values()].flatMap(({ id, avtryck }) => {
      const rad = perId.get(id);
      return vilarDen(rad) && rad.avtryck === avtryck ? [rad] : [];
    }),
    ({ kort }) => kort && kortnyckel(kort),
  );
  const mojliga = val
    .filter(({ klipp, avtryck }) => klipp.slag === 'rorelse' && paket.klipp.get(klipp.id)?.avtryck !== avtryck)
    .flatMap((fran): { fran: Valrad; id: string; steg: number }[] => {
      const filmens = paket.filmer.get(fran.avtryck) ?? [];
      if (fran.lage !== 'kvar') return filmens.filter(({ id }) => !perId.has(id) || vilarDen(perId.get(id))).map(({ id }) => ({ fran, id, steg: 0 }));
      if (fran.vilande || fran.kort === null) return [];
      const nyckel = kortnyckel(fran.kort);
      return [
        ...filmens.flatMap(({ id, rad, avtryck }) => {
          const egen = perId.get(id);
          const pa = kortnyckel(egetKort(rad)) === nyckel;
          return (egen ? vilarDen(egen) && egen.avtryck === avtryck : pa) ? [{ fran, id, steg: pa ? 1 : 2 }] : [];
        }),
        ...(vilar.get(nyckel) ?? []).filter((egen) => egen.val !== 'bortvald' || fran.val === 'bortvald')
          .map((egen) => ({ fran, id: egen.klipp.id, steg: arKopia(fran, egen) ? 3 : 4 })),
      ];
    })
    .toSorted((a, b) => a.steg - b.steg || RANG[a.fran.val] - RANG[b.fran.val]);
  if (mojliga.length === 0) return [];
  const paketets = new Map((await fraga<{ id: string; version: number }>(
    db,
    `SELECT v.motion_id AS id, max(v.version) AS version FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE v.motion_id = ANY ($1::uuid[]) AND m.dealer_id IS NULL GROUP BY v.motion_id`,
    [[...new Set(mojliga.flatMap(({ fran, id }) => [fran.klipp.id, id]))]],
  )).map(({ id, version }) => [id, version]));
  // En rad per klipp, och ett val går bara till ett. En borttagen film är borta under vart och ett av sina id:n.
  const tagna = new Set<string | Valrad>();
  return mojliga.flatMap(({ fran, id, steg }): Arv[] => {
    const version = paketets.get(id);
    if (version === undefined || (steg > 2 && !paketets.has(fran.klipp.id)) || tagna.has(id) || tagna.has(fran)) return [];
    tagna.add(id);
    if (fran.lage === 'kvar') tagna.add(fran);
    const egen = perId.get(id) ?? null;
    // Summan ändras när någon av raderna gör det, så en gammal skärm har aldrig rätt revision.
    const revision = fran.revision + (egen?.revision ?? 0);
    return [{ fran, egen, som: { ...fran, klipp: egen?.klipp ?? { slag: 'rorelse', id, version }, avtryck: paket.klipp.get(id)!.avtryck, revision } }];
  });
}

/** Dealerns kort och val som de gäller med dagens lista. Inget skrivs: att ett paket läggs in rör aldrig valen. */
async function lasMedArvet(db: Las, dealerId: string, paket: Paketlista): Promise<Dealernsval & { readonly arvet: readonly Arv[] }> {
  const { kort, val } = await lasKlippval(db, dealerId);
  const arvet = await lasArvet(db, val, paket);
  const nya = new Set(arvet.map(({ som }) => som.klipp.id));
  const foljer = new Set(arvet.flatMap(({ fran }) => (fran.lage === 'kvar' ? [fran] : [])));
  return { kort, arvet, val: [...val.filter(({ klipp }) => !nya.has(klipp.id)).map((rad) => (foljer.has(rad) ? vilad(rad) : rad)), ...arvet.map(({ som }) => som)] };
}

/**
 * Samma sak före en ändring, under dealerns lås. Ett val som följer med skrivs först på klippet som det gäller. `borta` är raderna för
 * klipp som har en borttagen film: de finns inte i databasen och går aldrig att skriva.
 */
async function taKlippvalen(tx: Tx, dealerId: string, paket: Paketlista): Promise<Dealernsval & { readonly borta: ReadonlySet<Valrad> }> {
  const { kort, val, arvet } = await lasMedArvet(tx, dealerId, paket);
  for (const { fran, egen, som } of arvet.filter((arv) => arv.fran.lage === 'kvar')) {
    await skrivVal(tx, dealerId, { fore: fran, efter: vilad(fran) });
    await skrivVal(tx, dealerId, { fore: egen, efter: som });
  }
  return { kort, val, borta: new Set(arvet.flatMap(({ fran, som }) => (fran.lage === 'kvar' ? [] : [som]))) };
}

// Ett val i taget ---------------------------------------------------------------------------------------------------------------

type NyttKlippval = {
  readonly dealerId: string; readonly klipp: Klippref; readonly revision: number | null; readonly kort?: Klippkort; readonly val?: Klippval | null;
  readonly visatForval?: Visatforval | null;
} & Partial<Valfalt>;

const arSparat = ({ klipp, revision }: Visatforval): boolean => UUID.test(klipp.id) && (klipp.slag === 'film' || arVersion(klipp.version)) && arRevision(revision);
const valetHarRattForm = ({ dealerId, klipp, revision, val, kort, visatForval, slutord, beskrivning, stamning }: NyttKlippval): boolean =>
  UUID.test(dealerId) && arSparat({ klipp, revision }) && (!visatForval || arSparat(visatForval)) &&
  !(val === null && kort !== undefined) && (slutord === null || slutord === undefined || SLUTORD.test(slutord)) &&
  kortText(beskrivning, 500) && kortText(stamning, 40);

const sammaKlipp = (a: Klippref, b: Klippref): boolean =>
  a.slag === b.slag && a.id === b.id && (a.slag === 'film' || b.slag === 'film' || a.version === b.version);

/** Ett klipp på ett kort, som kartan har det. */
type Kortklipp = Pick<Kartklipp, 'klipp' | 'uppgift' | 'val' | 'rad' | 'garAttValja'>;

/**
 * Det som kortet kräver av klippet, till `passar`. `pa` är kortets klipp. Dockans ankarversioner kommer ur listan. Finns kortet inte
 * där, och för en film, kommer de och kameran ur det andra klippet på kortet som är förval med en egen rad som gäller. Utan ett
 * sådant ställs inget av de kraven.
 *
 * Kartan och servern räknar med samma funktion, så för ett klipp med `garAttValja` är ett kort som lyser ett kort som servern tar
 * emot. Alla andra klipp nekas på varje kort, vad kravet än säger.
 */
export function kortkravet(kort: Klippkort, klipp: Klippref, pa: readonly Kortklipp[], paket: Paketlista = DAGENS): Kortkrav {
  const listans = klipp.slag === 'rorelse' ? paket.kort.get(kortnyckel(kort)) : undefined;
  const forval = listans ? undefined : pa.find((ett) => ett.val === 'forval' && ett.rad?.val === 'forval' && ett.garAttValja && !sammaKlipp(ett.klipp, klipp))?.uppgift;
  return {
    handling: kort.handling, mal: kort.mal, fran: kort.fran, till: kort.till, bordsform: MATT.form, kamera: forval?.kamera ?? null, hogstMs: hogstMs(kort, BORDETS_TIDER),
    versioner: listans ?? (forval ? { fran: forval.fran.version, till: forval.till.version } : null),
  };
}

/** Ett annat klipps förval på kortet, också ett som inte spelas. Databasen har högst ett. */
const annatForval = (val: readonly Valrad[], klipp: Klippref, kort: Klippkort): Valrad | null =>
  val.find((rad) => rad.val === 'forval' && rad.lage !== 'raderad' && rad.kort && kortnyckel(rad.kort) === kortnyckel(kort) && !sammaKlipp(rad.klipp, klipp)) ?? null;

/** Räknas raden? Inte när den vilar, är tillbakadragen eller raderad, eller när källan är utbytt. Samma regel som i `urvalet`. */
const raknas = (rad: Valrad, klippet: Klippet, paket: Paketlista): boolean => !rad.vilande && radenGarAttValja(dagens(klippet, paket).avtryck, rad);

/** Förvalet på raden som ett av kortets klipp, om det gäller. Ett som aldrig spelas ställer inga krav, men måste ändå lämna plats för ett nytt. */
async function omDetGaller(tx: Tx, dealer: Dealern, rad: Valrad | null, lasFilm: LasFilm, paket: Paketlista): Promise<readonly Kortklipp[]> {
  const klippet = rad && (await lasKlippet(tx, dealer, rad.klipp, lasFilm));
  return rad && klippet && klippet.kanSpelas && raknas(rad, klippet, paket) ? [{ klipp: rad.klipp, uppgift: klippet.uppgift, val: 'forval', rad, garAttValja: true }] : [];
}

/** Är förvalet på kortet det som skärmen visade? `galler` är det andra klippet som gäller som förval där nu, om det finns. */
const visadesRatt = (visat: Visatforval | null | undefined, [galler]: readonly Kortklipp[], val: readonly Valrad[]): boolean => {
  if (visat === undefined) return true;
  if (galler && !(visat && sammaKlipp(visat.klipp, galler.klipp))) return false;
  return visat === null || (val.find((rad) => sammaKlipp(rad.klipp, visat.klipp))?.revision ?? null) === visat.revision;
};

/** Kolumnerna som säger när och vem. `kvar` har inga, för inget läge går tillbaka. */
const LAGETS: Readonly<Record<Borttagning['lage'], string>> = { tillbakadragen: 'withdrawn', raderad: 'removed' };

/** Skriver raden som den blev. `borttagen` står med när läget ändras, och då sparas när och vem i samma sats. */
async function skrivVal(tx: Tx, dealerId: string, { fore, efter }: Andrad<Valrad>, borttagen?: Pick<Borttagning, 'lage' | 'av'>): Promise<void> {
  const { klipp, avtryck, kort } = efter;
  const [motion_id, motion_version, clip_id] = klipp.slag === 'rorelse' ? [klipp.id, klipp.version, null] : [null, null, klipp.id];
  const falt = {
    ...(kort ? kortfalt(kort) : INGEN_PLATS), choice: efter.val, frequency: efter.hurOfta, steerable: efter.styrs, suffix: efter.slutord,
    description: efter.beskrivning, mood: efter.stamning, resting: efter.vilande, revision: efter.revision,
    ...(borttagen && { [`${LAGETS[borttagen.lage]}_by`]: borttagen.av }),
  };
  const [namn, varden] = [Object.keys(falt), Object.values(falt)];
  const tiden = borttagen ? [`${LAGETS[borttagen.lage]}_at`] : [];
  const nyckel = [dealerId, motion_id, motion_version, clip_id];
  if (fore) {
    await fraga(
      tx,
      `UPDATE studio.clip_choices SET ${[...namn.map((ett, nr) => `${ett} = $${nr + 5}`), ...tiden.map((ett) => `${ett} = now()`)].join(', ')}
      WHERE dealer_id = $1 AND (motion_id = $2 AND motion_version = $3 OR clip_id = $4)`,
      [...nyckel, ...varden],
    );
    return;
  }
  await fraga(
    tx,
    `INSERT INTO studio.clip_choices (dealer_id, motion_id, motion_version, clip_id, sha256, ${[...namn, ...tiden].join(', ')})
    VALUES ($1, $2, $3, $4, $5, ${[...namn.map((_, nr) => `$${nr + 6}`), ...tiden.map(() => 'now()')].join(', ')})`,
    [...nyckel, avtryck, ...varden],
  );
}

/**
 * Sparar ett val, en flytt eller ett bortval. En flytt är ett val med ett annat `kort`. Utelämnade fält ändras inte, och
 * `revision` är null när raden inte finns än. `val: null` tar bort valet: listans val på listans kort, och bortvalt för ett
 * klipp som listan saknar. Har kortet ett annat förval som gäller blir klippet variant.
 *
 * `visatForval` är förvalet som skärmen visade på kortet som klippet hamnar på, och null när det inte hade något. Har ett annat klipp
 * tagit platsen, eller har det visade ändrats, blir svaret inaktuell. Utelämnat prövas det inte.
 *
 * Svaret bär varje ändrad rad som den var och som den blev, klippet först. `aterstallKlippval` tar tillbaka dem. Är raden redan
 * som begärt är svaret `oforandrat` med raden som den är, också när revisionen eller `visatForval` är gammalt.
 *
 * Ett okänt klipp, en annan dealers klipp och ett okänt kort ger saknas. En gammal revision, en rad som är tillbakadragen eller
 * raderad, en rörelse som inte finns i dagens lista, och förval eller variant på ett underkänt klipp ger inaktuell. Raderas
 * personen blir det PersonFel.
 */
export async function sparaKlippval(tx: Tx, ny: NyttKlippval, lasFilm: LasFilm, paket: Paketlista = DAGENS): Promise<Valsvar> {
  const { dealerId, klipp } = ny;
  if (!valetHarRattForm(ny)) throw new SakertFel('ogiltigt', 422);
  const dealer = await taKlippvalslas(tx, dealerId);
  const klippet = await lasKlippet(tx, dealer, klipp, lasFilm);
  if (!klippet) throw saknas();
  const { uppgift } = klippet;
  const { lista, avtryck } = dagens(klippet, paket);

  const sparat = await taKlippvalen(tx, dealerId, paket);
  const fore = sparat.val.find((rad) => sammaKlipp(rad.klipp, klipp)) ?? null;
  if (avtryck === null || !radenGarAttValja(avtryck, fore)) throw inaktuell();

  const eget = egetKort(uppgift);
  const onskat = ny.kort ?? (ny.val === null && lista ? eget : fore?.kort ?? eget);
  if (kortnyckel(onskat) !== kortnyckel(eget) && !arKant(onskat, sparat, paket)) throw saknas();
  const kort = kortetUr(kortfalt(onskat));
  const gammalt = annatForval(sparat.val, klipp, kort);
  const gallande = await omDetGaller(tx, dealer, gammalt, lasFilm, paket);
  const standard = lista?.val === 'forval' && gallande.length > 0 ? 'variant' : lista?.val ?? 'bortvald';
  const val = ny.val === null ? standard : ny.val ?? fore?.val;
  if (klippet.underkant && val !== undefined && val !== 'bortvald') throw inaktuell();
  const arVariant = val === 'variant';
  if (val === undefined || (!arVariant && (ny.hurOfta ?? ny.slutord ?? null) !== null)) throw new SakertFel('ogiltigt', 422);

  const efter: Valrad = {
    klipp: fore?.klipp ?? klipp, avtryck, kort, val,
    hurOfta: arVariant ? eller(ny.hurOfta, fore?.hurOfta ?? null) : null, slutord: arVariant ? eller(ny.slutord, fore?.slutord ?? null) : null,
    styrs: ny.styrs ?? fore?.styrs ?? false, beskrivning: eller(ny.beskrivning, fore?.beskrivning ?? null), stamning: eller(ny.stamning, fore?.stamning ?? null),
    vilande: false, lage: 'kvar', revision: (fore?.revision ?? 0) + 1,
  };
  if (fore && isDeepStrictEqual({ ...efter, revision: fore.revision }, fore)) return { utfall: 'oforandrat', andrade: [{ fore, efter: fore }] };
  if (ny.revision !== (fore?.revision ?? null) || !visadesRatt(ny.visatForval, gallande, sparat.val)) throw inaktuell();

  const besked = val === 'bortvald' ? [] : passar(uppgift, kortkravet(kort, klipp, gallande, paket));
  if (besked.length > 0) return { utfall: 'passar_inte', besked };

  const andrade: Andrad<Valrad>[] = [{ fore, efter }];
  if (val === 'forval' && gammalt) andrade.push({ fore: gammalt, efter: { ...gammalt, val: 'variant', revision: gammalt.revision + 1 } });
  // Det gamla förvalet först: databasen har aldrig två på samma kort.
  for (const andrad of andrade.toReversed()) await skrivVal(tx, dealerId, andrad);
  return { utfall: 'sparat', andrade };
}

/** En eller två rader om var sitt klipp, med högst ett förval på varje kort. */
const aterstallningenHarRattForm = (dealerId: string, rader: readonly Aterstalld[]): boolean => {
  const [forsta, andra, ...fler] = rader;
  return forsta !== undefined && fler.length === 0 &&
    rader.every((rad) => valetHarRattForm({ ...rad, dealerId }) && (rad.val === 'variant' || (rad.hurOfta ?? rad.slutord) === null)) &&
    !(andra && (sammaKlipp(forsta.klipp, andra.klipp) || (forsta.val === 'forval' && andra.val === 'forval' && kortnyckel(forsta.kort) === kortnyckel(andra.kort))));
};

/** Tar raden förvalets plats på ett kort där den andra raden är förval nu? */
const tarPlatsen = ({ efter }: Andrad<Valrad>, { fore }: Andrad<Valrad>): boolean =>
  efter.val === 'forval' && fore?.val === 'forval' && efter.kort !== null && fore.kort !== null && kortnyckel(efter.kort) === kortnyckel(fore.kort);

/**
 * Ångrar ett val eller en flytt: raderna i svaret blir som de var, alla eller ingen. Varje rad står med alla fält och revisionen
 * som den fick av trycket. Ett klipp som inte hade någon rad står med kortet och valet som kartan visade, och tomma fält. Svaret
 * bär varje rad i begäran, i dess ordning. Är alla redan som begärt är svaret `oforandrat`, också när revisionerna är gamla. Allt
 * prövas under dealerns lås före första skrivningen, och passar en rad inte sparas ingen.
 *
 * Inget annat än raderna i begäran ändras, så ett annat klipp som har blivit förval på kortet ger inaktuell. Det gör också en gammal
 * revision, en raderad rad, och förval eller variant på ett underkänt klipp. Inget väcks: en rad som vilar, är tillbakadragen eller
 * har en utbytt källa får bara tillbaka förvalet som den andra raden tog. Ett okänt klipp, en annan dealers klipp och ett okänt kort
 * ger saknas. Det som inte kan komma ur ett tryck är ogiltigt: samma klipp två gånger, och två förval på samma kort eller som byter
 * plats med varandra.
 */
export async function aterstallKlippval(
  tx: Tx, { dealerId, rader }: { readonly dealerId: string; readonly rader: readonly Aterstalld[] }, lasFilm: LasFilm, paket: Paketlista = DAGENS,
): Promise<Valsvar> {
  if (!aterstallningenHarRattForm(dealerId, rader)) throw new SakertFel('ogiltigt', 422);
  const dealer = await taKlippvalslas(tx, dealerId);
  const sparat = await taKlippvalen(tx, dealerId, paket);
  const byten: { readonly klippet: Klippet; readonly kort: Klippkort; readonly fore: Valrad; readonly efter: Valrad }[] = [];
  for (const { klipp, kort: onskat, val, hurOfta, slutord, styrs, beskrivning, stamning } of rader) {
    const klippet = await lasKlippet(tx, dealer, klipp, lasFilm);
    if (!klippet || (kortnyckel(onskat) !== kortnyckel(egetKort(klippet.uppgift)) && !arKant(onskat, sparat, paket))) throw saknas();
    const fore = sparat.val.find((rad) => sammaKlipp(rad.klipp, klipp));
    if (!fore || fore.lage === 'raderad' || sparat.borta.has(fore)) throw inaktuell();
    const kort = kortetUr(kortfalt(onskat));
    const blir: Valrad = { ...fore, kort, val, hurOfta, slutord, styrs, beskrivning, stamning };
    byten.push({ klippet, kort, fore, efter: isDeepStrictEqual(blir, fore) ? fore : { ...blir, revision: fore.revision + 1 } });
  }
  const andrade = byten.map(({ fore, efter }): Andrad<Valrad> => ({ fore, efter }));
  const nya = byten.filter(({ fore, efter }) => efter !== fore);
  if (nya.length === 0) return { utfall: 'oforandrat', andrade };
  if (byten.some(({ fore }, nr) => fore.revision !== rader[nr]!.revision)) throw inaktuell();
  const [forsta, andra] = nya;
  const andraForst = andra !== undefined && tarPlatsen(forsta!, andra);
  if (andraForst && tarPlatsen(andra, forsta!)) throw new SakertFel('ogiltigt', 422);

  const blir = sparat.val.map((rad) => byten.find(({ fore }) => fore === rad)?.efter ?? rad);
  for (const byte of nya) {
    const { klippet, kort, fore, efter } = byte;
    if (klippet.underkant && efter.val !== 'bortvald') throw inaktuell();
    const tillbaka = fore.val === 'variant' && isDeepStrictEqual({ ...fore, val: 'forval', revision: efter.revision }, efter) &&
      nya.some((annat) => annat !== byte && tarPlatsen(byte, annat));
    if (!raknas(fore, klippet, paket) && !tillbaka) throw inaktuell();
    if (efter.val === 'forval' && annatForval(blir, efter.klipp, kort)) throw inaktuell();
  }
  for (const { klippet, kort, efter } of nya) {
    if (efter.val === 'bortvald' || !raknas(efter, klippet, paket)) continue;
    const gallande = await omDetGaller(tx, dealer, annatForval(blir, efter.klipp, kort), lasFilm, paket);
    const besked = passar(klippet.uppgift, kortkravet(kort, efter.klipp, gallande, paket));
    if (besked.length > 0) return { utfall: 'passar_inte', besked };
  }

  // Raden som lämnar platsen före den som tar den: databasen har aldrig två förval på samma kort.
  for (const byte of andraForst ? nya.toReversed() : nya) await skrivVal(tx, dealerId, byte);
  return { utfall: 'sparat', andrade };
}

const TOMMA_FALT: Valfalt = { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null };
/** Raden som ett klipp utan rad får, innan den ändras: kortet och valet som kartan visar. */
const nyRad = ({ klipp, kort, val }: Kartklipp, avtryck: string): Valrad => ({ klipp, avtryck, kort, val, ...TOMMA_FALT, vilande: false, lage: 'kvar', revision: 0 });
const sammaFoljd = (a: Klippfoljd, b: Klippfoljd): boolean =>
  a.slag === 'tar-over' && b.slag === 'tar-over' ? sammaKlipp(a.klipp, b.klipp) : a.slag === b.slag;

/**
 * Drar tillbaka ett klipp eller raderar det för gott, hos den här dealern. Ett tillbakadraget går att radera, men aldrig tvärtom.
 * `kartan` läses under dealerns lås: `lasDealernsRorelser` eller `lasDealernsFilmklipp`. Saknar klippet rad skrivs den med kortet
 * och valet som kartan visar. Raderingen tömmer beskrivning, stämning och slutord i samma sats. Kortets direktiv står kvar.
 *
 * Ett förval blir variant, för databasens regel om ett förval per kort räknar också tillbakadragna och vilande rader. Är det
 * förvalet som gäller följer `eftertradaren`. Listans eget förval behöver ingen rad. Är `vantad` med och följden en annan blir
 * svaret inaktuell. Svaret bär varje ändrad rad som den var och som den blev, klippet först.
 *
 * Är klippet redan i det begärda läget är svaret `oforandrat`, också när revisionen är gammal. Annars ger en gammal revision
 * inaktuell, och det gör också ett raderat klipp som ska dras tillbaka och ett klipp utan rad som kartan inte längre visar. Ett
 * okänt klipp och en annan dealers ger samma saknas. Raderas personen blir det PersonFel.
 *
 * Bara raderna ändras. Den som anropar begär bort filerna, för den här mappen når varken bakningarna eller filerna.
 */
export async function taBortKlipp(
  tx: Tx, val: Borttagning, las: { readonly film: LasFilm; readonly kartan: (db: Las) => Promise<readonly Kartklipp[]> }, paket: Paketlista = DAGENS,
): Promise<Borttagen> {
  const { dealerId, klipp, revision, lage, av, vantad } = val;
  if (!UUID.test(dealerId) || !UUID.test(av) || !arSparat({ klipp, revision }) || !Object.hasOwn(LAGETS, lage)) throw new SakertFel('ogiltigt', 422);
  const dealer = await taKlippvalslas(tx, dealerId);
  const klippet = await lasKlippet(tx, dealer, klipp, las.film);
  if (!klippet) throw saknas();

  const sparat = await taKlippvalen(tx, dealerId, paket);
  const radenFor = (ett: Klippref): Valrad | null => sparat.val.find((rad) => sammaKlipp(rad.klipp, ett)) ?? null;
  const fore = radenFor(klipp);
  if (fore?.lage === lage) return { utfall: 'oforandrat', andrade: [{ fore, efter: fore }], foljd: { slag: 'inget' } };
  if (fore?.lage === 'raderad' || (fore && sparat.borta.has(fore)) || revision !== (fore?.revision ?? null)) throw inaktuell();

  const kartan = await utanVarden(las.kartan(tx));
  const pa = kartan.find((ett) => sammaKlipp(ett.klipp, klipp));
  const foljd = eftertradaren(kartan, klipp);
  // Finns rörelsen inte i dagens lista är filens avtryck det enda som finns att minnas.
  const innan = fore ?? (pa && nyRad(pa, dagens(klippet, paket).avtryck ?? klippet.avtryck));
  if (!innan || (vantad && !sammaFoljd(foljd, vantad))) throw inaktuell();

  const texterna = lage === 'raderad' ? { slutord: null, beskrivning: null, stamning: null } : {};
  const efter: Valrad = { ...innan, ...texterna, val: innan.val === 'forval' ? 'variant' : innan.val, lage, revision: innan.revision + 1 };
  const foljande: Andrad<Valrad>[] = [];
  const ny = foljd.slag === 'tar-over' ? kartan.find((ett) => sammaKlipp(ett.klipp, foljd.klipp)) : undefined;
  if (ny?.kort && !ny.viker) {
    // En rad som vilar eller har en utbytt källa kan hålla platsen fast den aldrig spelas.
    const gammalt = annatForval(sparat.val.filter((rad) => rad !== fore), ny.klipp, ny.kort);
    if (gammalt) foljande.push({ fore: gammalt, efter: { ...gammalt, val: 'variant', revision: gammalt.revision + 1 } });
    const egen = radenFor(ny.klipp);
    const nyaKlippet = egen ? null : await lasKlippet(tx, dealer, ny.klipp, las.film);
    const blir = egen ?? nyRad(ny, dagens(nyaKlippet!, paket).avtryck!);
    foljande.push({ fore: egen, efter: { ...blir, val: 'forval', hurOfta: null, slutord: null, revision: blir.revision + 1 } });
  }
  // Klippet först och efterträdaren sist: databasen har aldrig två förval på samma kort.
  await skrivVal(tx, dealerId, { fore, efter }, { lage, av });
  for (const andrad of foljande) await skrivVal(tx, dealerId, andrad);
  return { utfall: 'sparat', andrade: [{ fore, efter }, ...foljande], foljd };
}

/**
 * Sparar hela direktivet på ett kort: beskrivning, stämning och lugn. Det hör till kortet, inte till ett klipp, och står kvar när
 * klippen byts. Felen och `oforandrat` är desamma som i `sparaKlippval`.
 */
export async function sparaDirektiv(tx: Tx, ny: Omit<Kortrad, 'revision'> & { dealerId: string; revision: number | null }, paket: Paketlista = DAGENS): Promise<Direktivsvar> {
  const { dealerId, revision, beskrivning, stamning, lugn } = ny;
  if (!UUID.test(dealerId) || !arRevision(revision) || !kortText(beskrivning, 500) || !kortText(stamning, 40)) throw new SakertFel('ogiltigt', 422);
  await taKlippvalslas(tx, dealerId);
  const sparat = await lasKlippval(tx, dealerId);
  const nyckel = kortnyckel(ny.kort);
  if (!arKant(ny.kort, sparat, paket)) throw saknas();
  const fore = sparat.kort.find((rad) => kortnyckel(rad.kort) === nyckel) ?? null;
  const kort = kortetUr(kortfalt(ny.kort));
  const efter: Kortrad = { kort, beskrivning, stamning, lugn, revision: (fore?.revision ?? 0) + 1 };
  if (fore && isDeepStrictEqual({ ...efter, revision: fore.revision }, fore)) return { utfall: 'oforandrat', andrad: { fore, efter: fore } };
  if (revision !== (fore?.revision ?? null)) throw inaktuell();

  const varden = [dealerId, ...Object.values(kortfalt(kort)), beskrivning, stamning, lugn, efter.revision];
  await fraga(
    tx,
    fore
      ? `UPDATE studio.clip_cards SET description = $10, mood = $11, calm = $12, revision = $13
        WHERE dealer_id = $1 AND action = $2 AND seat IS NOT DISTINCT FROM $3 AND hand IS NOT DISTINCT FROM $4 AND card IS NOT DISTINCT FROM $5
          AND direction IS NOT DISTINCT FROM $6 AND start_anchor = $7 AND end_anchor = $8 AND source_hand IS NOT DISTINCT FROM $9`
      : `INSERT INTO studio.clip_cards (dealer_id, action, seat, hand, card, direction, start_anchor, end_anchor, source_hand, description, mood, calm, revision)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    varden,
  );
  return { utfall: 'sparat', andrad: { fore, efter } };
}

/**
 * Kortet är en uppgift i spelet mellan två av listans ankare, också ett hål som listan saknar klipp för, eller så har dealern
 * redan en rad på det. Raderingen av en person tömmer inte handlingen och ankarna, så de får aldrig vara fri text ur en begäran.
 */
function arKant(onskat: Klippkort, { kort, val }: Dealernsval, paket: Paketlista): boolean {
  const nyckel = kortnyckel(onskat);
  return paket.kort.has(nyckel) || (arUppgift(onskat) && paket.ankare.has(onskat.fran) && paket.ankare.has(onskat.till)) ||
    [...kort, ...val].some((rad) => rad.kort !== null && kortnyckel(rad.kort) === nyckel);
}

// Dealerns eget schema -----------------------------------------------------------------------------------------------------

type Dealerlista = { readonly dealerId: string; readonly lista: { readonly id: string; readonly version: number } };

/**
 * Listans rörelser i ordning, och sedan dealerns: den senaste versionen av varje egen rörelse och allt som har ett val. En annan
 * dealers rörelse är aldrig med. En egen rörelse utan val är ny, och ett bortval är ett underkännande. Paketets är godkända med
 * sin lista.
 */
async function lasUnderlaget(db: Las, { dealerId, lista }: Dealerlista, { val }: Dealernsval, paket: Paketlista): Promise<readonly Urvalsklipp[]> {
  const valda = val.flatMap(({ klipp }) => (klipp.slag === 'rorelse' ? [klipp] : []));
  type Listraden = { niva: number } & Listval;
  type Utanfor = { [falt in keyof Listraden]: null };
  const rader = await fraga<Klippraden & { version: number } & (Listraden | Utanfor)>(
    db,
    `SELECT l.level AS niva, l.choice AS val, l.frequency AS "hurOfta", l.suffix AS slutord, l.description AS beskrivning, l.mood AS stamning,
      l.steerable AS styrs, l.calm AS lugn, v.version, ${KLIPPRADEN}
    LEFT JOIN studio.motion_schedule_items l ON l.schedule_id = $2 AND l.schedule_version = $3 AND l.motion_id = v.motion_id AND l.motion_version = v.version
    WHERE (m.dealer_id IS NULL OR m.dealer_id = $1) AND (
      l.position IS NOT NULL
      OR EXISTS (SELECT FROM unnest($4::uuid[], $5::integer[]) AS c (id, version) WHERE c.id = v.motion_id AND c.version = v.version)
      OR m.dealer_id = $1 AND NOT EXISTS (SELECT FROM studio.motion_versions n WHERE n.motion_id = v.motion_id AND n.version > v.version)
    )
    ORDER BY l.position NULLS LAST, v.motion_id, v.version`,
    [dealerId, lista.id, lista.version, valda.map(({ id }) => id), valda.map(({ version }) => version)],
  );
  return rader.map((rad): Urvalsklipp => {
    const klipp: Klippref = { slag: 'rorelse', id: rad.id, version: rad.version };
    const klippet = klippetUr(rad);
    const { uppgift, paketets } = klippet;
    const { lista: dagensRad, avtryck } = dagens(klippet, paket);
    const egen = val.find((ett) => sammaKlipp(ett.klipp, klipp));
    return {
      klipp, uppgift, avtryck,
      granskning: paketets || (egen && egen.val !== 'bortvald') ? 'godkand' : egen ? 'underkand' : 'ny',
      niva: rad.niva ?? dagensRad?.niva ?? 1,
      listans: rad.niva === null ? null : {
        val: rad.val, hurOfta: rad.hurOfta, slutord: rad.slutord, beskrivning: rad.beskrivning, stamning: rad.stamning, styrs: rad.styrs, lugn: rad.lugn,
      },
    };
  });
}

const provaListan = ({ dealerId, lista }: Dealerlista): void => {
  if (!UUID.test(dealerId) || !UUID.test(lista.id) || !arVersion(lista.version)) throw new SakertFel('ogiltigt', 422);
};

/**
 * Listans rörelser och dealerns egna, med det som gäller och det som följer med nästa låsta version. Samma räkning som
 * `frysDealernsSchema`, så kartan visar det som låses. En okänd lista ger saknas. Dockans lista ger `lasDockansLista` i innehall/scener.
 */
export async function lasDealernsRorelser(db: Las, val: Dealerlista, paket: Paketlista = DAGENS): Promise<readonly Kartklipp[]> {
  provaListan(val);
  if (!(await schematFinns(db, val.lista))) throw saknas();
  const sparat = await lasMedArvet(db, val.dealerId, paket);
  return urvalet(await lasUnderlaget(db, val, sparat, paket), sparat).klipp;
}

/** Aldrig dealerns eller personens namn: raden ligger kvar när personen raderas. */
const DEALERNS_NAMN = 'Dealerns egna val';

/**
 * Schemat som dealerns val ger, låst. **Anroparen har redan dealerns lås ensamt**, och personens före det: inget annat hindrar att
 * ett val ändras under tiden eller att två tar samma nummer. Är brister svaret är inget skrivet.
 *
 * Utan egna val och direktiv, eller när de inte ändrar något, är svaret listan. Annars har schemat dealerns id. Ger valen samma rader
 * som någon av dealerns tidigare versioner är svaret den, så att A, B och A igen blir två versioner. En låst version ändras aldrig.
 *
 * Till skillnad från i `frysSchema` får en rörelse som dealern har flyttat ha kortets handling i stället för sin egen. Resten av
 * raden är läst ur rörelsen. Raderingen av personen tömmer texterna i schemat, för att dess id är dealerns.
 */
export async function frysDealernsSchema(tx: Tx, val: Dealerlista, paket: Paketlista = DAGENS): Promise<Schemasvar> {
  provaListan(val);
  const { dealerId, lista: { id, version } } = val;
  const listan: Schemasvar = { utfall: 'klar', schema: { id, version }, tomma: [] };
  const sparat = await lasMedArvet(tx, dealerId, paket);
  if (sparat.kort.length === 0 && sparat.val.length === 0) return listan;

  const [listans] = await fraga<{ bordsform: string }>(
    tx, 'SELECT table_shape AS bordsform FROM studio.motion_schedules WHERE id = $1 AND version = $2', [id, version],
  );
  if (!listans) throw saknas();
  const { bordsform } = listans;
  const underlag = await lasUnderlaget(tx, val, sparat, paket);
  const raderna = (urval: Urval): ReturnType<typeof somRad>[] =>
    urval.rader.map((rad, position) => somRad({ rad, rorelse: { id: rad.klipp.id, version: rad.klipp.slag === 'rorelse' ? rad.klipp.version : 0 } }, position));
  const urval = urvalet(underlag, sparat);
  const rader = raderna(urval);
  if (isDeepStrictEqual(rader, raderna(urvalet(underlag, { kort: [], val: [] })))) return listan;

  const { brister, tomma } = provaUrvalet(urval, BORDETS_TIDER);
  if (brister.length > 0) return { utfall: 'brister', brister };
  // Inget av det här kan ett val orsaka: valen prövades när de sparades.
  if (provaSchema(urval.rader).length > 0 || underlag.some(({ uppgift }, nr) => urval.klipp[nr]!.foljerMed && uppgift.bordsform !== bordsform)) {
    throw new SakertFel('ogiltigt', 422);
  }
  const [sparad] = await fraga<{ samma: number | null; senaste: number | null }>(
    tx,
    `SELECT max(s.version) AS senaste, max(s.version) FILTER (WHERE s.game_kind = $2 AND s.table_shape = $3 AND (
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.position)
      FROM (SELECT ${KOLUMNER} FROM studio.motion_schedule_items i WHERE i.schedule_id = s.id AND i.schedule_version = s.version) r
    ) = $4::jsonb) AS samma
    FROM studio.motion_schedules s WHERE s.id = $1`,
    [dealerId, SPEL, bordsform, JSON.stringify(rader)],
  );
  const schema = { id: dealerId, version: sparad!.samma ?? (sparad!.senaste ?? 0) + 1 };
  if (sparad!.samma === null && !(await utanVarden(laggInSchemat(tx, { ...schema, namn: DEALERNS_NAMN, bordsform }, rader)))) throw inaktuell();
  return { utfall: 'klar', schema, tomma };
}

// Valen vars klipp har bytts ut ------------------------------------------------------------------------------------------------

/** Klippen på kortet, i kartans ordning. Kartan delas en gång: efter ett nytt paket kan nästan varje val vara utbytt. */
type PaKortet = (kort: Klippkort | null) => readonly Kartklipp[];
function perKort(kartan: readonly Kartklipp[]): PaKortet {
  const korten = Map.groupBy(kartan, ({ kort }) => kort && kortnyckel(kort));
  return (kort) => (kort ? korten.get(kortnyckel(kort)) ?? [] : []);
}

type Utbytt = Kartklipp & { readonly rad: Valrad };
/**
 * Klippet som varje utbytt val läggs på. Ett förslag ligger på samma kort och är nytt i listan: det stod inte i den version av
 * listan där det gamla klippet stod sist. Utan den jämförelsen hade valet kunnat hamna på ett klipp som har legat på kortet hela tiden.
 *
 * Ett nytt klipp med samma plats i listan som det gamla hade, förval eller bortvalt, går före. Har kortet inget sådant duger ett annat,
 * men en variant eller ett bortval tar aldrig platsen från kortets förval: då hade kortet stått utan.
 *
 * Har flera val på kortet samma nya klipp vinner förval före variant före bortvalt, och sedan det senaste klippet.
 */
async function forslagen(
  db: Las, lista: Dealerlista['lista'], kartan: readonly Kartklipp[], paKortet: PaKortet, utbytta: readonly Utbytt[], paket: Paketlista,
): Promise<ReadonlyMap<Kartklipp, Flyttforslag>> {
  const svar = new Map<Kartklipp, Flyttforslag>();
  if (utbytta.length === 0) return svar;
  const stod = Map.groupBy(await fraga<{ id: string; version: number; lista: number; val: Klippval }>(
    db,
    `SELECT motion_id AS id, motion_version AS version, schedule_version AS lista, choice AS val FROM studio.motion_schedule_items
    WHERE schedule_id = $1 AND schedule_version <= $2 AND motion_id = ANY ($3::uuid[]) ORDER BY schedule_version DESC`,
    [lista.id, lista.version, [...utbytta, ...kartan.filter(({ listans }) => listans !== null)].map(({ klipp }) => klipp.id)],
  ), ({ id, version }) => klippnyckel({ slag: 'rorelse', id, version }));
  const sist = (ett: Kartklipp): { readonly lista: number; readonly val: Klippval } | undefined => stod.get(klippnyckel(ett.klipp))?.[0];

  const tagna = new Set<Kartklipp>();
  for (const gammal of utbytta.toSorted((a, b) => RANG[a.rad.val] - RANG[b.rad.val] || (sist(b)?.lista ?? 0) - (sist(a)?.lista ?? 0))) {
    const { rad: { kort, val } } = gammal;
    const da = sist(gammal);
    if (!kort || !da) continue;
    const pa = paKortet(kort);
    const nya = pa.filter((ett) => ett.listans !== null && ett.garAttValja && !stod.get(klippnyckel(ett.klipp))?.some((rad) => rad.lista === da.lista) &&
      (val === 'bortvald' || passar(ett.uppgift, kortkravet(kort, ett.klipp, pa, paket)).length === 0));
    const samma = nya.filter((ett) => ett.listans === da.val);
    const duger = samma.length > 0 ? samma : nya.filter((ett) => val === 'forval' || ett.val !== 'forval');
    const till = duger.find((ett) => !tagna.has(ett)) ?? duger[0];
    if (!till) continue;
    const valt = tagna.has(till) || (till.rad !== null && !till.rad.vilande);
    tagna.add(till);
    svar.set(gammal, { till: { klipp: till.klipp, revision: till.rad?.revision ?? null }, lage: valt ? 'valt' : till.rad ? 'vacks' : 'nytt' });
  }
  return svar;
}

/**
 * Dealerns val som inte spelas längre: klippets film är utbytt i dagens lista, eller så har någon lagt valet i vila. Räknas ur
 * avtrycken varje gång, i kartans ordning, så att ett nytt paket aldrig skriver i valen. Ett val vars film kommer tillbaka är inte med,
 * och inte heller ett som redan är flyttat eller borttaget.
 *
 * Tar samma dealer och lista som `lasDealernsRorelser`, också för en egen docka. En filmdealers klipp har kvar sin egen film vad
 * paketet än gör, och filmklippets granskning följer aldrig med till ett annat, så för henne är svaret tomt.
 */
export async function lasVilande(db: Las, val: Dealerlista, paket: Paketlista = DAGENS): Promise<readonly Vilandeval[]> {
  const kartan = await lasDealernsRorelser(db, val, paket);
  const kvar = kartan.filter((ett): ett is Utbytt => ett.rad?.lage === 'kvar');
  const utbytta = new Set(kvar.filter(({ rad, garAttValja }) => !rad.vilande && !garAttValja));
  const paKortet = perKort(kartan);
  const forslag = await forslagen(db, val.lista, kartan, paKortet, [...utbytta], paket);
  const vacks = new Set([...forslag.values()].map(({ till }) => klippnyckel(till.klipp)));
  return kvar.filter((ett) => utbytta.has(ett) || (ett.rad.vilande && ett.garAttValja && !vacks.has(klippnyckel(ett.klipp)))).map((ett) => ({
    rad: ett.rad, uppgift: ett.uppgift, orsak: utbytta.has(ett) ? 'utbytt' : 'vilar', forslag: forslag.get(ett) ?? null,
    nu: paKortet(ett.rad.kort).filter((annat) => annat !== ett && annat.garAttValja),
  }));
}

/**
 * Så många förslag ska en begäran rymma, för den går inte att dela upp. Efter ett nytt paket kan varje klipp i listan vara utbytt, och val
 * från äldre paket följer med tills de flyttas, så det är fyra hela listor.
 */
export const HOGST_FORSLAG = 4 * DAGENS.klipp.size;
const overflyttnyckel = ({ klipp, revision, till }: Overflytt): string => JSON.stringify([klippnyckel(klipp), revision, klippnyckel(till.klipp), till.revision]);

/**
 * *Flytta över valen*: varje förslag ur `lasVilande`, alla eller inget. Det nya klippet får valet, hur ofta, får styras, slutordet och
 * texterna. Det gamla blir variant och vilar. Ett klipp som redan har ett val behåller det. Kortens direktiv rörs inte.
 *
 * `forslag` är det som skärmen visade. Är förslagen inte exakt de nu blir svaret inaktuell och inget är skrivet: ett val har ändrats,
 * ett till har bytts ut eller klippen är en annan dealers. Är flytten redan gjord är svaret `oforandrat`.
 */
export async function flyttaOverValen(
  tx: Tx, { dealerId, lista, forslag }: Dealerlista & { readonly forslag: readonly Overflytt[] }, paket: Paketlista = DAGENS,
): Promise<Overflyttsvar> {
  provaListan({ dealerId, lista });
  if (forslag.length === 0 || !forslag.every(({ klipp, revision, till }) => arSparat({ klipp, revision }) && arSparat(till))) throw new SakertFel('ogiltigt', 422);
  await taKlippvalslas(tx, dealerId);
  // Ett val som följer listan av sig självt skrivs först, så att raderna nedan är de som skärmen visade.
  const perKlipp = new Map((await taKlippvalen(tx, dealerId, paket)).val.map((rad) => [klippnyckel(rad.klipp), rad]));
  const nu = (await lasVilande(tx, { dealerId, lista }, paket)).flatMap(({ rad, forslag: ett }) =>
    (ett ? [{ rad, lage: ett.lage, flytt: { klipp: rad.klipp, revision: rad.revision, till: ett.till } }] : []));
  const begart = new Set(forslag.map(overflyttnyckel));
  const nya = [...new Map(forslag.flatMap(({ till }) => (till.revision === null ? [[klippnyckel(till.klipp), till.klipp] as const] : []))).values()];
  if (nu.length !== forslag.length || !nu.every(({ flytt }) => begart.has(overflyttnyckel(flytt)))) {
    const redan = forslag.map(({ klipp, revision, till }) => {
      const [gammal, ny] = [perKlipp.get(klippnyckel(klipp)), perKlipp.get(klippnyckel(till.klipp))];
      const klar = gammal?.vilande && gammal.revision === revision + 1 && ny?.lage === 'kvar' && !ny.vilande && [till.revision, (till.revision ?? 0) + 1].includes(ny.revision);
      return klar ? [ny, gammal] : null;
    });
    if (redan.includes(null)) throw inaktuell();
    return { utfall: 'oforandrat', andrade: redan.flatMap((par) => par!.map((rad) => ({ fore: rad, efter: rad }))), nya };
  }

  const paren = nu.map(({ rad, lage, flytt: { till: { klipp } } }): { gammal: Andrad<Valrad>; ny: Andrad<Valrad> | null } => {
    const fore = perKlipp.get(klippnyckel(klipp)) ?? null;
    const efter: Valrad = { ...rad, klipp, avtryck: paket.klipp.get(klipp.id)!.avtryck, vilande: false, revision: (fore?.revision ?? 0) + 1 };
    return { gammal: { fore: rad, efter: vilad(rad) }, ny: lage === 'valt' ? null : { fore, efter } };
  });
  // De gamla först: databasen har aldrig två förval på samma kort, och räknar också dem som vilar.
  for (const { gammal } of paren) await skrivVal(tx, dealerId, gammal);
  for (const { ny } of paren) if (ny) await skrivVal(tx, dealerId, ny);
  return { utfall: 'sparat', andrade: paren.flatMap(({ gammal, ny }) => (ny ? [ny, gammal] : [gammal])), nya };
}

// Listans rörelser -----------------------------------------------------------------------------------------------------------

/**
 * Rörelserna i den senaste låsta versionen av schemat, i listans ordning och var och en en gång. `rad` är dagens rad i paketet,
 * och null när paketet inte har rörelsen: då är en av filmerna utbytt, eller så är rörelsen en dealers egen. Raden hittas på
 * rörelsens id, så den nya filmen på samma väg är aldrig svaret. Tom lista när schemat inte finns.
 */
export async function lasListansRorelser(db: Las, schemaId: string): Promise<readonly { id: string; version: number; rad: Schemarad | null }[]> {
  if (!UUID.test(schemaId)) throw new SakertFel('ogiltigt', 422);
  const rader = await fraga<{ id: string; version: number; paketets: boolean }>(
    db,
    `SELECT v.motion_id AS id, v.version, m.dealer_id IS NULL AS paketets
    FROM (
      SELECT motion_id, motion_version, min(position) AS plats FROM studio.motion_schedule_items
      WHERE schedule_id = $1 AND schedule_version = (SELECT max(version) FROM studio.motion_schedules WHERE id = $1)
      GROUP BY motion_id, motion_version
    ) i JOIN studio.motion_versions v ON v.motion_id = i.motion_id AND v.version = i.motion_version JOIN studio.motions m ON m.id = v.motion_id
    ORDER BY i.plats`,
    [schemaId],
  );
  return rader.map(({ id, version, paketets }) => ({ id, version, rad: paketets ? listansRad(id) : null }));
}
