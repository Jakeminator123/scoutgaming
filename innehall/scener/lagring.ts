// Läsningen av scenerna, studions utkast, skrivningen av en scen med en stillbild, en docka eller en film, och det som Lägg ut
// låser. Bara för servern. Läsningarna håller sig till de kolumner som rollen webb får läsa, utom studions val och utkast.
// Skrivningen görs av rollen studio.
//
// Varje svar kommer ur en enda fråga, så att det aldrig blandar två lägen. Filer läses bara genom vyn studio.scene_files: den
// visar bara det som en låst scenversion får visa, och aldrig ett underlag eller en fil på väg bort. Studions val visar också
// det som ingen scen har än, och läser därför filerna direkt.
import { type Las, type Rad, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { lasFilerForPekare, lasScenensFiler } from '@scout/grund-filer/pekare';
import type { Bordsformer } from '@scout/grund-publicering';
import type { EgenBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { text } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { RADERAD_DEALER, renatNamn } from '@scout/innehall-personer/kontroll';
import type { Personkort } from '@scout/innehall-personer/format';
import { lasPersoner, taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippref } from '@scout/innehall-rorelsescheman/format';
import { uppgifter } from '@scout/innehall-rorelsescheman/kontroll';
import { frysDealernsSchema } from '@scout/innehall-rorelsescheman/lagring';
import {
  type Bakgrundsrad, type Biblioteksrad, biblioteketUr, efterNamn, FASTA_NAMN, finnsNamnet, type Lagerfil, medBilder, namnhinder,
  personhinder, type Personnamn,
} from './biblioteket.ts';
import type {
  Bakgrundsval, Bibliotek, Bolagsval, Klippscen, Placering, Scenbyte, Scenpost, Scenunderlag, Scenutkast, Scenval, Sparadscen, Sparsvar, Spelscen,
} from './format.ts';
import { FILMBRIST, kortbrister, provaUtkast, scenbrister, tommaKort } from './kontroll.ts';
import { bordMedFil, fastId, sparaVal, STANDARDDEALERN, valbrister } from './rader.ts';
import { type Sparning, taStillbilden } from './stillbild.ts';
import {
  bolagsvalUr, sammaUtkast, scenpostUr, scenvalUr, sparadUr, spelscenUr, underlagUr, type Filadress, type Listrad, type Postrad, type Spelrad,
  type Underlagsrad, type Utkastrad, type Valrad,
} from './ur-rad.ts';

export { harStillbild, stillbildsId } from './stillbild.ts';
export type { Filadress } from './ur-rad.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const STORSTA_VERSION = 2_147_483_647;
/** Har id:na och versionen databasens form? Annars blir svaret ett databasfel, och det fäller anroparens hela transaktion. */
const harRattForm = (sceneId: string, version: number, ...val: readonly (string | null)[]): boolean =>
  UUID.test(sceneId) && Number.isInteger(version) && version >= 1 && version <= STORSTA_VERSION && val.every((id) => id === null || UUID.test(id));

/** Bordet i tabellen t. */
const BORDET = "jsonb_build_object('id', t.id, 'namn', t.label, 'form', t.table_shape, 'filt', t.felt, 'tryck', t.print, 'tra', t.surface)";

// Delarna nedan läses alltid tillsammans med studio.scene_versions s, studio.table_designs t och studio.backgrounds b.
const SCENDELAR = `
  s.scene_id, s.version, s.dealer_kind AS slag, s.placement,
  coalesce(s.dealer_id, s.film_dealer_id) AS dealer_id,
  coalesce(s.dealer_version, s.film_dealer_version) AS dealer_version,
  ${BORDET} AS bord,
  jsonb_build_object('slag', b.kind, 'farg', b.colour, 'horisont', b.horizon, 'ljusstyrka', b.brightness, 'oskarpa', b.blur,
    'ljus', b.light, 'vridning', b.rotation, 'speglad', b.mirrored) AS bakgrund,
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.id = s.shoe_id) AS sko,
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.id = s.discard_id) AS slask,
  -- Scenen pekar på stolens fil. Stolen är tillbehöret med samma fil, och den första om de är flera.
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.kind = 'stol' AND p.asset_id = s.chair_asset_id
    ORDER BY p.created_at, p.id LIMIT 1) AS stol`;
const SCENRAD = `${SCENDELAR},
  (SELECT jsonb_object_agg(f.part, jsonb_build_object('store', f.store, 'path', f.path))
    FROM studio.scene_files f
    WHERE f.scene_id = s.scene_id AND f.scene_version = s.version
      AND f.part IN ('dealer_desktop', 'background', 'background_mobile', 'still')) AS filer`;

/** Den sämsta rätten bland det som scenversionen kan spela. Det bortvalda spelas aldrig. Utan rader är rätten oklar. */
const rattigheten = (rad: 's' | 'v'): string => `
  CASE ${rad}.dealer_kind WHEN 'stillbild' THEN 'cleared' ELSE (
    SELECT CASE WHEN bool_or(r.rights = 'blocked') THEN 'blocked' WHEN bool_and(r.rights = 'cleared') THEN 'cleared' ELSE 'unclear' END
    FROM (
      SELECT m.rights FROM studio.motion_schedule_items i
      JOIN studio.motion_versions m ON m.motion_id = i.motion_id AND m.version = i.motion_version
      WHERE ${rad}.dealer_kind = 'docka' AND i.schedule_id = ${rad}.schedule_id AND i.schedule_version = ${rad}.schedule_version
        AND i.choice <> 'bortvald'
      UNION ALL
      SELECT c.rights FROM studio.film_dealer_clips k
      JOIN studio.film_clips c ON c.id = k.clip_id
      WHERE k.dealer_id = ${rad}.film_dealer_id AND k.dealer_version = ${rad}.film_dealer_version AND k.choice <> 'bortvald'
    ) r
  ) END`;

/** Den högsta versionen av scenen med en godkänd dealer. En stillbild har ingen dealer att godkänna. */
const hogstaGodkanda = (villkor = ''): string => `(
    SELECT v.version FROM studio.scene_versions v
    LEFT JOIN studio.dealer_versions d ON d.dealer_id = v.dealer_id AND d.version = v.dealer_version
    LEFT JOIN studio.film_dealer_versions g ON g.dealer_id = v.film_dealer_id AND g.version = v.film_dealer_version
    WHERE v.scene_id = s.scene_id AND (v.dealer_kind = 'stillbild' OR d.review = 'approved' OR g.review = 'approved') ${villkor}
    ORDER BY v.version DESC LIMIT 1
  )`;
// En spärrad version går aldrig att lägga ut, så den ersätter inte den förra. Är alla spärrade visas den senaste, med märket.
const EJ_SPARRAD = `AND ${rattigheten('v')} <> 'blocked'`;
const SENASTE_GODKANDA = `s.version = coalesce(${hogstaGodkanda(EJ_SPARRAD)}, ${hogstaGodkanda()})`;

/**
 * Det som ett bolag kan välja: tilldelningen o gäller, scenen n är i bruk, och s är versionen som listorna visar. Dealern e ska också
 * vara klar, och saknas för en stillbild. `lasBolagsval` och `lasKlippscener` har samma villkor: det ena visar valen, och det andra
 * säger om ett klipp kan hamna i ett nytt spel.
 */
const GAR_ATT_VALJA = `o.revoked_at IS NULL AND n.status = 'active' AND ${SENASTE_GODKANDA}`;
const DEALERN_KLAR = "(e.id IS NULL OR e.status = 'ready')";

/**
 * Målet på schemats rad i, utan det som raden inte har. Källhanden kom med databasfil 077 och läses ur hela raden: så fungerar
 * spelborden också innan den filen är körd.
 */
const MALET = `jsonb_strip_nulls(jsonb_build_object('plats', i.seat, 'hand', i.hand, 'kort', i.card, 'riktning', i.direction,
        'franHand', to_jsonb(i) -> 'source_hand'))`;

/**
 * Raderna i schemat för scenen s, i ordning och utan de bortvalda. `falt` är det som varje rad ger. Där är i schemats rad, k
 * bakningen för scenens docka och f filen. k är tom när rörelsen inte är bakad, och f när filen är borta.
 */
const schemaraderna = (falt: string, mer = ''): string => `coalesce((
      -- Vyn läses en gång för hela scenen. Annars kan den läsas om för varje rad i schemat, och det finns hundratals.
      WITH filer AS MATERIALIZED (
        SELECT f.motion_id, f.motion_version, f.store, f.path FROM studio.scene_files f
        WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.part = 'motion'
      )
      SELECT jsonb_agg(${falt} ORDER BY i.position)
      FROM studio.motion_schedule_items i
      LEFT JOIN studio.motion_bakes k ON k.dealer_id = s.dealer_id AND k.dealer_version = s.dealer_version
        AND k.bake_version = s.bake_version AND k.motion_id = i.motion_id AND k.motion_version = i.motion_version
      LEFT JOIN filer f ON f.motion_id = i.motion_id AND f.motion_version = i.motion_version ${mer}
      WHERE i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version AND i.choice <> 'bortvald'
    ), '[]'::jsonb)`;

/** Filen i raden f, eller null när den är borta. */
const FILEN = "CASE WHEN f.store IS NOT NULL THEN jsonb_build_object('store', f.store, 'path', f.path) END";

/**
 * Dockans rörelser för spelaren. Ankarna och antalet rutor läses bara här. Rollen webb fick läsa dem sist, och sidorna som
 * använder de andra läsningarna ska fungera också innan den rättigheten är körd.
 */
const RORELSERNA = `CASE WHEN s.dealer_kind = 'docka' THEN ${schemaraderna(
  `jsonb_build_object('handling', i.action, 'mal', ${MALET}, 'kravs', i.required,
        'fran', jsonb_build_object('namn', m.start_anchor, 'version', m.start_anchor_version),
        'till', jsonb_build_object('namn', m.end_anchor, 'version', m.end_anchor_version), 'rutor', m.frames,
        'val', i.choice, 'hurOfta', i.frequency, 'slutord', i.suffix, 'stamning', i.mood, 'styrs', i.steerable, 'fil', ${FILEN})`,
  'JOIN studio.motion_versions m ON m.motion_id = i.motion_id AND m.version = i.motion_version',
)} END AS rorelser`;

/**
 * Scenens filer när b och t kan vara bolagets val. Ett val som inte är scenens eget söks i alla låsta scener, för vyn visar bara
 * det som en sådan har. Scenens egen fil tar aldrig dess plats. Stillbilden visar scenens eget rum och bord, så den är bara med
 * när båda gäller.
 */
const SPELFILER = `(
    SELECT jsonb_object_agg(f.part, ${FILEN}) FROM (
      SELECT e.part, e.store, e.path FROM studio.scene_files e
      WHERE e.scene_id = s.scene_id AND e.scene_version = s.version
        AND e.part IN ('dealer_desktop', 'dealer_mobile', 'background', 'background_mobile', 'table', 'still')
        AND (b.id = s.background_id OR e.part NOT IN ('background', 'background_mobile', 'still'))
        AND (t.id = s.table_design_id OR e.part NOT IN ('table', 'still'))
      UNION ALL
      SELECT e.part, e.store, e.path FROM studio.scene_files e
      WHERE b.id <> s.background_id
        AND (e.part = 'background' AND e.asset_id = b.asset_id OR e.part = 'background_mobile' AND e.asset_id = b.mobile_asset_id)
      UNION ALL
      SELECT e.part, e.store, e.path FROM studio.scene_files e
      WHERE t.id <> s.table_design_id AND e.part = 'table' AND e.asset_id = t.asset_id
    ) f
  ) AS filer`;

/**
 * Scenen som spelarens bord ritar den, med bolagets val av bakgrund och bord. Null när versionen saknas, när ett id har fel form
 * eller när scenen inte går att visa. Går valet inte att visa är svaret också null: scenens egen bakgrund eller eget bord visas
 * aldrig i stället. Saknas bara bordets 3D-fil är `filer.bord` null.
 *
 * Prövar varken behörighet, tilldelning eller status: ett spel som redan använder scenen fortsätter. Den som anropar har prövat
 * spelaren. `sceneId`, `version` och `val` kommer ur `lasSpelstart` för spelets eget bolag, aldrig ur webbläsaren.
 */
export async function lasPublikScen(
  db: Las, sceneId: string, version: number, adress: Filadress, val: Scenbyte = { bakgrund: null, bord: null },
): Promise<Spelscen | null> {
  if (!harRattForm(sceneId, version, val.bakgrund, val.bord)) return null;
  const { rows } = await db.query<Spelrad>(
    `SELECT ${SCENDELAR}, ${SPELFILER}, ${RORELSERNA}
    FROM studio.scene_versions s
    JOIN studio.table_designs t ON t.id = coalesce($3::uuid, s.table_design_id)
    JOIN studio.backgrounds b ON b.id = coalesce($4::uuid, s.background_id)
    WHERE s.scene_id = $1 AND s.version = $2`,
    [sceneId, version, val.bord, val.bakgrund],
  );
  return rows[0] ? spelscenUr(rows[0], adress) : null;
}

/** Utan id:n: alla aktiva scener utom filmerna. Med id:n: just de scenerna, också pensionerade. */
async function lasLista(db: Las, sceneIds: readonly string[] | null, adress: Filadress): Promise<readonly Scenval[]> {
  const { rows } = await db.query<Listrad>(
    `SELECT s.scene_id, s.version, n.label AS namn, s.dealer_kind AS slag, ${rattigheten('s')} AS rattighet,
      (SELECT jsonb_build_object('store', f.store, 'path', f.path) FROM studio.scene_files f
        WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.part = 'still') AS stillbild
    FROM studio.scene_versions s
    JOIN studio.scenes n ON n.id = s.scene_id
    WHERE CASE WHEN $1::uuid[] IS NULL THEN n.status = 'active' AND s.dealer_kind <> 'film' ELSE n.id = ANY ($1::uuid[]) END AND ${SENASTE_GODKANDA}`,
    [sceneIds],
  );
  return scenvalUr(rows, adress);
}

/** De scener som har en godkänd version, i den senaste som inte är spärrad. Pensionerade är med, för ett spel kan använda dem. */
export async function lasScenval(db: Las, sceneIds: readonly string[], adress: Filadress): Promise<readonly Scenval[]> {
  return sceneIds.length === 0 ? [] : lasLista(db, sceneIds, adress);
}

/**
 * Alla aktiva scener som går att lägga ut. Bara för chefens sidor. En scen med en filmdealer är inte med så länge `provaScen` nekar
 * varje film: annars hade chefen gett ett bolag en scen som det aldrig kan använda.
 */
export function lasAllaScener(db: Las, adress: Filadress): Promise<readonly Scenval[]> {
  return lasLista(db, null, adress);
}

/**
 * Dealers, bakgrunder och bord ur bolagets tilldelade scener, den senast tilldelade först. Bara en dealer med status ready är med,
 * som i publiceringens dörr. Ett okänt bolag ger tre tomma listor. `operatorId` kommer ur sessionen eller spelets version, aldrig
 * ur webbläsaren.
 */
export async function lasBolagsval(db: Las, operatorId: string, adress: Filadress): Promise<Bolagsval> {
  const { rows } = await db.query<Valrad>(
    `SELECT ${SCENRAD}, ${rattigheten('s')} AS rattighet, n.label AS namn, b.id AS bakgrund_id, b.label AS bakgrundsnamn,
      e.label AS dealernamn, ${DEALERN_KLAR} AS dealer_klar
    FROM publish.operator_scenes o
    JOIN studio.scenes n ON n.id = o.scene_id
    JOIN studio.scene_versions s ON s.scene_id = o.scene_id
    JOIN studio.table_designs t ON t.id = s.table_design_id
    JOIN studio.backgrounds b ON b.id = s.background_id
    LEFT JOIN studio.dealers e ON e.id = coalesce(s.dealer_id, s.film_dealer_id)
    WHERE o.operator_id = $1 AND ${GAR_ATT_VALJA}
    ORDER BY o.granted_at DESC, o.scene_id`,
    [operatorId],
  );
  return bolagsvalUr(rows, adress);
}

// Studions val ----------------------------------------------------------------------------------------------------------

type Studiorad = {
  bakgrunder: Bakgrundsrad[];
  bord: { bord: Bord; fil: Lagerfil | null }[];
  tillbehor: Tillbehor[];
};

/** Filen bakom en kolumn, eller null när den är på väg bort eller har ett annat slag. */
const filen = (kolumn: string, slag: string): string => `(
    SELECT jsonb_build_object('store', a.store, 'path', a.path) FROM studio.assets a
    WHERE a.id = ${kolumn} AND a.kind = '${slag}' AND a.delete_requested_at IS NULL
  )`;

/** Fälten i `Bakgrundsrad` ur tabellen b. Källan, licensen och kontot läses aldrig. */
const BAKGRUNDEN = `'id', b.id, 'namn', b.label, 'visning', CASE b.kind
          WHEN 'farg' THEN jsonb_build_object('slag', b.kind, 'farg', b.colour)
          WHEN 'studio' THEN jsonb_build_object('slag', b.kind)
          ELSE jsonb_build_object('slag', b.kind, 'horisont', b.horizon, 'ljusstyrka', b.brightness, 'oskarpa', b.blur, 'ljus', b.light)
            || CASE b.kind WHEN 'rum' THEN jsonb_build_object('vridning', b.rotation, 'speglad', b.mirrored) ELSE '{}' END
        END, 'stor', ${filen('b.asset_id', 'bakgrunder')}, 'telefon', ${filen('b.mobile_asset_id', 'bakgrunder')}`;

/**
 * Allt som studion kan bygga en scen av, också det som ingen scen har än: bakgrunderna, borden med 3D-filens adress, skorna och
 * slaskarna, i namnens ordning. En bild som är borta eller saknar adress gör att bakgrunden inte är med. Bara för studion:
 * rollen webb nekas. Källan, licensen och personen följer aldrig med.
 */
export async function lasStudioval(db: Las, adress: Filadress): Promise<{
  bakgrunder: readonly Bakgrundsval[]; bord: readonly { bord: Bord; fil: string | null }[];
  skor: readonly Tillbehor[]; slaskar: readonly Tillbehor[];
}> {
  const { rows: [rad] } = await db.query<Studiorad>(
    `SELECT
      (SELECT coalesce(jsonb_agg(jsonb_build_object(${BAKGRUNDEN})), '[]') FROM studio.backgrounds b) AS bakgrunder,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('bord', ${BORDET}, 'fil', ${filen('t.asset_id', 'bord')})), '[]')
        FROM studio.table_designs t) AS bord,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)), '[]')
        FROM studio.table_props p) AS tillbehor`,
  );
  const { bakgrunder, bord, tillbehor } = rad!;
  const avSlaget = (slag: Tillbehor['slag']): readonly Tillbehor[] => tillbehor.filter((ett) => ett.slag === slag).toSorted(efterNamn);
  return {
    bakgrunder: bakgrunder.toSorted(efterNamn).flatMap((en): Bakgrundsval[] => {
      const visning = medBilder(en, adress);
      return visning === null ? [] : [{ id: en.id, namn: en.namn, bild: 'bild' in visning ? (visning.telefonbild ?? visning.bild) : null, visning }];
    }),
    bord: bord.toSorted((a, b) => efterNamn(a.bord, b.bord)).map(({ bord: ett, fil }) => ({ bord: ett, fil: fil && adress(fil) })),
    skor: avSlaget('sko'),
    slaskar: avSlaget('slask'),
  };
}

/**
 * Biblioteket: raderna som en utvecklare har lagt till, i namnens ordning. Startinnehållet och det som Lägg ut har räknat fram är inte
 * med. En bakgrund vars ena bild är borta har `visning` null, för då går den inte att lägga ut. Bara för studion: rollen webb nekas.
 * Källan, licensens text och kontot följer aldrig med.
 *
 * Bara den här och `kravBiblioteksnamn` nämner created_by, som kom med databasfil 073. Det andra i filen går också utan den.
 */
export async function lasBiblioteket(db: Las, adress: Filadress): Promise<Bibliotek> {
  const { rows: [rad] } = await db.query<Biblioteksrad>(
    `SELECT
      (SELECT coalesce(jsonb_agg(jsonb_build_object(${BAKGRUNDEN}, 'harTelefon', b.mobile_asset_id IS NOT NULL,
          'saknarLicens', b.kind IN ('rum', 'platt') AND b.licence IS NULL)), '[]')
        FROM studio.backgrounds b WHERE b.created_by IS NOT NULL) AS bakgrunder,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('bord', ${BORDET}, 'egenFil', t.asset_id IS NOT NULL, 'fil', ${filen('t.asset_id', 'bord')})), '[]')
        FROM studio.table_designs t WHERE t.created_by IS NOT NULL) AS bord`,
  );
  return biblioteketUr(rad!, adress);
}

/**
 * Nämner en text som ska sparas i biblioteket en person i listan eller en av dess dealrar, med hela namnet, blir felet
 * personens_namn. En sparad rad ändras aldrig, så raderingen hade inte nått den. Körs i samma transaktion som sparningen: före
 * `sattLicens` med licensen, och för en ny rad genom `kravBiblioteksnamn`. Felet bär aldrig texten.
 */
export async function kravUtanPerson(tx: Tx, { texter, nu }: { texter: readonly string[]; nu: Date }): Promise<void> {
  const hinder = personhinder(await medDealrarnasNamn(tx, await lasPersoner(tx, nu)), texter);
  if (hinder) throw hinder;
}

/**
 * Personerna och namnen på deras dealrar: allt som raderingen av en person tvättar ur biblioteket (studio.person_name_patterns i
 * databasfil 074). En raderad person har inget namn kvar, och dess dealrar är inte med. En dealer utan person raderas aldrig.
 */
async function medDealrarnasNamn(tx: Tx, personer: readonly Personkort[]): Promise<readonly Personnamn[]> {
  const kvar = personer.filter(({ namn }) => namn !== null).map(({ id }) => id);
  if (kvar.length === 0) return personer;
  return [...personer, ...(await fraga<{ namn: string }>(tx, 'SELECT label AS namn FROM studio.dealers WHERE person_id = ANY ($1::uuid[])', [kvar]))];
}

/**
 * Får en ny rad i biblioteket heta så? Körs i samma transaktion som sparningen. Namnet ska redan vara rensat med `renatNamn`, annars
 * är det ogiltigt. `ursprung` är bakgrundens källa och licens, och null för ett bord. Nämner namnet, källan eller licensen en person
 * i listan blir felet personens_namn, och ett namn som redan går att välja i samma lista ger namnet_finns. Raden med samma id räknas
 * inte, för då är det samma sparning en gång till. Felet bär aldrig namnet.
 */
export async function kravBiblioteksnamn(
  tx: Tx, { slag, id, namn, ursprung, nu }: { slag: 'bakgrund' | 'bord'; id: string; namn: string; ursprung: EgenBakgrund['ursprung'] | null; nu: Date },
): Promise<void> {
  if (renatNamn(namn) !== namn || !UUID.test(id) || (ursprung === null) !== (slag === 'bord')) throw new SakertFel('ogiltigt', 422);
  await kravUtanPerson(tx, { texter: [namn, ursprung?.kalla, ursprung?.licens].filter((text) => typeof text === 'string'), nu });
  const egna = await fraga<{ namn: string }>(tx, slag === 'bakgrund'
    ? 'SELECT label AS namn FROM studio.backgrounds WHERE created_by IS NOT NULL AND id <> $1'
    : 'SELECT label AS namn FROM studio.table_designs WHERE created_by IS NOT NULL AND id <> $1', [id]);
  if (finnsNamnet([...FASTA_NAMN[slag], ...egna], namn)) throw new SakertFel('namnet_finns', 409);
}

// Får scenen läggas ut? ------------------------------------------------------------------------------------------------

/** Det som varje docka ska kunna. Räknas här och följer med underlaget, så att kontrollen aldrig tar listan till webbläsaren. */
const UPPGIFTER = uppgifter(STANDARD_1);

/** Delarna som scenen har högst en fil av var. Rörelserna och klippen kan vara hundratals och läses för sig. */
const EGNA_DELAR = "('dealer_desktop', 'dealer_mobile', 'background', 'background_mobile', 'table', 'shoe', 'discard', 'chair', 'still')";

/**
 * Dockans version och det som den kan spela, null för en film och en stillbild. Det bortvalda spelas aldrig. En rad i
 * motion_bakes säger att rörelsen är gjord för dockan, och vyn om filen finns kvar och var den ligger.
 */
const DOCKAN = `
  CASE WHEN s.dealer_kind = 'docka' THEN jsonb_build_object(
    'godkand', EXISTS (
      SELECT FROM studio.dealer_versions d WHERE d.dealer_id = s.dealer_id AND d.version = s.dealer_version AND d.review = 'approved'),
    'rorelser', ${schemaraderna(`jsonb_build_object('handling', i.action, 'mal', ${MALET}, 'lage', CASE
        WHEN k.motion_id IS NULL THEN 'obakad' WHEN f.store IS NULL THEN 'borta' WHEN f.store <> 'public' THEN 'privat' ELSE 'klar' END)`)}
  ) END AS docka`;

/**
 * Dealerns lås, delat. Den som låser en ny version av scenen har det ensamt, så efter väntan är allt den skrev sparat. Dealern
 * står i scenens låsta rad och byts aldrig. En stillbild har ingen dealer och tar inget lås.
 */
async function taScenensDealerlas(tx: Tx, sceneId: string, version: number): Promise<void> {
  const { rows: [rad] } = await tx.query<{ dealer: string | null }>(
    'SELECT coalesce(dealer_id, film_dealer_id) AS dealer FROM studio.scene_versions WHERE scene_id = $1 AND version = $2',
    [sceneId, version],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.dealer !== null) await taDealerlas(tx, rad.dealer, 'delat');
}

/**
 * Underlaget för `provaScen`. `valtBord` är bordet som bolaget valde, och null är scenens eget. En okänd scenversion och ett
 * okänt bord ger felet saknas. Så gör också ett värde med fel form, som annars hade fällt hela transaktionen.
 *
 * I en skrivande transaktion tas dealerns lås först, och allt läses efter väntan. Anroparen har redan tagit bolagets lås,
 * annars kan två vänta på varandra. En läsande transaktion är en ögonblicksbild, så där tas inget lås.
 *
 * Det valda bordets fil räknas som borta när ingen låst scen visar den: rollen webb ser filer bara genom vyn. Ett bord som
 * bolaget får välja står alltid i en låst scen.
 */
export async function lasScenunderlag(tx: Tx, sceneId: string, version: number, valtBord: string | null): Promise<Scenunderlag> {
  if (!harRattForm(sceneId, version, valtBord)) throw new SakertFel('saknas', 404);
  if (tx.lage === 'skriv') await taScenensDealerlas(tx, sceneId, version);
  const { rows: [rad] } = await tx.query<Underlagsrad>(
    `SELECT ${SCENRAD}, ${rattigheten('s')} AS rattighet, ${DOCKAN}, ${hogstaGodkanda(`AND v.version > s.version ${EJ_SPARRAD}`)} AS nyare,
      s.chair_asset_id IS NOT NULL AS har_stol, v.table_shape AS vald_form,
      ARRAY(
        SELECT d.part FROM (VALUES
          ('dealer_desktop', s.dealer_kind = 'docka'), ('dealer_mobile', s.dealer_kind = 'docka'),
          ('background', b.asset_id IS NOT NULL), ('background_mobile', b.mobile_asset_id IS NOT NULL), ('table', t.asset_id IS NOT NULL),
          ('shoe', EXISTS (SELECT FROM studio.table_props p WHERE p.id = s.shoe_id AND p.asset_id IS NOT NULL)),
          ('discard', EXISTS (SELECT FROM studio.table_props p WHERE p.id = s.discard_id AND p.asset_id IS NOT NULL)),
          ('chair', s.chair_asset_id IS NOT NULL), ('still', s.still_asset_id IS NOT NULL)
        ) AS d (part, ska_finnas)
        WHERE d.ska_finnas
        EXCEPT
        SELECT f.part FROM studio.scene_files f WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.part IN ${EGNA_DELAR}
      ) || CASE WHEN v.asset_id IS NULL OR EXISTS (
        SELECT FROM studio.scene_files f WHERE f.part = 'table' AND f.asset_id = v.asset_id
      ) THEN '{}'::text[] ELSE '{valt_bord}'::text[] END AS borta,
      ARRAY(
        SELECT f.part FROM studio.scene_files f
        WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.store <> 'public'
          AND f.part IN ${EGNA_DELAR}
      ) || CASE WHEN EXISTS (
        SELECT FROM studio.scene_files f WHERE f.part = 'table' AND f.asset_id = v.asset_id AND f.store <> 'public'
      ) THEN '{valt_bord}'::text[] ELSE '{}'::text[] END AS privata
    FROM studio.scene_versions s
    JOIN studio.table_designs t ON t.id = s.table_design_id
    JOIN studio.backgrounds b ON b.id = s.background_id
    LEFT JOIN studio.table_designs v ON v.id = $3
    WHERE s.scene_id = $1 AND s.version = $2`,
    [sceneId, version, valtBord],
  );
  if (!rad || (valtBord !== null && rad.vald_form === null)) throw new SakertFel('saknas', 404);
  return underlagUr(rad, UPPGIFTER);
}

// Skrivningen, som rollen studio ----------------------------------------------------------------------------------------

/** Samma id och namn en gång till ger `fanns`, vem som än skapade scenen. Ett annat namn ger felet inaktuell. */
export async function skapaScen(tx: Tx, scen: { id: string; namn: string; skapadAv: string }): Promise<'ny' | 'fanns'> {
  if (text(120)(scen.namn) !== null) throw new SakertFel('ogiltigt', 422);
  const { rows: nya } = await tx.query(
    'INSERT INTO studio.scenes (id, label, created_by) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id',
    [scen.id, scen.namn, scen.skapadAv],
  );
  if (nya.length > 0) return 'ny';
  const { rows: [finns] } = await tx.query<{ label: string }>('SELECT label FROM studio.scenes WHERE id = $1', [scen.id]);
  if (finns?.label !== scen.namn) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/** Det som alla slags scener har. `stol` och `stillbild` är filer i studio.assets, och de andra är rader. */
type Scendelar = {
  sceneId: string; version: number; bord: string; bakgrund: string; sko: string; slask: string;
  stol: string | null; stillbild: string | null; skapadAv: string;
};
/** `bakning` är numret på bakningen av dealerns version. */
type Dockval = { dealer: { id: string; version: number; bakning: number }; schema: { id: string; version: number } };
type Filmval = { filmdealer: { id: string; version: number }; schema: { id: string; version: number } };

/** Scenversionens innehåll. Vem som skapade den räknas inte dit. */
const INNEHALL = `dealer_kind, dealer_id, dealer_version, bake_version, schedule_id, schedule_version, table_design_id, background_id,
  shoe_id, discard_id, chair_asset_id, still_asset_id, placement, film_dealer_id, film_dealer_version`;
type Docka = Dockval & { riggversion: string };

/** Värdena i INNEHALL, i samma ordning. `val` är null för en stillbild. */
function innehallet(delar: Omit<Scendelar, 'sceneId' | 'version' | 'skapadAv'>, val: Docka | Filmval | null): readonly unknown[] {
  const { bord, bakgrund, sko, slask, stol, stillbild } = delar;
  const docka = val && 'dealer' in val ? val : null;
  const filmdealer = val && 'filmdealer' in val ? val.filmdealer : null;
  const placering: Placering = { mattversion: MATT.version, platsversion: PLATSVERSION, ...(docka && { riggversion: docka.riggversion }) };
  const [dealer, schema] = [docka?.dealer, val?.schema];
  return [
    docka ? 'docka' : filmdealer ? 'film' : 'stillbild', dealer?.id ?? null, dealer?.version ?? null, dealer?.bakning ?? null,
    schema?.id ?? null, schema?.version ?? null, bord, bakgrund, sko, slask, stol, stillbild, JSON.stringify(placering),
    filmdealer?.id ?? null, filmdealer?.version ?? null,
  ];
}

/** Skriver raden. Falskt när versionen redan finns. */
async function laggInVersion(tx: Tx, sceneId: string, version: number, innehall: readonly unknown[], skapadAv: string): Promise<boolean> {
  const { rows } = await tx.query(
    `INSERT INTO studio.scene_versions (scene_id, version, ${INNEHALL}, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18)
    ON CONFLICT (scene_id, version) DO NOTHING RETURNING version`,
    [sceneId, version, ...innehall, skapadAv],
  );
  return rows.length > 0;
}

/** Har den låsta versionen samma innehåll? */
async function harInnehallet(tx: Tx, sceneId: string, version: number, innehall: readonly unknown[]): Promise<boolean> {
  const { rows: [finns] } = await tx.query<{ lika: boolean }>(
    `SELECT (${INNEHALL}) IS NOT DISTINCT FROM ($3::text, $4::uuid, $5::integer, $6::integer, $7::uuid, $8::integer, $9::uuid,
      $10::uuid, $11::uuid, $12::uuid, $13::uuid, $14::uuid, $15::jsonb, $16::uuid, $17::integer) AS lika
    FROM studio.scene_versions WHERE scene_id = $1 AND version = $2`,
    [sceneId, version, ...innehall],
  );
  return finns?.lika ?? false;
}

/**
 * Underlaget för den låsta versionen. Dockans, rörelsernas, bakgrundens, bordets, skons och slaskens filer registrerades tidigare,
 * så de låses först. Annars kan en av dem begäras bort just nu.
 */
async function lasLast(tx: Tx, sceneId: string, version: number): Promise<Scenunderlag> {
  await lasScenensFiler(tx, { sceneId, version });
  return lasScenunderlag(tx, sceneId, version, null);
}

/**
 * Skriver en låst version och prövar den i samma transaktion. Den som anropar rullar tillbaka allt vid ett fel. Samma innehåll
 * en gång till ger `fanns` och prövas också. Annat innehåll på samma version ger inaktuell, och en scen med brister ogiltigt.
 * Det gör också en ny version som är spärrad. Spärras den efteråt ger samma innehåll fortfarande `fanns`.
 */
async function frys(tx: Tx, delar: Scendelar, val: Docka | Filmval | null): Promise<'ny' | 'fanns'> {
  const { sceneId, version, stol, stillbild, skapadAv } = delar;
  await lasFilerForPekare(tx, [
    ...(stol === null ? [] : [{ id: stol, slag: 'bord' as const }]),
    ...(stillbild === null ? [] : [{ id: stillbild, slag: 'scener' as const }]),
  ]);
  const innehall = innehallet(delar, val);
  const ny = await laggInVersion(tx, sceneId, version, innehall, skapadAv);
  if (!ny && !(await harInnehallet(tx, sceneId, version, innehall))) throw new SakertFel('inaktuell', 409);
  const underlag = await lasLast(tx, sceneId, version);
  if (scenbrister(underlag).length > 0 || (ny && underlag.rattighet === 'blocked')) throw new SakertFel('ogiltigt', 422);
  return ny ? 'ny' : 'fanns';
}

/**
 * Personernas lås delat och sedan dealrarnas ensamt, båda i id-ordning: den nya dealern och alla som scenens versioner har. Den
 * som lägger ut en äldre version har den dealerns lås delat, så de två väntar på varandra också när scenen byter dealer.
 * `dealerId` är null för en stillbild. Har scenen aldrig haft någon dealer tas inget lås.
 *
 * Har scenen fått en dealer till, eller en av dem sin person, medan låsen togs är det inte låst. Då blir svaret inaktuell.
 */
async function taScenensLas(tx: Tx, sceneId: string, dealerId: string | null): Promise<void> {
  const lasDealrar = async () => (await tx.query<{ id: string; person: string | null }>(
    `SELECT d.id, d.person_id AS person FROM studio.dealers d
    WHERE d.id = $2::uuid OR d.id IN (
      SELECT coalesce(v.dealer_id, v.film_dealer_id) FROM studio.scene_versions v WHERE v.scene_id = $1
    ) ORDER BY d.id`,
    [sceneId, dealerId],
  )).rows;
  const dealrar = await lasDealrar();
  // Ett uuid i gemener har samma ordning som text och i databasen.
  const personer = [...new Set(dealrar.flatMap(({ person }) => person ?? []))].toSorted();
  for (const person of personer) await taPersonlas(tx, person, 'delat');
  for (const { id } of dealrar) await taDealerlas(tx, id, 'ensamt');
  const lasta = new Set(dealrar.map(({ id, person }) => `${id} ${person}`));
  if ((await lasDealrar()).some(({ id, person }) => !lasta.has(`${id} ${person}`))) throw new SakertFel('inaktuell', 409);
}

/** En låst version av slaget stillbild. Den har ingen egen dealer, men byter scenen från en tas de förra dealrarnas lås. */
export async function frysStillbild(tx: Tx, scen: Scendelar): Promise<'ny' | 'fanns'> {
  await taScenensLas(tx, scen.sceneId, null);
  return frys(tx, scen, null);
}

/**
 * En raderad dealer ger saknas, vare sig den raderades själv eller med sin person. Prövas sist, under dealerns lås: är filerna borta
 * har scenen redan nekats, men har en annan dealer exakt samma filer ligger de kvar. En dealer som bara är tagen ur listan går.
 */
async function nekaRaderad(tx: Tx, dealerId: string): Promise<void> {
  const { rows } = await tx.query("SELECT FROM studio.dealers WHERE id = $1 AND status = 'retired' AND label = $2", [dealerId, RADERAD_DEALER]);
  if (rows.length > 0) throw new SakertFel('saknas', 404);
}

/**
 * En låst version med en docka. Anroparen har redan tagit bolagens lås, om den tar några. Dealerns version, bakningen och
 * schemat är rader som redan finns, och riggens version läses ur dealerns rigg. En okänd dealer eller version ger saknas.
 */
export async function frysDocka(tx: Tx, scen: Scendelar & Dockval): Promise<'ny' | 'fanns'> {
  const { sceneId, dealer } = scen;
  if (!UUID.test(sceneId) || !UUID.test(dealer.id)) throw new SakertFel('saknas', 404);
  await taScenensLas(tx, sceneId, dealer.id);
  const { rows: [docka] } = await tx.query<{ riggversion: string; bakad: boolean }>(
    `SELECT r.name AS riggversion, EXISTS (
      SELECT FROM studio.motion_bakes k WHERE k.dealer_id = v.dealer_id AND k.dealer_version = v.version AND k.bake_version = $3
    ) AS bakad
    FROM studio.dealer_versions v JOIN studio.rigs r ON r.id = v.rig_id WHERE v.dealer_id = $1 AND v.version = $2`,
    [dealer.id, dealer.version, dealer.bakning],
  );
  if (!docka) throw new SakertFel('saknas', 404);
  // Databasens spärr nekar också en bakning utan rader, men med ett rått fel.
  if (!docka.bakad) throw new SakertFel('ogiltigt', 422);
  const utfall = await frys(tx, scen, { dealer, schema: scen.schema, riggversion: docka.riggversion });
  await nekaRaderad(tx, dealer.id);
  return utfall;
}

/**
 * En låst version med en filmdealer. Som `frysDocka`, men schemat är det som filmdealerns version är gjord för. Kräver en
 * godkänd version med minst ett klipp, och att varje film och kortspår når spelaren, annars blir det ogiltigt. En okänd dealer
 * eller version ger saknas. Scenen går inte att lägga ut än: det nekar `provaScen`.
 */
export async function frysFilm(tx: Tx, scen: Scendelar & Filmval): Promise<'ny' | 'fanns'> {
  const { sceneId, version, filmdealer, schema } = scen;
  if (!UUID.test(sceneId) || !UUID.test(filmdealer.id)) throw new SakertFel('saknas', 404);
  await taScenensLas(tx, sceneId, filmdealer.id);
  const { rows: [film] } = await tx.query<{ duger: boolean }>(
    `SELECT v.review = 'approved' AND v.schedule_id = $3 AND v.schedule_version = $4 AND EXISTS (
      SELECT FROM studio.film_dealer_clips k WHERE k.dealer_id = v.dealer_id AND k.dealer_version = v.version AND k.choice <> 'bortvald'
    ) AS duger FROM studio.film_dealer_versions v WHERE v.dealer_id = $1 AND v.version = $2`,
    [filmdealer.id, filmdealer.version, schema.id, schema.version],
  );
  if (!film) throw new SakertFel('saknas', 404);
  if (!film.duger) throw new SakertFel('ogiltigt', 422);
  const utfall = await frys(tx, scen, { filmdealer, schema });
  // Efter låset på scenens filer. Vyn visar varken en fil som är på väg bort eller ett underlag.
  const { rows: [filerna] } = await tx.query<{ borta: boolean }>(
    `SELECT EXISTS (
      SELECT FROM studio.film_dealer_clips k
      JOIN studio.film_clips c ON c.id = k.clip_id
      CROSS JOIN LATERAL (VALUES ('film', c.film_asset_id), ('card_track', c.track_asset_id)) AS d (part, asset_id)
      WHERE k.dealer_id = $3 AND k.dealer_version = $4 AND k.choice <> 'bortvald' AND d.asset_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM studio.scene_files f
        WHERE f.scene_id = $1 AND f.scene_version = $2 AND f.film_clip_id = c.id AND f.part = d.part AND f.store = 'public'
      )
    ) AS borta`,
    [sceneId, version, filmdealer.id, filmdealer.version],
  );
  if (filerna!.borta) throw new SakertFel('ogiltigt', 422);
  await nekaRaderad(tx, filmdealer.id);
  return utfall;
}

// Studions utkast, som rollen studio -----------------------------------------------------------------------------------

/** Drivrutinens eget fel kan bära hela raden, också namnet. Det byts mot ett utan värden. */
async function utanVarden<T>(arbete: Promise<T>): Promise<T> {
  try {
    return await arbete;
  } catch (fel) {
    throw fel instanceof SakertFel ? fel : saktDatabasfel(fel);
  }
}
const fraga = async <R extends Rad>(tx: Tx, sql: string, varden: readonly unknown[]): Promise<R[]> => (await utanVarden(tx.query<R>(sql, varden))).rows;

const UTKASTET = 'id, label AS namn, draft, revision';

/** Går personen att visa? En dealer utan person har ingen som kan raderas. */
const gallerPersonen = (personer: readonly Personkort[], person: string | null): boolean =>
  person === null || personer.some(({ id, lage }) => id === person && lage !== 'raderas' && lage !== 'raderad');

/**
 * Går dealern i utkastet att välja? Docka och film är inga rader och går alltid. En filmdealer får personens lås delat och sedan
 * sitt eget delat, och allt läses efter väntan: då hinner ingen radering emellan. Fick dealern en person under väntan är den
 * personen inte låst, och då blir svaret inaktuell.
 */
async function taUtkastetsDealer(tx: Tx, dealer: string): Promise<{ finns: boolean; person: string | null }> {
  if (!UUID.test(dealer)) return { finns: true, person: null };
  const las = async () => (await fraga<{ finns: boolean; person: string | null }>(
    tx, "SELECT kind = 'film' AND status <> 'retired' AS finns, person_id AS person FROM studio.dealers WHERE id = $1", [dealer],
  ))[0] ?? { finns: false, person: null };
  const { person } = await las();
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, dealer, 'delat');
  const efter = await las();
  if (efter.person !== person) throw new SakertFel('inaktuell', 409);
  return efter;
}

/**
 * Tar låsen för det som ska sparas och säger vad som hindrar det, eller null. Felet kastas inte här: samma innehåll som det
 * sparade är aldrig fel, och en krock visas före det.
 */
async function provaInnehallet(tx: Tx, namn: string, { dealer }: Scenutkast, nu: Date): Promise<SakertFel | null> {
  const { finns, person } = await taUtkastetsDealer(tx, dealer);
  const personer = await lasPersoner(tx, nu);
  return finns && gallerPersonen(personer, person) ? namnhinder(personer, namn) : new SakertFel('ogiltigt', 422);
}

/** Namnet som det sparas. Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. */
function kravInnehall(val: { namn: string; utkast: Scenutkast }): string {
  const namn = renatNamn(val.namn);
  if (namn === null || provaUtkast(val.utkast).length > 0) throw new SakertFel('ogiltigt', 422);
  return namn;
}

/** Scenens rad, låst till transaktionens slut. Null när den saknas eller är raderad. */
async function lasSparad(tx: Tx, sceneId: string): Promise<Sparadscen | null> {
  const [rad] = await fraga<Utkastrad>(tx, `SELECT ${UTKASTET} FROM studio.scenes WHERE id = $1 AND erased_at IS NULL FOR UPDATE`, [sceneId]);
  return rad ? sparadUr(rad) : null;
}

/**
 * En ny scen med sitt första utkast. Id:t kommer från den som anropar, i gemener, så att ett tappat svar inte ger två scener. Finns
 * det redan blir svaret `oforandrat` när innehållet är detsamma, annars `krock` med det sparade. En raderad scen ger saknas.
 */
export async function skapaUtkast(
  tx: Tx, ny: { sceneId: string; namn: string; utkast: Scenutkast; skapadAv: string; nu: Date },
): Promise<Sparsvar> {
  const { sceneId, utkast, skapadAv, nu } = ny;
  const namn = kravInnehall(ny);
  if (!UUID.test(sceneId) || sceneId !== sceneId.toLowerCase()) throw new SakertFel('ogiltigt', 422);
  const hinder = await provaInnehallet(tx, namn, utkast, nu);
  // Skapar någon annan samma scen just nu väntar satsen på den, och läsningen nedan ser hela raden.
  const [nya] = hinder ? [] : await fraga<Utkastrad>(
    tx,
    `INSERT INTO studio.scenes (id, label, draft, created_by, created_at, saved_at) VALUES ($1, $2, $3::jsonb, $4, $5, now())
    ON CONFLICT (id) DO NOTHING RETURNING ${UTKASTET}`,
    [sceneId, namn, JSON.stringify(utkast), skapadAv, nu],
  );
  if (nya) return { utfall: 'sparat', scen: sparadUr(nya) };
  const scen = await lasSparad(tx, sceneId);
  if (!scen) throw hinder ?? new SakertFel('saknas', 404);
  return { utfall: scen.namn === namn && sammaUtkast(scen.utkast, utkast) ? 'oforandrat' : 'krock', scen };
}

/**
 * Sparar namnet och valen. Bara utkastet ändras: en låst version är fast, och bolagen har kvar den. `utlagt` i utkastet bevaras.
 *
 * Chefen och bolagen läser kolumnen `label`, och Nytt spel föreslår den som spelets namn. Har scenen en låst version väntar ett
 * nytt namn därför i utkastet, som `namn`, tills scenen läggs ut. Den som låser en version väntar på scenens rad, så satsen ser den.
 *
 * Samma innehåll som det sparade ger `oforandrat`, också med en gammal revision: då är det samma tryck en gång till. Annat innehåll
 * med fel revision ger `krock` med det sparade. I båda fallen skrivs inget. En okänd eller raderad scen ger saknas.
 *
 * `saved_at` är alltid databasens klocka, som i kolumnens förval, så att alla scener ordnas efter samma.
 */
export async function sparaUtkast(
  tx: Tx, val: { sceneId: string; namn: string; utkast: Scenutkast; expectedRevision: number; nu: Date },
): Promise<Sparsvar> {
  const { sceneId, utkast, expectedRevision, nu } = val;
  const namn = kravInnehall(val);
  if (!UUID.test(sceneId)) throw new SakertFel('saknas', 404);
  // Personen och dealern före scenens rad, som i raderingen. Annars kan de två vänta på varandra.
  const hinder = await provaInnehallet(tx, namn, utkast, nu);
  const scen = await lasSparad(tx, sceneId);
  if (!scen) throw new SakertFel('saknas', 404);
  if (scen.namn === namn && sammaUtkast(scen.utkast, utkast)) return { utfall: 'oforandrat', scen };
  if (scen.revision !== expectedRevision) return { utfall: 'krock', scen };
  if (hinder) throw hinder;
  const [rad] = await fraga<Utkastrad>(
    tx,
    `UPDATE studio.scenes SET label = CASE WHEN v.last THEN label ELSE $2::text END, revision = revision + 1, saved_at = now(),
      draft = $3::jsonb || CASE WHEN draft ? 'utlagt' THEN jsonb_build_object('utlagt', draft -> 'utlagt') ELSE '{}' END
        || CASE WHEN v.last AND label <> $2::text THEN jsonb_build_object('namn', $2::text) ELSE '{}' END
    FROM (SELECT EXISTS (SELECT FROM studio.scene_versions s WHERE s.scene_id = $1) AS last) v
    WHERE id = $1 RETURNING ${UTKASTET}`,
    [sceneId, namn, JSON.stringify(utkast)],
  );
  return { utfall: 'sparat', scen: sparadUr(rad!) };
}

/**
 * Studions scener, den senast sparade först. Med id:n bara de scenerna. En undanlagd är med och en raderad aldrig. Namnen är bara för Scouts
 * egna sidor. Rollen webb nekas.
 */
export async function lasScenposter(db: Las, sceneIds?: readonly string[]): Promise<readonly Scenpost[]> {
  const { rows } = await db.query<Postrad>(
    `SELECT ${UTKASTET}, status = 'retired' AS undanlagd, saved_at AS sparad,
      EXISTS (SELECT FROM publish.operator_scenes o WHERE o.scene_id = n.id AND o.revoked_at IS NULL) AS tilldelad,
      (SELECT jsonb_build_object('slag', s.dealer_kind, 'dealer', s.film_dealer_id, 'bord', t.label, 'bakgrund', b.label, 'bild', (
          SELECT f.path FROM studio.scene_files f
          WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.part = 'still' AND f.store = 'public'))
        FROM studio.scene_versions s
        JOIN studio.table_designs t ON t.id = s.table_design_id
        JOIN studio.backgrounds b ON b.id = s.background_id
        WHERE s.scene_id = n.id ORDER BY s.version DESC LIMIT 1) AS last
    FROM studio.scenes n WHERE n.erased_at IS NULL AND ($1::uuid[] IS NULL OR n.id = ANY ($1::uuid[]))
    ORDER BY n.saved_at DESC, n.id`,
    [sceneIds ?? null],
  );
  return rows.map(scenpostUr);
}

/**
 * Lägger undan scenen eller tar tillbaka den. En undanlagd scen går inte att välja för ett bolag i ett nytt spel, och ett spel som
 * visar den fortsätter. Revisionen ändras inte, så den som har scenen öppen får ingen krock. `saved_at` ändras inte heller: det är ingen sparning.
 */
export async function sattScenlage(tx: Tx, { sceneId, undanlagd }: { sceneId: string; undanlagd: boolean }): Promise<'sparat' | 'oforandrat'> {
  if (!UUID.test(sceneId)) throw new SakertFel('saknas', 404);
  const status = undanlagd ? 'retired' : 'active';
  const [rad] = await fraga<{ status: string }>(tx, 'SELECT status FROM studio.scenes WHERE id = $1 AND erased_at IS NULL FOR UPDATE', [sceneId]);
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.status === status) return 'oforandrat';
  await fraga(tx, 'UPDATE studio.scenes SET status = $2 WHERE id = $1', [sceneId, status]);
  return 'sparat';
}

// Lägg ut, som rollen studio --------------------------------------------------------------------------------------------

/** Dealerns egna val läggs över standardlistan. Både den och Standarddealern kommer ur startinnehållet. */
const STANDARDLISTAN = fastId('schema', 'standard-1');

/**
 * Dockans dealer och den senaste standardlistan, som `lasDealernsRorelser` tar dem. *Lägg ut* lägger valen över samma lista. Null
 * när ingen lista är inlagd.
 */
export async function lasDockansLista(db: Las): Promise<{ dealerId: string; lista: { id: string; version: number } } | null> {
  const { rows: [rad] } = await db.query<{ version: number | null }>('SELECT max(version) AS version FROM studio.motion_schedules WHERE id = $1', [STANDARDLISTAN]);
  return rad && rad.version !== null ? { dealerId: STANDARDDEALERN, lista: { id: STANDARDLISTAN, version: rad.version } } : null;
}

/**
 * `scen` är det sparade. Vid `krock` är det någon annans, och inget är skrivet. Vid `brister` säger listan i ord vad som hindrar att
 * scenen läggs ut, och anroparen rullar tillbaka. `oforandrad` är den senaste versionen, när innehållet är detsamma. `dealerId` är
 * null för en stillbild, och `underlag` är det som `provaScen` tar. Utan `harBordsfil` ser spelaren ett platt bord utan dealer.
 * `nyttNamn` är sant när ett namn som väntade nu blev scenens, också när versionen är densamma. `anmarkningar` säger i ord vad som
 * saknas utan att stoppa: frivilliga kort där inget klipp är valt.
 */
export type Versionssvar =
  | { readonly utfall: 'krock'; readonly scen: Sparadscen }
  | { readonly utfall: 'brister'; readonly scen: Sparadscen; readonly brister: readonly string[] }
  | {
    readonly utfall: 'ny' | 'oforandrad'; readonly scen: Sparadscen; readonly version: number; readonly dealerId: string | null;
    readonly underlag: Scenunderlag; readonly harBordsfil: boolean; readonly nyttNamn: boolean; readonly anmarkningar: readonly string[];
  };

/** Namnen på de rader ur biblioteket som utkastet har valt. En kod som inte är ett uuid är ingen sådan rad. */
async function lasEgnaNamn(tx: Tx, utkast: Scenutkast | null): Promise<readonly string[]> {
  const koder = utkast ? [utkast.bakgrund, utkast.bord].filter((kod) => UUID.test(kod)) : [];
  if (koder.length === 0) return [];
  const rader = await fraga<{ namn: string }>(
    tx,
    `SELECT label AS namn FROM studio.backgrounds WHERE id = ANY ($1::uuid[])
    UNION ALL SELECT label FROM studio.table_designs WHERE id = ANY ($1::uuid[])`,
    [koder],
  );
  return rader.map(({ namn }) => namn);
}

/** Går dealern att lägga ut nu? Kräver dealerns lås. En stillbild har ingen dealer. */
async function dealerbrister(tx: Tx, dealerId: string | null, personer: readonly Personkort[]): Promise<readonly string[]> {
  if (dealerId === null) return [];
  const [dealer] = await fraga<{ slag: 'docka' | 'film'; status: 'draft' | 'ready' | 'retired'; person: string | null }>(
    tx, 'SELECT kind AS slag, status, person_id AS person FROM studio.dealers WHERE id = $1', [dealerId],
  );
  if (!dealer) return ['Dealern är inte inlagd än.'];
  if (dealer.slag === 'film') return [FILMBRIST];
  if (dealer.status === 'retired' || !gallerPersonen(personer, dealer.person)) return ['Dealern går inte att välja längre.'];
  return dealer.status === 'ready' ? [] : ['Dealern är inte godkänd än.'];
}

/** `docka` är null när utkastet inte har någon, och när en brist hindrar den. */
type Dockprov = { readonly docka: Docka | null; readonly brister: readonly string[]; readonly anmarkningar: readonly string[] };
const utanDocka = (...brister: readonly string[]): Dockprov => ({ docka: null, brister, anmarkningar: [] });

/**
 * Standarddealerns senast godkända version, dess högsta bakning och schemat med dealerns egna val över den senaste standardlistan.
 * Annars det som hindrar, i ord. Har dealern nya val skrivs deras schema här. Kräver dealerns lås ensamt.
 */
async function senasteDockan(tx: Tx): Promise<Dockprov> {
  const [docka] = await fraga<{ version: number; riggversion: string; bakning: number | null }>(
    tx,
    `SELECT v.version, r.name AS riggversion,
      (SELECT max(k.bake_version) FROM studio.motion_bakes k WHERE k.dealer_id = v.dealer_id AND k.dealer_version = v.version) AS bakning
    FROM studio.dealer_versions v JOIN studio.rigs r ON r.id = v.rig_id
    WHERE v.dealer_id = $1 AND v.review = 'approved' ORDER BY v.version DESC LIMIT 1`,
    [STANDARDDEALERN],
  );
  if (!docka) return utanDocka('Dockan är inte godkänd.');
  const { version, riggversion, bakning } = docka;
  const lista = await lasDockansLista(tx);
  if (bakning === null || !lista) return utanDocka('Dockan har inga rörelser.');
  const valen = await frysDealernsSchema(tx, lista);
  if (valen.utfall === 'brister') return utanDocka(...kortbrister(valen.brister));
  return {
    docka: { dealer: { id: STANDARDDEALERN, version, bakning }, schema: valen.schema, riggversion }, brister: [], anmarkningar: tommaKort(valen.tomma),
  };
}

type Senaste = { version: number; dealerId: string | null; stillbild: string | null };

/** Det som hindrar att det sparade läggs ut, allt på en gång, och dockan när utkastet har en. Bara `senasteDockan` kan skriva. */
async function provaSparat(
  tx: Tx, utkast: Scenutkast | null, senaste: Senaste | undefined, personer: readonly Personkort[],
): Promise<Dockprov> {
  if (!utkast) {
    return utanDocka(...(senaste ? await dealerbrister(tx, senaste.dealerId, personer) : ['Scenen är tom. Välj dealer, bakgrund och bord, och spara.']));
  }
  const avDealern = utkast.dealer === 'docka' ? await dealerbrister(tx, STANDARDDEALERN, personer) : [FILMBRIST];
  const provad = avDealern.length === 0 ? await senasteDockan(tx) : utanDocka(...avDealern);
  return { ...provad, brister: [...provad.brister, ...(await valbrister(tx, utkast))] };
}

/**
 * Den gemensamma 3D-filen: den ur startinnehållets senast sparade bord med samma form, om spelaren kan hämta den. Ett sådant bord
 * känns igen på sitt id, som räknas ur koden i BORDEN och filen. Ett eget bord i biblioteket räknas aldrig, och inte heller en rad
 * som `sparaVal` har gjort åt det: annars hade varje scen fått dess fil.
 */
async function senasteBordsfil(tx: Tx): Promise<string | null> {
  const rader = await fraga<{ bord: string; fil: string }>(
    tx,
    `SELECT t.id AS bord, a.id AS fil FROM studio.table_designs t JOIN studio.assets a ON a.id = t.asset_id
    WHERE t.table_shape = $1 AND a.kind = 'bord' AND a.store = 'public' AND a.delete_requested_at IS NULL
    ORDER BY t.created_at DESC, t.id`,
    [MATT.form],
  );
  return rader.find(({ bord, fil }) => BORDEN.some(({ id }) => bordMedFil(id, fil) === bord))?.fil ?? null;
}

/** En publik fil kan inte bära en person. Därför får bara en dealer utan person en bild, vad grinden för personfiler än säger. */
async function arUtanPerson(db: Las, dealerId: string): Promise<boolean> {
  return (await db.query('SELECT FROM studio.dealers WHERE id = $1 AND person_id IS NULL', [dealerId])).rows.length > 0;
}

/**
 * Får sparningen en egen bild? Nej är ett SakertFel: saknas för en okänd, raderad eller tom scen, inaktuell när något annat är
 * sparat, och nekad när dealern har en person eller är en film, som inte går att lägga ut än. Läser bara, och tar inget lås: personen
 * prövas igen när versionen låses.
 */
export async function kravStillbildsplats(db: Las, { sceneId, revision }: Sparning): Promise<void> {
  if (!UUID.test(sceneId)) throw new SakertFel('saknas', 404);
  const { rows: [rad] } = await db.query<Utkastrad>(`SELECT ${UTKASTET} FROM studio.scenes WHERE id = $1 AND erased_at IS NULL`, [sceneId]);
  const utkast = rad && sparadUr(rad).utkast;
  if (!utkast) throw new SakertFel('saknas', 404);
  if (rad.revision !== revision) throw new SakertFel('inaktuell', 409);
  if (utkast.dealer !== 'docka' || !(await arUtanPerson(db, STANDARDDEALERN))) throw new SakertFel('nekad', 403);
}

/**
 * Utkastet med dockan som en låst version: den senaste när innehållet är detsamma, annars nästa nummer. Bilden räknas inte som en
 * ändring: den jämförs med sig själv, och bara en ny version får sparningens.
 */
async function lasUtkastet(
  tx: Tx, scen: { sceneId: string; revision: number; utkast: Scenutkast; senaste: Senaste | undefined; skapadAv: string }, docka: Docka,
): Promise<{ utfall: 'ny' | 'oforandrad'; version: number }> {
  const { sceneId, revision, utkast, senaste, skapadAv } = scen;
  const delar = { ...(await sparaVal(tx, utkast, await senasteBordsfil(tx))), stol: null };
  if (senaste && await harInnehallet(tx, sceneId, senaste.version, innehallet({ ...delar, stillbild: senaste.stillbild }, docka))) {
    return { utfall: 'oforandrad', version: senaste.version };
  }
  const version = (senaste?.version ?? 0) + 1;
  // Dealerns lås är taget, så den får ingen person under tiden.
  const stillbild = await arUtanPerson(tx, docka.dealer.id) ? await taStillbilden(tx, { sceneId, revision }) : null;
  // En stillbild tar inga lås. Låser någon annan en just nu är numret redan taget.
  if (!(await laggInVersion(tx, sceneId, version, innehallet({ ...delar, stillbild }, docka), skapadAv))) throw new SakertFel('inaktuell', 409);
  return { utfall: 'ny', version };
}

/**
 * Låser det sparade utkastet som en ny version, och skriver scenens namn och `utlagt`. Är innehållet lika med den senaste versionens
 * blir det ingen ny. En scen utan utkast lämnar sin senaste version, och dealerns val når den inte. Revisionen höjs inte, så den som
 * har scenen öppen i steg 4 får ingen krock. Att lägga ut är ingen sparning, så `saved_at` står också kvar.
 *
 * Anroparen har redan tagit bolagens lås. Här tas personernas delat, dealrarnas ensamt och sist scenens rad, och allt läses efter
 * väntan. Sedan kör anroparen `provaScen` på underlaget: först då är scenen prövad.
 *
 * En okänd och en raderad scen ger saknas. Heter scenen som en person, eller nämner namnet på en rad ur biblioteket en, blir det
 * personens_namn. Inaktuell betyder att något ändrades i samma stund: gör om hela transaktionen.
 */
export async function sparaScenversion(
  tx: Tx, { sceneId, expectedRevision, skapadAv, nu }: { sceneId: string; expectedRevision: number; skapadAv: string; nu: Date },
): Promise<Versionssvar> {
  if (!UUID.test(sceneId)) throw new SakertFel('saknas', 404);
  await taScenensLas(tx, sceneId, STANDARDDEALERN);
  const [rad] = await fraga<Utkastrad & { undanlagd: boolean }>(
    tx, `SELECT ${UTKASTET}, status = 'retired' AS undanlagd FROM studio.scenes WHERE id = $1 AND erased_at IS NULL FOR UPDATE`, [sceneId],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  const scen = sparadUr(rad);
  if (scen.revision !== expectedRevision) return { utfall: 'krock', scen };
  const personer = await lasPersoner(tx, nu);
  // Också raderna ur biblioteket, och före bristerna: de skriver ut radens namn, och bolaget ser det. Källan och licensen gör det inte.
  const egna = await lasEgnaNamn(tx, scen.utkast);
  const namnen = namnhinder(personer, scen.namn) ?? (egna.length > 0 ? personhinder(await medDealrarnasNamn(tx, personer), egna) : null);
  if (namnen) throw namnen;

  const [senaste] = await fraga<Senaste>(
    tx,
    `SELECT version, coalesce(dealer_id, film_dealer_id) AS "dealerId", still_asset_id AS stillbild FROM studio.scene_versions WHERE scene_id = $1
    ORDER BY version DESC LIMIT 1`,
    [sceneId],
  );
  const { docka, brister, anmarkningar } = await provaSparat(tx, scen.utkast, senaste, personer);
  if (rad.undanlagd || brister.length > 0) {
    return { utfall: 'brister', scen, brister: [...(rad.undanlagd ? ['Scenen är undanlagd. Ta tillbaka den först.'] : []), ...brister] };
  }
  try {
    const { utfall, version } = scen.utkast && docka
      ? await lasUtkastet(tx, { sceneId, revision: scen.revision, utkast: scen.utkast, senaste, skapadAv }, docka)
      : { utfall: 'oforandrad' as const, version: senaste!.version };
    const underlag = await lasLast(tx, sceneId, version);
    if (underlag.rattighet === 'blocked') return { utfall: 'brister', scen, brister: [...scenbrister(underlag), 'En av dealerns rörelser får inte visas.'] };
    await skrivUtlagt(tx, scen);
    const dealerId = docka?.dealer.id ?? senaste?.dealerId ?? null;
    return { utfall, scen, version, dealerId, underlag, harBordsfil: await harBordsfil(tx, sceneId, version), nyttNamn: scen.namn !== rad.namn, anmarkningar };
  } catch (fel) {
    // En fil togs bort mellan frågan och låset. Nästa försök ser det, och då är det en brist i ord.
    throw fel instanceof SakertFel && fel.kod === 'saknas' ? new SakertFel('inaktuell', 409) : fel;
  }
}

/** Härifrån läser chefen och bolagen det nya namnet. Står allt redan så skrivs inget. */
async function skrivUtlagt(tx: Tx, { id, namn, utkast }: Sparadscen): Promise<void> {
  await fraga(
    tx,
    `UPDATE studio.scenes SET label = $2, draft = (draft - 'namn') || $3::jsonb
    WHERE id = $1 AND (label, draft) IS DISTINCT FROM ($2::text, (draft - 'namn') || $3::jsonb)`,
    [id, namn, JSON.stringify(utkast ? { utlagt: utkast } : {})],
  );
}

async function harBordsfil(tx: Tx, sceneId: string, version: number): Promise<boolean> {
  const rader = await fraga(
    tx, "SELECT FROM studio.scene_files WHERE scene_id = $1 AND scene_version = $2 AND part = 'table' AND store = 'public'", [sceneId, version],
  );
  return rader.length > 0;
}

/** Formen på vart och ett av borden, på id i gemener, som `foljScenen` i grund/publicering tar dem. Ett okänt bord är inte med. */
export async function lasBordsformer(db: Las, bord: readonly string[]): Promise<Bordsformer> {
  const { rows } = await db.query<{ id: string; form: string }>('SELECT id, table_shape AS form FROM studio.table_designs WHERE id = ANY ($1::uuid[])', [bord]);
  return Object.fromEntries(rows.map(({ id, form }) => [id, form]));
}

// Klipp som ska bort, som rollen studio --------------------------------------------------------------------------------

type Klippfraga = { readonly dealerId: string; readonly klipp: readonly Klippref[] };
const versionen = (klipp: Klippref): number | null => (klipp.slag === 'film' ? null : klipp.version);
const kravKlipp = ({ dealerId, klipp }: Klippfraga): void => {
  if (!klipp.every((ett) => harRattForm(ett.id, versionen(ett) ?? 1, dealerId))) throw new SakertFel('ogiltigt', 422);
};
/** Dealern är $1 och klippen $2 och $3, id och version. Ett filmklipp har ingen version, så där är den null. */
const klippvarden = ({ dealerId, klipp }: Klippfraga): readonly unknown[] => [dealerId, klipp.map(({ id }) => id), klipp.map(versionen)];

/**
 * `raderade` är varje dealers raderade klipp, och `filer` klippens egna filer hos dealern i $1: filen till en egen rörelse, de bakade
 * i varje dockversion och bakning, och ett filmklipps film och kortspår. Är en egen rörelse gjord ur en som redan är raderad räknas
 * också den rörelsens fil hit. Den hölls kvar för klippets skull, och ingen annan kommer att begära bort den.
 */
const KLIPPENS_FILER = `raderade AS (
      SELECT c.dealer_id, coalesce(c.motion_id, c.clip_id) AS id, c.motion_version AS version FROM studio.clip_choices c WHERE c.removed_at IS NOT NULL
    ), egna AS (
      SELECT v.motion_id, v.version, v.asset_id, v.derived_motion_id, v.derived_motion_version
      FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE m.dealer_id = $1
    ), gjorda AS (
      SELECT g.motion_id AS id, g.version, g.asset_id, g.derived_motion_id, g.derived_motion_version FROM egna g
      UNION
      SELECT g.id, g.version, k.asset_id, k.derived_motion_id, k.derived_motion_version FROM gjorda g
      JOIN egna k ON k.motion_id = g.derived_motion_id AND k.version = g.derived_motion_version
      JOIN raderade r ON r.dealer_id = $1 AND r.id = k.motion_id AND r.version = k.version
    ), filer AS (
      SELECT g.id, g.version, g.asset_id FROM gjorda g
      UNION
      SELECT b.motion_id, b.motion_version, b.asset_id FROM studio.motion_bakes b WHERE b.dealer_id = $1
      UNION
      SELECT c.id, NULL, d.asset_id FROM studio.film_clips c CROSS JOIN LATERAL (VALUES (c.film_asset_id), (c.track_asset_id)) AS d (asset_id)
      WHERE c.dealer_id = $1 AND d.asset_id IS NOT NULL
    )`;

/**
 * De låsta scenversionerna där klippet inte är bortvalt, ett svar per klipp i frågans ordning. Det är de som `studio.locked_scene_assets`
 * räknar: schemats rader för en docka och filmdealerns klipp för en film. Också en gammal, en undanlagd och en raderad scen är med, för
 * ett spel kan använda den. Ett okänt klipp och en annan dealers ger en tom lista, och `taBortKlipp` nekar dem.
 *
 * Har dealern eller en annan dealer redan raderat ett klipp med samma fil är det klippets versioner också med. De visar filen, så den
 * blir fri först när ingen använder dem heller.
 *
 * Fel form ger ogiltigt. Inga lås tas: läs igen under dealerns lås innan något raderas.
 */
export async function lasKlippscener(db: Las, val: Klippfraga): Promise<readonly { readonly klipp: Klippref; readonly scener: readonly Klippscen[] }[]> {
  kravKlipp(val);
  const { rows } = await db.query<Klippscen & { nr: number }>(
    `WITH RECURSIVE ${KLIPPENS_FILER}, visade AS (
      SELECT r.dealer_id, r.id, r.version, b.asset_id FROM raderade r
      JOIN studio.motion_bakes b ON b.dealer_id = r.dealer_id AND b.motion_id = r.id AND b.motion_version = r.version
      UNION
      SELECT r.dealer_id, r.id, r.version, d.asset_id FROM raderade r
      JOIN studio.film_clips c ON r.version IS NULL AND c.id = r.id AND c.dealer_id = r.dealer_id
      CROSS JOIN LATERAL (VALUES (c.film_asset_id), (c.track_asset_id)) AS d (asset_id)
    ), sokta AS (
      SELECT f.nr, $1::uuid AS dealer_id, f.id, f.version FROM unnest($2::uuid[], $3::integer[]) WITH ORDINALITY AS f (id, version, nr)
      UNION
      SELECT f.nr, v.dealer_id, v.id, v.version FROM unnest($2::uuid[], $3::integer[]) WITH ORDINALITY AS f (id, version, nr)
      JOIN filer a ON a.id = f.id AND a.version IS NOT DISTINCT FROM f.version
      JOIN visade v ON v.asset_id = a.asset_id
    ), har AS (
      SELECT k.nr, v.scene_id, v.version FROM sokta k
      JOIN studio.motion_schedule_items i ON i.motion_id = k.id AND i.motion_version = k.version AND i.choice <> 'bortvald'
      JOIN studio.scene_versions v ON v.schedule_id = i.schedule_id AND v.schedule_version = i.schedule_version AND v.dealer_id = k.dealer_id
      UNION
      SELECT k.nr, v.scene_id, v.version FROM sokta k
      JOIN studio.film_dealer_clips i ON k.version IS NULL AND i.clip_id = k.id AND i.dealer_id = k.dealer_id AND i.choice <> 'bortvald'
      JOIN studio.scene_versions v ON v.film_dealer_id = i.dealer_id AND v.film_dealer_version = i.dealer_version
    )
    SELECT h.nr::integer AS nr, h.scene_id AS "sceneId", h.version AS "sceneVersion",
      ${DEALERN_KLAR} AND EXISTS (SELECT FROM publish.operator_scenes o WHERE o.scene_id = n.id AND ${GAR_ATT_VALJA}) AS valbar
    FROM har h
    JOIN studio.scene_versions s ON s.scene_id = h.scene_id AND s.version = h.version
    JOIN studio.scenes n ON n.id = s.scene_id
    LEFT JOIN studio.dealers e ON e.id = coalesce(s.dealer_id, s.film_dealer_id)
    ORDER BY h.scene_id, h.version`,
    klippvarden(val),
  );
  const perKlipp = Map.groupBy(rows, ({ nr }) => nr);
  return val.klipp.map((klipp, plats) => ({
    klipp, scener: (perKlipp.get(plats + 1) ?? []).map(({ sceneId, sceneVersion, valbar }) => ({ sceneId, sceneVersion, valbar })),
  }));
}

/**
 * Filerna som försvinner när dockans klipp raderas: filen till en egen rörelse, och dealerns bakade filer för rörelsen i varje
 * dockversion och bakning. Paketets rörelse och dess fil är aldrig med, för andra dockor har dem. En rörelses referens är en
 * originaltagning och står alltid kvar.
 *
 * En fil hålls kvar när något annat har den: ett filmklipp, eller en rörelse som inte är raderad, hos den här dealern eller en annan.
 * Filen till en egen rörelse hålls också kvar så länge en rörelse som är gjord ur den finns kvar. En raderad dealer håller inget.
 *
 * Tar personens lås delat, dealerns ensamt och sedan filernas rader i id-ordning, i samma transaktion som klippen raderas och filerna
 * begärs bort. Anroparen har redan tagit bolagens lås, och tar kontots sist. Här ändras inget, och låsta scener prövas inte: det gör
 * `begarRadering`. En fil i repot och en som redan är begärd bort är inte med, så ett andra anrop går.
 *
 * Ett okänt klipp, en annan dealers och en okänd dealer ger samma saknas, och ett filmklipp ogiltigt: det har `taFilmklippfiler`. Fick
 * dealern sin person under väntan blir svaret inaktuell: gör om hela transaktionen.
 */
export async function taKlippfiler(tx: Tx, val: Klippfraga): Promise<readonly string[]> {
  kravKlipp(val);
  if (val.klipp.some(({ slag }) => slag === 'film')) throw new SakertFel('ogiltigt', 422);
  const varden = klippvarden(val);
  const lasDealern = async (): Promise<{ id: string; person: string | null }> => {
    const [dealer] = await fraga<{ id: string; person: string | null }>(
      tx,
      `SELECT d.id, d.person_id AS person FROM studio.dealers d WHERE d.id = $1 AND NOT EXISTS (
        SELECT FROM unnest($2::uuid[], $3::integer[]) AS f (id, version)
        LEFT JOIN studio.motion_versions v ON v.motion_id = f.id AND v.version = f.version
        LEFT JOIN studio.motions m ON m.id = v.motion_id
        WHERE m.id IS NULL OR m.dealer_id <> $1
      )`,
      varden,
    );
    if (!dealer) throw new SakertFel('saknas', 404);
    return dealer;
  };
  // Före låset, så att ett gissat id aldrig låser en dealer.
  const { id, person } = await lasDealern();
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, id, 'ensamt');
  if ((await lasDealern()).person !== person) throw new SakertFel('inaktuell', 409);

  const egna = await fraga<{ id: string }>(
    tx,
    `WITH RECURSIVE ${KLIPPENS_FILER}
    SELECT DISTINCT e.asset_id AS id FROM filer e JOIN unnest($2::uuid[], $3::integer[]) AS f (id, version) ON f.id = e.id AND f.version = e.version`,
    varden,
  );
  // Dealerns lås stoppar inte en annan dealer som har samma fil. Filernas rader gör det, i samma ordning som i begarRadering.
  const lasta = (await fraga<{ id: string }>(
    tx,
    "SELECT id FROM studio.assets WHERE id = ANY ($1::uuid[]) AND store <> 'repo' AND delete_requested_at IS NULL ORDER BY id FOR UPDATE",
    [egna.map((fil) => fil.id)],
  )).map((fil) => fil.id);
  // I en egen fråga efter låset, så att det som sparades under väntan syns.
  const hallna = new Set((await fraga<{ id: string }>(
    tx,
    `WITH RECURSIVE borta AS (
      SELECT $1::uuid AS dealer_id, f.id, f.version FROM unnest($2::uuid[], $3::integer[]) AS f (id, version)
      UNION
      SELECT c.dealer_id, c.motion_id, c.motion_version FROM studio.clip_choices c WHERE c.motion_id IS NOT NULL AND c.removed_at IS NOT NULL
    ), dealrar AS (
      SELECT d.id FROM studio.dealers d WHERE NOT (d.status = 'retired' AND d.label = $5)
    ), rorelser AS (
      SELECT v.*, (m.dealer_id, v.motion_id, v.version) IN (SELECT b.dealer_id, b.id, b.version FROM borta b) AS borta
      FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
      WHERE m.dealer_id IS NULL OR m.dealer_id IN (SELECT d.id FROM dealrar d)
    ), behovs AS (
      SELECT r.asset_id, r.derived_motion_id, r.derived_motion_version FROM rorelser r WHERE r.borta IS NOT TRUE
      UNION
      SELECT r.asset_id, r.derived_motion_id, r.derived_motion_version FROM behovs b
      JOIN rorelser r ON r.motion_id = b.derived_motion_id AND r.version = b.derived_motion_version
    )
    SELECT h.id FROM (
      SELECT b.asset_id AS id FROM behovs b
      UNION ALL
      SELECT r.reference_asset_id FROM rorelser r
      UNION ALL
      SELECT k.asset_id FROM studio.motion_bakes k
      WHERE k.dealer_id IN (SELECT d.id FROM dealrar d) AND (k.dealer_id, k.motion_id, k.motion_version) NOT IN (SELECT b.dealer_id, b.id, b.version FROM borta b)
      UNION ALL
      SELECT unnest(ARRAY[c.film_asset_id, c.track_asset_id, c.original_asset_id, c.reference_asset_id, c.processed_asset_id])
      FROM studio.film_clips c WHERE c.dealer_id IN (SELECT d.id FROM dealrar d)
    ) h WHERE h.id = ANY ($4::uuid[])`,
    [...varden, lasta, RADERAD_DEALER],
  )).map((fil) => fil.id));
  return lasta.filter((fil) => !hallna.has(fil));
}
