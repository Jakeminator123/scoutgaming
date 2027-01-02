// Dealern, dockans versioner, de bakade rörelserna och dockbyggena i databasen. Bara för servern. Rollen studio skriver allt, och
// dealerworkern dockans versioner och byggets filer.
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel. En sparad version och en sparad bakning ändras aldrig.
import { createHash, randomUUID } from 'node:crypto';
import { type Las, type Rad, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { text } from '@scout/innehall-bord/kontroll';
import { RADERAD_DEALER, renatNamn } from '@scout/innehall-personer/kontroll';
import { dealerbevis, kravPerson, type SkrivDealerperson, taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
// Bara typen: baka.ts drar in three.
import type { Bakrad } from '@scout/innehall-rigg/baka';
import { RIGGNAMN } from '@scout/innehall-rigg/format';
import { bakmal } from './bakjobb.ts';
import { BYGGFILER, type Bygge, type Byggfil, type Byggfilslag, type Byggkalla, provaByggfil } from './byggformat.ts';
import {
  type Dealer, type Dealerpost, type Dealerradering, type Dealerrest, type Dealerscen, type Dealerslag, DOCKDELAR, type Dockdel, type Filmdealer, type Granskning, type Mottagen,
  RORELSEPROVET,
} from './format.ts';
import { provaDealer } from './kontroll.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;

/** Går aldrig att ändra och står kvar efter en radering. Den räknas därför ur id:t och aldrig ur namnet. */
const slugen = (id: string): string => `dealer-${id.slice(-12)}`;

/**
 * Lägger in dealern som ett utkast. Utan id får den ett nytt. Samma id och slag en gång till ger `fanns`, också när studion
 * har bytt namnet. Ett annat slag på samma id ger felet inaktuell, och en brist ger ogiltigt. En ny dealer med samma namn som en
 * person ger personens_namn: raderingen av personen når bara de dealrar som är knutna till personen, och den här är ingens.
 */
export async function skapaDealer(tx: Tx, ny: Dealer & { id?: string }): Promise<{ id: string; utfall: 'ny' | 'fanns' }> {
  const { id = randomUUID(), ...dealer } = ny;
  // Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen.
  if (!UUID.test(id) || provaDealer(dealer).length > 0) throw new SakertFel('ogiltigt', 422);
  const { rows: nya } = await tx.query(
    'INSERT INTO studio.dealers (id, slug, label, kind) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id',
    [id, slugen(id), dealer.namn, dealer.slag],
  );
  if (nya.length > 0) {
    if (await arPersonsNamn(tx, dealer.namn)) throw new SakertFel('personens_namn', 409);
    return { id, utfall: 'ny' };
  }
  const { rows } = await tx.query<{ kind: string }>('SELECT kind FROM studio.dealers WHERE id = $1', [id]);
  if (rows[0]?.kind !== dealer.slag) throw new SakertFel('inaktuell', 409);
  return { id, utfall: 'fanns' };
}

/** Heter en person som inte är raderad så, med stora eller små bokstäver? Jämförs här, för databasens små bokstäver beror på dess språk. */
async function arPersonsNamn(db: Las, namn: string): Promise<boolean> {
  const { rows } = await db.query<{ label: string }>("SELECT label FROM studio.persons WHERE status <> 'erased'");
  const jamfort = (ett: string): string => (renatNamn(ett) ?? ett).toLowerCase();
  return rows.some(({ label }) => jamfort(label) === jamfort(namn));
}

/** Filmdealrarna som går att välja, den nyaste först. En som är tagen ur bruk, eller vars person raderas eller är raderad, är inte med. */
export async function lasFilmdealrar(db: Las): Promise<readonly Filmdealer[]> {
  const { rows } = await db.query<Filmdealer>(
    `SELECT d.id, d.label AS namn FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id
    WHERE d.kind = 'film' AND d.status <> 'retired' AND (d.person_id IS NULL OR p.status = 'active')
    ORDER BY d.created_at DESC, d.id`,
  );
  return rows;
}

/**
 * Dockorna, den nyaste först, med den senaste versionen, dess läge och dess lätta fil för telefonen. De är null innan det finns en
 * version, och då är fil den som senast lämnades in till ta-emot-docka.
 * En som är tagen ur bruk, eller vars person raderas eller är raderad, är inte med.
 */
export async function lasDockor(db: Las): Promise<readonly Mottagen[]> {
  const { rows } = await db.query<Omit<Mottagen, 'lage'> & { review: Versionsrad['review'] | null }>(
    `SELECT d.id, d.label AS namn, d.person_id IS NOT NULL AS "medPerson", v.version, v.review, v.telefon,
      CASE WHEN v.version IS NULL THEN (
        SELECT split_part(j.target_key, '/', 4) FROM studio.jobs j
        WHERE j.kind = 'ta-emot-docka' AND starts_with(j.target_key, 'dealer/' || d.id || '/fil/') ORDER BY j.created_at DESC, j.id DESC LIMIT 1
      ) END AS fil
    FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id
    LEFT JOIN LATERAL (
      SELECT k.version, k.review, k.play_mobile_asset_id AS telefon FROM studio.dealer_versions k WHERE k.dealer_id = d.id ORDER BY k.version DESC LIMIT 1
    ) v ON true
    WHERE d.kind = 'docka' AND d.status <> 'retired' AND (d.person_id IS NULL OR p.status = 'active')
    ORDER BY d.created_at DESC, d.id`,
  );
  return rows.map(({ review, ...docka }) => ({ ...docka, lage: review === null ? null : LAGEN[review] }));
}

/** Dockorna och filmdealrarna som ingen person är knuten till, den nyaste först. En som är tagen ur bruk är inte med. */
export async function lasDealrarUtanPerson(db: Las): Promise<readonly { id: string; namn: string; slag: Dealerslag }[]> {
  const { rows } = await db.query<{ id: string; namn: string; slag: Dealerslag }>(
    `SELECT id, label AS namn, kind AS slag FROM studio.dealers WHERE person_id IS NULL AND status <> 'retired' ORDER BY created_at DESC, id`,
  );
  return rows;
}

/** Dealrarna som filen är en del av, också genom ett dockbygge. */
export async function lasFilensDealrar(db: Las, filId: string): Promise<readonly string[]> {
  krav(arId(filId));
  return (await fraga<{ id: string }>(db, 'SELECT DISTINCT dealer_id AS id FROM studio.dealer_files WHERE asset_id = $1', [filId])).map(({ id }) => id);
}

/**
 * Filerna som är inlämnade till dealern, en docka eller en film, var och en med sitt senaste jobb. `version`: filen är en del av
 * dealern. `utanfor`: jobbet har svarat, och inget hos dealern pekar på den. Den är nekad, eller så är källan en tvättad kopia.
 * `vantar`: jobbet har inte svarat, eller väntar på en storlek. En fil som är begärd bort är inte med.
 */
export async function lasInlamnade(db: Las, dealerId: string): Promise<readonly { fil: string; jobb: string; lage: 'version' | 'utanfor' | 'vantar' }[]> {
  krav(arId(dealerId));
  return fraga(
    db,
    `SELECT DISTINCT ON (j.target_key) a.id AS fil, j.id AS jobb, CASE
      WHEN j.status IN ('queued', 'running') THEN 'vantar'
      WHEN EXISTS (SELECT FROM studio.dealer_files f WHERE f.dealer_id = $1::uuid AND f.asset_id = a.id) THEN 'version'
      WHEN j.status = 'succeeded' AND j.progress ->> 'steg' <> 'handstorlek' THEN 'utanfor'
      WHEN j.last_error = 'underlag' THEN 'utanfor'
      ELSE 'vantar' END AS lage
    FROM studio.jobs j JOIN studio.assets a ON a.id::text = split_part(j.target_key, '/', 4)
    WHERE j.kind IN ('ta-emot-docka', 'las-tagning') AND starts_with(j.target_key, 'dealer/' || $1::uuid || '/fil/') AND a.delete_requested_at IS NULL
    ORDER BY j.target_key, j.created_at DESC, j.id DESC`,
    [dealerId],
  );
}

/** Det senaste jobbet för varje bild av personen som lämnades in med dockan. */
export async function lasBildjobb(db: Las, dealerId: string): Promise<readonly { fil: string; jobb: string }[]> {
  krav(arId(dealerId));
  return fraga(
    db,
    `SELECT DISTINCT ON (target_key) split_part(target_key, '/', 4) AS fil, id AS jobb FROM studio.jobs
    WHERE kind = 'tvatta-bild' AND payload ->> 'dealer' = $1 ORDER BY target_key, created_at DESC, id DESC`,
    [dealerId],
  );
}

/**
 * Skrivningen till `knytPerson`, som har låsen och personens ja. Fyller bara en tom person: en annan person byts aldrig.
 *
 * Har dealern ett jobb i kön eller ett som går blir det inaktuell. Jobbet köades utan person, så filerna det sparar hade saknat
 * personens märke, och raderingen hade aldrig hittat dem. Den som köar har dealerns lås delat (`dealerbevis`) och syns därför här.
 */
export const sattDealerperson: SkrivDealerperson = async (tx, { dealerId, personId }) => {
  krav([dealerId, personId].every(arId));
  const upptagen = await fraga(
    tx,
    `SELECT FROM studio.dealers d WHERE d.id = $1 AND d.person_id IS NULL AND EXISTS (
      SELECT FROM studio.jobs j WHERE j.status IN ('queued', 'running') AND starts_with(j.target_key, 'dealer/' || d.id || '/')
    )`,
    [dealerId],
  );
  if (upptagen.length > 0) throw new SakertFel('inaktuell', 409);
  await fraga(tx, 'UPDATE studio.dealers SET person_id = $2 WHERE id = $1 AND person_id IS NULL', [dealerId, personId]);
};

// Dockans version och bakningen ----------------------------------------------------------------------------------------

const heltal = (v: unknown, minst: number): boolean => Number.isInteger(v) && (v as number) >= minst && (v as number) <= STORST;
const kortText = (v: unknown, hogst: number): boolean => text(hogst)(v) === null;

/** Kolumnerna som bakningen fyller i, med samma gränser som databasen. De står i både dockans version och bakningens rader. */
const RADFALT: { readonly [falt in keyof Bakrad]: (v: unknown) => boolean } = {
  hand_profile: (v) => kortText(v, 40),
  hand_profile_version: (v) => heltal(v, 1),
  scene_height_mm: (v) => heltal(v, 1),
  footrest_mm: (v) => heltal(v, 0),
  profile_revision: (v) => heltal(v, 1),
  code_version: (v) => kortText(v, 100),
};
const FALTEN = Object.keys(RADFALT) as (keyof Bakrad)[];
const radenDuger = (rad: Bakrad): boolean => FALTEN.every((falt) => RADFALT[falt](rad[falt]));

type Dealerrad = { person: string | null; aktiv: boolean; slag: Dealerslag; status: 'draft' | 'ready' | 'retired' };

/**
 * Personens lås delat, om dealern har en, och sedan dealerns ensamt. Ensamt också när något bara läggs till: då hinner ingen
 * spara samma nummer emellan, och den som sedan godkänner eller låser en scen i samma transaktion har redan låset. En okänd
 * dealer ger saknas. En person som inte är aktiv, och en filmdealer, ger ogiltigt.
 */
async function taDockansLas(tx: Tx, dealerId: string): Promise<Dealerrad> {
  const las = async (): Promise<Dealerrad> => {
    const { rows: [rad] } = await tx.query<Dealerrad>(
      `SELECT d.person_id AS person, d.person_id IS NULL OR p.status = 'active' AS aktiv, d.kind AS slag, d.status
      FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id WHERE d.id = $1`,
      [dealerId],
    );
    if (!rad) throw new SakertFel('saknas', 404);
    return rad;
  };
  const { person } = await las();
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, dealerId, 'ensamt');
  const dealer = await las();
  // Dealern fick sin person under väntan, och den är inte låst.
  if (dealer.person !== person) throw new SakertFel('inaktuell', 409);
  if (!dealer.aktiv || dealer.slag !== 'docka') throw new SakertFel('ogiltigt', 422);
  return dealer;
}

/**
 * Sparar en version av dockan. Den väntar alltid på granskning. `kalla` är den tunga filen, och `dator` och `telefon` de två
 * lätta som spelaren får. Samma innehåll en gång till ger `fanns`, också när versionen är granskad. Annat innehåll på samma
 * nummer ger inaktuell och fel form ogiltigt. En okänd dealer eller rigg, och en fil som är borta eller av fel slag, ger saknas.
 */
export async function sparaDockversion(tx: Tx, docka: {
  dealerId: string; version: number; riggId: string; kalla: string | null; dator: string; telefon: string; kallhojdMm: number; rad: Bakrad;
}): Promise<'ny' | 'fanns'> {
  const { dealerId, version, riggId, kalla, dator, telefon, kallhojdMm, rad } = docka;
  const filer = [...(kalla === null ? [] : [kalla]), dator, telefon];
  if (![dealerId, riggId, ...filer].every((id) => UUID.test(id)) || !heltal(version, 1) || !heltal(kallhojdMm, 1) || !radenDuger(rad)) {
    throw new SakertFel('ogiltigt', 422);
  }
  await taDockansLas(tx, dealerId);
  const kolumner = `rig_id, source_asset_id, play_desktop_asset_id, play_mobile_asset_id, source_height_mm, ${FALTEN.join(', ')}`;
  const nytt = { rig_id: riggId, source_asset_id: kalla, play_desktop_asset_id: dator, play_mobile_asset_id: telefon, source_height_mm: kallhojdMm, ...rad };
  const { rows: [finns] } = await tx.query(`SELECT ${kolumner} FROM studio.dealer_versions WHERE dealer_id = $1 AND version = $2`, [dealerId, version]);
  if (finns) {
    if (!Object.entries(finns).every(([falt, varde]) => varde === nytt[falt as keyof typeof nytt])) throw new SakertFel('inaktuell', 409);
    return 'fanns';
  }
  await lasFilerForPekare(tx, filer.map((id) => ({ id, slag: 'dockor' as const })));
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.dealer_versions (dealer_id, version, ${kolumner})
    SELECT $1, $2, r.id, $4, $5, $6, $7, ${FALTEN.map((_, nr) => `$${nr + 8}`).join(', ')} FROM studio.rigs r WHERE r.id = $3
    RETURNING version`,
    [dealerId, version, riggId, kalla, dator, telefon, kallhojdMm, ...FALTEN.map((falt) => rad[falt])],
  );
  if (nya.length === 0) throw new SakertFel('saknas', 404);
  // En källa visas aldrig för en spelare. Är den också en lätt fil släcks dockan, även i scener som redan är låsta. Läses efter
  // raden: databasen har då filernas lås, så en annan dealer med samma fil är antingen sparad eller väntar.
  const { rows: [bada] } = await tx.query<{ krock: boolean }>(
    `SELECT EXISTS (
      SELECT FROM studio.dealer_versions v
      WHERE $1::uuid IN (v.play_desktop_asset_id, v.play_mobile_asset_id) OR v.source_asset_id IN ($2::uuid, $3::uuid)
    ) AS krock`,
    [kalla, dator, telefon],
  );
  if (bada?.krock) throw new SakertFel('ogiltigt', 422);
  return 'ny';
}

/**
 * Rör sig inte ögonen eller munnen hos versionen? Ett SQL-villkor, där `v` är raden i dealer_versions. Ingen kolumn säger det, men
 * mottagningens svar står i jobbets sista framsteg. Bristen sitter i den tunga filen, så den följer med till varje version ur samma
 * källa. Det senaste svaret gäller. En version som ingen mottagning har svarat om har ingen känd brist.
 */
const STEL = `coalesce((
  SELECT b.progress #>> '{tal,ogonMun}' = '1' FROM studio.dealer_versions w
  JOIN studio.jobs b ON b.kind = 'ta-emot-docka' AND b.status = 'succeeded' AND starts_with(b.target_key, 'dealer/' || w.dealer_id || '/fil/')
    AND b.progress ->> 'steg' = 'klar' AND b.progress #>> '{tal,version}' = w.version::text
  WHERE w.dealer_id = v.dealer_id AND w.source_asset_id = v.source_asset_id ORDER BY b.created_at DESC, b.id DESC LIMIT 1
), false)`;

/** En docka som är prövad och gjord lätt. Alla tre filerna ligger i registret. */
export type Mottagning = {
  readonly dealerId: string; readonly kalla: string; readonly dator: string; readonly telefon: string;
  readonly kallhojdMm: number; readonly rad: Bakrad;
};

/** Riggen som repot har i dag, och numret: samma källa, filer och mått har redan ett, och annars är det högsta plus ett. */
async function valjDocknummer(db: Las, docka: Mottagning): Promise<{ riggId: string; version: number }> {
  const { dealerId, kalla, dator, telefon, kallhojdMm, rad } = docka;
  krav([dealerId, kalla, dator, telefon].every(arId) && heltal(kallhojdMm, 1) && radenDuger(rad));
  const [rigg] = await fraga<{ id: string }>(db, 'SELECT id FROM studio.rigs WHERE name = $1', [RIGGNAMN]);
  if (!rigg) throw new SakertFel('saknas', 404);
  const lika = ['rig_id', 'source_asset_id', 'play_desktop_asset_id', 'play_mobile_asset_id', 'source_height_mm', ...FALTEN];
  const [nummer] = await fraga<{ hogst: number | null; samma: number | null }>(
    db,
    `SELECT max(version) AS hogst, max(version) FILTER (WHERE ${lika.map((falt, nr) => `${falt} = $${nr + 2}`).join(' AND ')}) AS samma
    FROM studio.dealer_versions WHERE dealer_id = $1`,
    [dealerId, rigg.id, kalla, dator, telefon, kallhojdMm, ...FALTEN.map((falt) => rad[falt])],
  );
  return { riggId: rigg.id, version: nummer!.samma ?? (nummer!.hogst ?? 0) + 1 };
}

/** Numret som `taEmotDockversion` ger just nu. Utan lås, så någon annan kan ta det före. */
export const lasDocknummer = async (db: Las, docka: Mottagning): Promise<number> => (await valjDocknummer(db, docka)).version;

/**
 * Sparar en mottagen docka som en ny version, under dealerns lås. Samma källa, filer och mått en gång till ger samma nummer och
 * `fanns`. Felen är som i `sparaDockversion`, och saknas också när riggen inte är inlagd.
 */
export async function taEmotDockversion(tx: Tx, docka: Mottagning): Promise<{ version: number; utfall: 'ny' | 'fanns' }> {
  krav(arId(docka.dealerId));
  await taDockansLas(tx, docka.dealerId);
  const { riggId, version } = await valjDocknummer(tx, docka);
  return { version, utfall: await sparaDockversion(tx, { ...docka, riggId, version }) };
}

/** Den tunga filen och måtten som en version har. null när versionen inte finns, eller inte har någon tung fil. */
export async function lasDockkalla(
  db: Las, val: { dealerId: string; version: number },
): Promise<{ kalla: string; kallhojdMm: number; rad: Bakrad } | null> {
  const { dealerId, version } = val;
  krav(arId(dealerId) && heltal(version, 1));
  const [rad] = await fraga<Bakrad & { kalla: string | null; hojd: number }>(
    db,
    `SELECT source_asset_id AS kalla, source_height_mm AS hojd, ${FALTEN.join(', ')} FROM studio.dealer_versions WHERE dealer_id = $1 AND version = $2`,
    [dealerId, version],
  );
  if (!rad?.kalla) return null;
  const { kalla, hojd, ...matten } = rad;
  return { kalla, kallhojdMm: hojd, rad: matten };
}

/**
 * Sparar en hel bakning: alla rörelser som är gjorda för dockans version, i ett steg. Samma innehåll en gång till ger `fanns`,
 * i vilken ordning det än kommer. Annat innehåll på samma nummer ger inaktuell, också en rörelse till: den får ett nytt nummer.
 * Fel form, ingen rörelse och samma rörelse två gånger ger ogiltigt. Det som inte finns ger saknas.
 */
export async function sparaBakning(tx: Tx, bakning: {
  dealerId: string; version: number; bakning: number;
  rorelser: readonly { readonly id: string; readonly version: number; readonly filId: string; readonly rad: Bakrad }[];
}): Promise<'ny' | 'fanns'> {
  const { dealerId, version, bakning: nummer, rorelser } = bakning;
  const nyckel = (rad: { id: string; version: number }): string => `${rad.id} ${rad.version}`;
  const duger = UUID.test(dealerId) && heltal(version, 1) && heltal(nummer, 1) && rorelser.length > 0
    && rorelser.every((r) => UUID.test(r.id) && heltal(r.version, 1) && UUID.test(r.filId) && radenDuger(r.rad))
    && new Set(rorelser.map(nyckel)).size === rorelser.length;
  if (!duger) throw new SakertFel('ogiltigt', 422);
  await taDockansLas(tx, dealerId);
  type Rad = Bakrad & { id: string; version: number; fil: string };
  const nya = rorelser.map(({ id, version: rorelsens, filId, rad }): Rad => ({ ...rad, id, version: rorelsens, fil: filId }));
  // Läses före skrivningen. En låst scens bakning nekar varje ny rad, också en som redan finns.
  const { rows: finns } = await tx.query<Rad>(
    `SELECT motion_id AS id, motion_version AS version, asset_id AS fil, ${FALTEN.join(', ')}
    FROM studio.motion_bakes WHERE dealer_id = $1 AND dealer_version = $2 AND bake_version = $3`,
    [dealerId, version, nummer],
  );
  if (finns.length > 0) {
    const sparade = new Map(finns.map((rad) => [nyckel(rad), rad]));
    const lika = finns.length === nya.length && nya.every((rad) => {
      const sparad = sparade.get(nyckel(rad));
      return sparad?.fil === rad.fil && FALTEN.every((falt) => sparad[falt] === rad[falt]);
    });
    if (!lika) throw new SakertFel('inaktuell', 409);
    return 'fanns';
  }
  await lasFilerForPekare(tx, nya.map(({ fil }) => ({ id: fil, slag: 'rorelser' as const })));
  // Databasen låser varje rads fil. Alla tar dem i samma ordning, så att två som sparar samma filer inte väntar på varandra.
  const { rows: skrivna } = await tx.query(
    `INSERT INTO studio.motion_bakes (dealer_id, dealer_version, bake_version, motion_id, motion_version, asset_id, ${FALTEN.join(', ')})
    SELECT d.dealer_id, d.version, $3, m.motion_id, m.version, r.fil, ${FALTEN.map((falt) => `r.${falt}`).join(', ')}
    FROM jsonb_to_recordset($4::jsonb) AS r (id uuid, version integer, fil uuid, hand_profile text, hand_profile_version integer,
      scene_height_mm integer, footrest_mm integer, profile_revision integer, code_version text)
    JOIN studio.dealer_versions d ON d.dealer_id = $1 AND d.version = $2
    JOIN studio.motion_versions m ON m.motion_id = r.id AND m.version = r.version
    ORDER BY hashtext(r.fil::text)
    RETURNING motion_id`,
    [dealerId, version, nummer, JSON.stringify(nya)],
  );
  if (skrivna.length !== nya.length) throw new SakertFel('saknas', 404);
  return 'ny';
}

/**
 * Godkänner en version som väntar, och gör dealern klar. Den som lägger ut en scen har dealerns lås delat, så de två väntar på
 * varandra. En gång till ändrar varken vem eller när. En underkänd version och en dealer som har tagits ur bruk ger inaktuell,
 * och en okänd version saknas. `av` är kontot som godkände, ur sessionen.
 *
 * Kräver varken bockar, grinden eller personens ja. Bara startinnehållet får anropa den direkt: en rutt använder `godkannGranskad`.
 */
export async function godkannDockversion(tx: Tx, val: { dealerId: string; version: number; av: string }): Promise<void> {
  const { dealerId, version, av } = val;
  if (![dealerId, av].every((id) => UUID.test(id)) || !heltal(version, 1)) throw new SakertFel('ogiltigt', 422);
  const { status } = await taDockansLas(tx, dealerId);
  const { rows: [rad] } = await tx.query<{ review: 'pending' | 'approved' | 'rejected' }>(
    'SELECT review FROM studio.dealer_versions WHERE dealer_id = $1 AND version = $2',
    [dealerId, version],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.review === 'rejected' || status === 'retired') throw new SakertFel('inaktuell', 409);
  if (rad.review === 'pending') {
    await tx.query(
      `UPDATE studio.dealer_versions SET review = 'approved', reviewed_by = $3, reviewed_at = now() WHERE dealer_id = $1 AND version = $2`,
      [dealerId, version, av],
    );
  }
  if (status === 'draft') await tx.query(`UPDATE studio.dealers SET status = 'ready' WHERE id = $1`, [dealerId]);
}

/** Är versionen godkänd, och finns bakningen? Något okänt, eller med fel form, ger falskt. Säger inget om filerna eller täckningen. */
export async function dockanKlar(db: Las, val: { dealerId: string; version: number; bakning: number }): Promise<boolean> {
  const { dealerId, version, bakning } = val;
  if (!UUID.test(dealerId) || !heltal(version, 1) || !heltal(bakning, 1)) return false;
  const { rows } = await db.query(
    `SELECT FROM studio.dealer_versions v WHERE v.dealer_id = $1 AND v.version = $2 AND v.review = 'approved' AND EXISTS (
      SELECT FROM studio.motion_bakes k WHERE k.dealer_id = v.dealer_id AND k.dealer_version = v.version AND k.bake_version = $3
    )`,
    [dealerId, version, bakning],
  );
  return rows.length > 0;
}

// Dockbygget -----------------------------------------------------------------------------------------------------------
//
// Låsen tas i ordningen person, dealer, bygge, de två första delat. Den som raderar personen eller byter något hos dealern tar dem
// ensamt och väntar. Felen är ogiltigt, saknas och inaktuell, och inget av dem bär ett värde.

const KALLAN: Readonly<Record<Byggkalla, 'surface' | 'inputs'>> = { yta: 'surface', underlag: 'inputs' };
/** Samma form som i databasen. */
const HANDPROFIL = /^[a-z][a-z0-9-]{0,39}$/;
const arId = (v: unknown): boolean => typeof v === 'string' && UUID.test(v);

/** Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. */
function krav(duger: boolean): void {
  if (!duger) throw new SakertFel('ogiltigt', 422);
}

/** Databasens eget fel kan bära hela raden. Det byts mot ett utan värden. */
async function fraga<R extends Rad>(db: Las, sql: string, varden: readonly unknown[]): Promise<R[]> {
  try {
    return (await db.query<R>(sql, varden)).rows;
  } catch (fel) {
    throw saktDatabasfel(fel);
  }
}

/**
 * Startar ett bygge, som rollen studio. Dealerns person måste ha sagt ja, annars kommer personens egna fel ur `dealerbevis`. Samma
 * källa, rigg och handprofil som det öppna bygget ger `fanns` och dess id, och ett annat öppet bygge inaktuell: stäng det först. En
 * filmdealer, och underlag hos en dealer utan person, ger ogiltigt. En dealer som är tagen ur bruk ger inaktuell, och en okänd
 * dealer eller rigg saknas. `av` är kontot ur sessionen.
 */
export async function startaBygge(tx: Tx, ny: {
  dealerId: string; kalla: Byggkalla; riggId: string; handprofil: string; av: string; nu: Date;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }> {
  const { dealerId, kalla, riggId, handprofil, av, nu } = ny;
  krav([dealerId, riggId, av].every(arId) && Object.hasOwn(KALLAN, kalla) && typeof handprofil === 'string' && HANDPROFIL.test(handprofil));
  await dealerbevis(tx, { dealerId, andamal: 'bygga', nu });
  const [dealer] = await fraga<{ slag: Dealerslag; status: Dealerrad['status']; person: string | null }>(
    tx, 'SELECT kind AS slag, status, person_id AS person FROM studio.dealers WHERE id = $1', [dealerId],
  );
  krav(dealer!.slag === 'docka' && (kalla === 'yta' || dealer!.person !== null));
  if (dealer!.status === 'retired') throw new SakertFel('inaktuell', 409);
  if ((await fraga(tx, 'SELECT FROM studio.rigs WHERE id = $1', [riggId])).length === 0) throw new SakertFel('saknas', 404);
  // Två som startar samtidigt har ingen rad att låsa. Den andra väntar i indexet doll_builds_one_open och får sedan ingen rad.
  const [nytt] = await fraga<{ id: string }>(
    tx,
    `INSERT INTO studio.doll_builds (dealer_id, person_id, source, rig_id, hand_profile, created_by) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (dealer_id) WHERE closed_at IS NULL DO NOTHING RETURNING id`,
    [dealerId, dealer!.person, KALLAN[kalla], riggId, handprofil, av],
  );
  if (nytt) return { id: nytt.id, utfall: 'ny' };
  // Låst, så att svaret aldrig är ett bygge som någon just stänger.
  const [oppet] = await fraga<{ id: string; samma: boolean }>(
    tx,
    `SELECT id, source = $2 AND rig_id = $3 AND hand_profile = $4 AS samma FROM studio.doll_builds
    WHERE dealer_id = $1 AND closed_at IS NULL FOR UPDATE`,
    [dealerId, KALLAN[kalla], riggId, handprofil],
  );
  if (!oppet?.samma) throw new SakertFel('inaktuell', 409);
  return { id: oppet.id, utfall: 'fanns' };
}

type Byggdealer = { dealer: string; person: string | null; aktiv: boolean };

/** Personens lås, om dealern har en, och sedan dealerns. Ger dealerns person, inte byggets: den kan ha kommit senare. */
async function taByggetsDealer(tx: Tx, byggId: string): Promise<Byggdealer> {
  const las = async (): Promise<Byggdealer> => {
    const [rad] = await fraga<Byggdealer>(
      tx,
      `SELECT b.dealer_id AS dealer, d.person_id AS person, d.person_id IS NULL OR p.status = 'active' AS aktiv
      FROM studio.doll_builds b JOIN studio.dealers d ON d.id = b.dealer_id LEFT JOIN studio.persons p ON p.id = d.person_id
      WHERE b.id = $1`,
      [byggId],
    );
    if (!rad) throw new SakertFel('saknas', 404);
    return rad;
  };
  const { dealer, person } = await las();
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, dealer, 'delat');
  const nu = await las();
  // Dealern fick sin person under väntan, och den är inte låst.
  if (nu.person !== person) throw new SakertFel('inaktuell', 409);
  return nu;
}

/** Låser byggets rad och svarar om det är öppet. Läs filerna efteråt, så syns det som den förra hann välja. */
async function taBygget(tx: Tx, byggId: string): Promise<boolean> {
  const [rad] = await fraga<{ oppet: boolean }>(tx, 'SELECT closed_at IS NULL AS oppet FROM studio.doll_builds WHERE id = $1 FOR UPDATE', [byggId]);
  return rad!.oppet;
}

/**
 * Sparar en fil till bygget, som rollen studio eller dealerworker. Ett stängt bygge tar också emot den: filen kan vara betald, och
 * utan rad hittar raderingen den inte. Samma fil en gång till ger `fanns`, och med ett annat slag, en annan vinkel eller ett annat
 * jobb inaktuell. Filen ska vara privat, ha en filtyp ur `BYGGFILER` och bära dealerns person. En vy och en mätning kräver att det
 * finns en. Allt annat, och en person som raderas, ger ogiltigt. Ett okänt bygge, och en fil som är borta eller av ett annat slag i
 * registret, ger saknas.
 */
export async function sparaByggfil(tx: Tx, ny: {
  byggId: string; slag: Byggfilslag; vy: string | null; filId: string; jobbId: string | null;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }> {
  const { byggId, slag, vy, filId, jobbId } = ny;
  krav([byggId, filId, ...(jobbId === null ? [] : [jobbId])].every(arId) && provaByggfil({ slag, vy }).length === 0);
  const { filslag, filtyper } = BYGGFILER[slag];
  // Byggets rad låses inte här: dealerworkern har inte rätt till det, och stängt eller inte gör ingen skillnad.
  const { dealer, person, aktiv } = await taByggetsDealer(tx, byggId);
  krav(aktiv && (filslag !== 'personer' || person !== null));
  const sparad = async (): Promise<{ id: string; utfall: 'fanns' } | null> => {
    const [rad] = await fraga<{ id: string; samma: boolean }>(
      tx,
      `SELECT id, kind = $3 AND view IS NOT DISTINCT FROM $4::text AND job_id IS NOT DISTINCT FROM $5::uuid AS samma
      FROM studio.doll_build_files WHERE build_id = $1 AND asset_id = $2`,
      [byggId, filId, slag, vy, jobbId],
    );
    if (!rad) return null;
    if (!rad.samma) throw new SakertFel('inaktuell', 409);
    return { id: rad.id, utfall: 'fanns' };
  };
  const fanns = await sparad();
  const [fil] = await lasFilerForPekare(tx, [{ id: filId, slag: filslag }]);
  krav(fil!.store === 'blob' && fil!.personId === person && filtyper.includes(fil!.contentType));
  if (fanns) return fanns;
  const [nytt] = await fraga<{ id: string }>(
    tx,
    `INSERT INTO studio.doll_build_files (build_id, dealer_id, kind, view, asset_id, job_id) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (build_id, asset_id) DO NOTHING RETURNING id`,
    [byggId, dealer, slag, vy, filId, jobbId],
  );
  if (nytt) return { id: nytt.id, utfall: 'ny' };
  // Någon sparade samma fil under väntan.
  const nu = await sparad();
  if (!nu) throw new SakertFel('inaktuell', 409);
  return nu;
}

/**
 * Väljer filen för sitt slag och sin vinkel, som rollen studio. Det senaste av två val gäller, och samma val en gång till ändrar
 * varken vem eller när. Ett slag som inte är valbart, och en person som raderas, ger ogiltigt. Ett stängt bygge ger inaktuell. En
 * fil som hör till ett annat bygge eller är begärd bort ger saknas.
 */
export async function valjByggfil(tx: Tx, val: { byggId: string; byggfilId: string; av: string }): Promise<void> {
  const { byggId, byggfilId, av } = val;
  krav([byggId, byggfilId, av].every(arId));
  krav((await taByggetsDealer(tx, byggId)).aktiv);
  const oppet = await taBygget(tx, byggId);
  const [fil] = await fraga<{ slag: Byggfilslag; vy: string | null; filId: string; vald: boolean }>(
    tx,
    `SELECT kind AS slag, view AS vy, asset_id AS "filId", chosen_at IS NOT NULL AS vald
    FROM studio.doll_build_files WHERE id = $1 AND build_id = $2`,
    [byggfilId, byggId],
  );
  if (!fil) throw new SakertFel('saknas', 404);
  const { slag, vy, filId, vald } = fil;
  krav(BYGGFILER[slag].valbar);
  if (!oppet) throw new SakertFel('inaktuell', 409);
  await lasFilerForPekare(tx, [{ id: filId, slag: BYGGFILER[slag].filslag }]);
  if (vald) return;
  // Det gamla valet först: indexet doll_build_files_one_chosen tillåter aldrig två, inte ens för ett ögonblick.
  await fraga(
    tx,
    `UPDATE studio.doll_build_files SET chosen_at = NULL, chosen_by = NULL
    WHERE build_id = $1 AND kind = $2 AND view IS NOT DISTINCT FROM $3::text AND chosen_at IS NOT NULL`,
    [byggId, slag, vy],
  );
  await fraga(tx, 'UPDATE studio.doll_build_files SET chosen_at = now(), chosen_by = $2 WHERE id = $1', [byggfilId, av]);
}

/** Stänger bygget, som rollen studio. En gång till ändrar inget. Ett okänt bygge ger saknas. */
export async function stangBygge(tx: Tx, byggId: string): Promise<void> {
  krav(arId(byggId));
  await taByggetsDealer(tx, byggId);
  if (await taBygget(tx, byggId)) await fraga(tx, 'UPDATE studio.doll_builds SET closed_at = now() WHERE id = $1', [byggId]);
}

/** Det nyaste bygget först, och i det den nyaste filen. En fil som är begärd bort är inte med. */
async function hamtaByggen(db: Las, kolumn: 'id' | 'dealer_id', id: string): Promise<readonly Bygge[]> {
  if (!UUID.test(id)) return [];
  const byggen = await fraga<Omit<Bygge, 'filer'>>(
    db,
    `SELECT id, dealer_id AS "dealerId", person_id AS "personId", CASE source WHEN 'surface' THEN 'yta' ELSE 'underlag' END AS kalla,
      rig_id AS "riggId", hand_profile AS handprofil, created_at AS skapad, closed_at AS stangt
    FROM studio.doll_builds WHERE ${kolumn} = $1 ORDER BY created_at DESC, id`,
    [id],
  );
  const filer = await fraga<Byggfil & { bygge: string }>(
    db,
    `SELECT f.build_id AS bygge, f.id, f.kind AS slag, f.view AS vy, f.asset_id AS "filId", f.job_id AS "jobbId", f.created_at AS skapad,
      f.chosen_at IS NOT NULL AS vald
    FROM studio.doll_build_files f JOIN studio.assets a ON a.id = f.asset_id
    WHERE f.build_id = ANY ($1::uuid[]) AND a.delete_requested_at IS NULL ORDER BY f.created_at DESC, f.id`,
    [byggen.map((ett) => ett.id)],
  );
  const hos = Map.groupBy(filer, ({ bygge }) => bygge);
  return byggen.map((ett) => ({ ...ett, filer: (hos.get(ett.id) ?? []).map(({ bygge: _bygge, ...fil }) => fil) }));
}

/** Null när bygget inte finns. Läses som rollen studio eller dealerworker. */
export async function lasBygge(db: Las, id: string): Promise<Bygge | null> {
  return (await hamtaByggen(db, 'id', id))[0] ?? null;
}

/** Det nyaste först, också de stängda. Filer som är begärda bort är inte med, varken här eller i lasBygge. */
export async function lasByggen(db: Las, dealerId: string): Promise<readonly Bygge[]> {
  return hamtaByggen(db, 'dealer_id', dealerId);
}

// En rörelse i taget -----------------------------------------------------------------------------------------------------
//
// Jobbet baka-rorelser sparar en ny rörelse när den är klar, och alla som görs om i ett steg, som rollen dealerworker. Den högsta
// bakningen är den som gäller. Pekar en scen på den skrivs inget mer i den: då öppnas nästa nummer med kopior av raderna, så att
// inget som var klart blir saknat.

/** En rörelse i den lista som dealern ska ha. */
export type Listrorelse = { readonly id: string; readonly version: number };
/** En rörelse som är gjord för dockans version, med sin fil och måtten ur bakningen. */
export type Bakad = Listrorelse & { readonly filId: string; readonly rad: Bakrad };
type Dockversion = { readonly dealerId: string; readonly version: number };

const sammaRorelse = (a: Listrorelse) => (b: Listrorelse): boolean => a.id === b.id && a.version === b.version;

/** Den högsta bakningen med alla sina rader, i id-ordning. `borta` är sant när filen är begärd bort. */
async function lasHogsta(db: Las, { dealerId, version }: Dockversion): Promise<{ bakning: number | null; rader: readonly (Bakad & { borta: boolean })[] }> {
  krav(arId(dealerId) && heltal(version, 1));
  const rader = await fraga<Bakrad & { bakning: number; id: string; version: number; filId: string; borta: boolean }>(
    db,
    `SELECT k.bake_version AS bakning, k.motion_id AS id, k.motion_version AS version, k.asset_id AS "filId", a.delete_requested_at IS NOT NULL AS borta,
      ${FALTEN.map((falt) => `k.${falt}`).join(', ')}
    FROM studio.motion_bakes k JOIN studio.assets a ON a.id = k.asset_id
    WHERE k.dealer_id = $1 AND k.dealer_version = $2
      AND k.bake_version = (SELECT max(h.bake_version) FROM studio.motion_bakes h WHERE h.dealer_id = $1 AND h.dealer_version = $2)
    ORDER BY k.motion_id, k.motion_version`,
    [dealerId, version],
  );
  return { bakning: rader[0]?.bakning ?? null, rader: rader.map(({ bakning: _bakning, borta, id, version: rorelsens, filId, ...rad }) => ({ id, version: rorelsens, filId, rad, borta })) };
}

/**
 * Den högsta bakningen och dess rader. En rad vars fil är begärd bort är inte med, men numret är det också när ingen rad är kvar.
 * Null när versionen inte har någon bakning.
 */
export async function lasBakade(db: Las, val: Dockversion): Promise<{ bakning: number | null; rader: readonly Bakad[] }> {
  const { bakning, rader } = await lasHogsta(db, val);
  return { bakning, rader: rader.filter(({ borta }) => !borta).map(({ borta: _borta, ...bakad }) => bakad) };
}

/**
 * Dealerns lås ensamt, och numret att skriva i: den högsta bakningen, eller nästa när en scen pekar på den. Den som låser en scen
 * har samma lås, så svaret gäller till transaktionens slut.
 */
async function taBakningen(tx: Tx, { dealerId, version }: Dockversion): Promise<{ hogst: number | null; oppen: number }> {
  krav(arId(dealerId) && heltal(version, 1));
  const { status } = await taDockansLas(tx, dealerId);
  const [rad] = await fraga<{ underkand: boolean; hogst: number | null; last: boolean }>(
    tx,
    `SELECT v.review = 'rejected' AS underkand, h.hogst, EXISTS (
      SELECT FROM studio.scene_versions s WHERE s.dealer_id = v.dealer_id AND s.dealer_version = v.version AND s.bake_version = h.hogst
    ) AS last
    FROM studio.dealer_versions v CROSS JOIN LATERAL (
      SELECT max(k.bake_version) AS hogst FROM studio.motion_bakes k WHERE k.dealer_id = v.dealer_id AND k.dealer_version = v.version
    ) h WHERE v.dealer_id = $1 AND v.version = $2`,
    [dealerId, version],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.underkand || status === 'retired') throw new SakertFel('inaktuell', 409);
  return { hogst: rad.hogst, oppen: rad.hogst === null ? 1 : rad.hogst + Number(rad.last) };
}

/**
 * Numret som en ny rad hamnar i: den högsta bakningen som ingen scen pekar på, annars nästa, och 1 när det inte finns någon.
 * Felen är som i `laggTillBakad`.
 */
export const oppenBakning = async (tx: Tx, val: Dockversion): Promise<number> => (await taBakningen(tx, val)).oppen;

/**
 * Lägger till rörelser i den högsta bakningen, alla eller ingen. Det som redan finns med samma fil och mått skrivs inte, och är det
 * så för alla blir svaret `fanns`, också i en bakning som en scen pekar på. Pekar en scen på den, eller har den en annan rad för en
 * av rörelserna, blir det ett enda nytt nummer: de nya och kopior av alla andra rader. Så försvinner aldrig en rörelse som inte har
 * fått en ersättare. Bara en rad vars fil är begärd bort följer inte med.
 *
 * Fel form, samma rörelse två gånger, en person som raderas och en filmdealer ger ogiltigt. En okänd version eller rörelse, och en
 * fil som är borta, ger saknas. En underkänd version och en dealer som är tagen ur bruk ger inaktuell.
 */
export async function laggTillBakad(tx: Tx, val: Dockversion & { rorelser: readonly Bakad[] }): Promise<{ bakning: number; utfall: 'ny' | 'fanns' }> {
  const { dealerId, version, rorelser } = val;
  krav(rorelser.length > 0 && rorelser.every((ny, nr) => arId(ny.id) && arId(ny.filId) && heltal(ny.version, 1) && radenDuger(ny.rad)
    && rorelser.findIndex(sammaRorelse(ny)) === nr));
  const { hogst, oppen } = await taBakningen(tx, { dealerId, version });
  const { rader } = await lasHogsta(tx, { dealerId, version });
  const arLika = (ny: Bakad): boolean =>
    rader.some((rad) => sammaRorelse(ny)(rad) && !rad.borta && rad.filId === ny.filId && FALTEN.every((falt) => rad.rad[falt] === ny.rad[falt]));
  const nya = rorelser.filter((ny) => !arLika(ny));
  if (nya.length === 0) return { bakning: hogst!, utfall: 'fanns' };
  // En sparad rad ändras aldrig, så en rad som finns upptar sin plats också när filen är begärd bort.
  if (oppen !== hogst || nya.some((ny) => rader.some(sammaRorelse(ny)))) {
    const bakning = (hogst ?? 0) + 1;
    // I ett steg med de nya raderna, så att filernas lås tas i samma ordning som för en hel bakning.
    await sparaBakning(tx, { dealerId, version, bakning, rorelser: [...rader.filter((rad) => !rad.borta && !nya.some(sammaRorelse(rad))), ...nya] });
    return { bakning, utfall: 'ny' };
  }
  await lasFilerForPekare(tx, nya.map(({ filId }) => ({ id: filId, slag: 'rorelser' as const })));
  for (const { id, version: rorelsens, filId, rad } of nya) {
    const skrivna = await fraga(
      tx,
      `INSERT INTO studio.motion_bakes (dealer_id, dealer_version, bake_version, motion_id, motion_version, asset_id, ${FALTEN.join(', ')})
      SELECT $1, $2, $3, m.motion_id, m.version, $6, ${FALTEN.map((_, nr) => `$${nr + 7}`).join(', ')}
      FROM studio.motion_versions m WHERE m.motion_id = $4 AND m.version = $5 RETURNING motion_id`,
      [dealerId, version, oppen, id, rorelsens, filId, ...FALTEN.map((falt) => rad[falt])],
    );
    if (skrivna.length === 0) throw new SakertFel('saknas', 404);
  }
  return { bakning: oppen, utfall: 'ny' };
}

/**
 * Läget för listans rörelser hos en version av dockan, i listans ordning. Null när versionen inte finns. `kanGoras` är falskt utan
 * den tunga filen, för en docka vars ögon eller mun inte rör sig, en underkänd version, en dealer ur bruk och en person som raderas.
 * `jobb` är det senaste för versionen. En rörelse som dealern har raderat står i `klara`, också utan fil: den ska inte göras.
 */
export async function lasRorelselage(db: Las, val: Dockversion & { lista: readonly Listrorelse[] }): Promise<{
  bakning: number | null; klara: readonly string[]; saknas: readonly string[]; kanGoras: boolean; jobb: { id: string; gar: boolean } | null;
} | null> {
  const { dealerId, version, lista } = val;
  krav(arId(dealerId) && heltal(version, 1));
  const [rad] = await fraga<{ kanGoras: boolean; jobb: string | null; gar: boolean | null; raderade: readonly string[] }>(
    db,
    `SELECT v.source_asset_id IS NOT NULL AND a.delete_requested_at IS NULL AND v.review <> 'rejected' AND d.status <> 'retired'
      AND (d.person_id IS NULL OR p.status = 'active') AND NOT ${STEL} AS "kanGoras", j.id AS jobb, j.status IN ('queued', 'running') AS gar,
      ARRAY(SELECT c.motion_id || ' ' || c.motion_version FROM studio.clip_choices c WHERE c.dealer_id = d.id AND c.motion_id IS NOT NULL AND c.removed_at IS NOT NULL) AS raderade
    FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id
    LEFT JOIN studio.persons p ON p.id = d.person_id LEFT JOIN studio.assets a ON a.id = v.source_asset_id
    LEFT JOIN LATERAL (
      SELECT id, status FROM studio.jobs WHERE kind = 'baka-rorelser' AND target_key = $3 ORDER BY created_at DESC, id DESC LIMIT 1
    ) j ON true
    WHERE v.dealer_id = $1 AND v.version = $2`,
    [dealerId, version, bakmal({ dealer: dealerId, version })],
  );
  if (!rad) return null;
  // Efter jobbet: är det klart är allt det sparade också med.
  const { bakning, rader } = await lasBakade(db, { dealerId, version });
  const arKlar = (rorelse: Listrorelse): boolean => rad.raderade.includes(`${rorelse.id} ${rorelse.version}`) || rader.some(sammaRorelse(rorelse));
  const { true: klara = [], false: saknas = [] } = Object.groupBy(lista, (rorelse) => `${arKlar(rorelse)}` as const);
  return {
    bakning, klara: klara.map(({ id }) => id), saknas: saknas.map(({ id }) => id), kanGoras: rad.kanGoras,
    jobb: rad.jobb === null ? null : { id: rad.jobb, gar: rad.gar! },
  };
}

// Dealrarna i biblioteket ----------------------------------------------------------------------------------------------
//
// Ta ur listan, ta tillbaka och radera, som rollen studio. Inget av dem prövar kontot: det gör rutten. En raderad dealer är den som är
// `retired` och heter RADERAD_DEALER, samma märke som studio.erase_person sätter. Raden ligger kvar, för de fasta raderna pekar på den.

/** Är dealern d raderad? `namnet` är platsen för RADERAD_DEALER i frågan. */
const raderad = (namnet: string): string => `(d.status = 'retired' AND d.label = ${namnet})`;

/**
 * Scenerna per dealer, den senast sparade först. Namnet är det som studion visar, också när det väntar i utkastet. Utkastet har dealerns
 * id i fältet `dealer`, eller orden docka och film, som inte är någon dealer.
 */
const DEALERNS_SCENER = `
  SELECT h.dealer_id, jsonb_agg(jsonb_build_object(
      'id', n.id, 'namn', coalesce(n.draft ->> 'namn', n.label), 'undanlagd', n.status = 'retired', 'versioner', h.versioner
    ) ORDER BY n.saved_at DESC, n.id) AS scener
  FROM (
    SELECT u.dealer_id, u.scene_id, coalesce(jsonb_agg(u.version ORDER BY u.version) FILTER (WHERE u.version IS NOT NULL), '[]') AS versioner
    FROM (
      SELECT coalesce(v.dealer_id, v.film_dealer_id) AS dealer_id, v.scene_id, v.version FROM studio.scene_versions v
      UNION ALL
      SELECT e.id, c.id, NULL FROM studio.scenes c JOIN studio.dealers e ON e.id::text = lower(c.draft ->> 'dealer')
    ) u GROUP BY u.dealer_id, u.scene_id
  ) h JOIN studio.scenes n ON n.id = h.scene_id GROUP BY h.dealer_id`;

/**
 * Alla dealrar, den nyaste först, också de som är tagna ur listan. En raderad dealer, och en vars person raderas eller är raderad, är
 * aldrig med. Namnen är bara för Scouts egna sidor.
 */
export async function lasDealerposter(db: Las): Promise<readonly Dealerpost[]> {
  return fraga<Dealerpost>(
    db,
    `SELECT d.id, d.label AS namn, d.kind AS slag, CASE d.status WHEN 'draft' THEN 'utkast' WHEN 'ready' THEN 'klar' ELSE 'ur-listan' END AS lage,
      d.person_id IS NOT NULL AS "medPerson", d.created_at AS skapad, b.bild, coalesce(s.scener, '[]') AS scener
    FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id
    LEFT JOIN (
      SELECT DISTINCT ON (f.dealer_id) f.dealer_id, jsonb_build_object('id', a.id, 'store', a.store, 'path', a.path) AS bild
      FROM studio.dealer_files f JOIN studio.assets a ON a.id = f.asset_id
      WHERE f.part IN ('still', 'take_still') AND a.delete_requested_at IS NULL
      ORDER BY f.dealer_id, f.part = 'take_still', a.created_at DESC, a.id
    ) b ON b.dealer_id = d.id
    LEFT JOIN (${DEALERNS_SCENER}) s ON s.dealer_id = d.id
    WHERE NOT ${raderad('$1')} AND (d.person_id IS NULL OR p.status = 'active')
    ORDER BY d.created_at DESC, d.id`,
    [RADERAD_DEALER],
  );
}

type Biblioteksrad = { person: string | null; aktiv: boolean; raderad: boolean; status: Dealerrad['status']; godkand: boolean };

/** `godkand`: dockan har en godkänd version, eller filmdealern står i en låst scen. En okänd dealer ger saknas. */
async function lasBiblioteksraden(db: Las, dealerId: string): Promise<Biblioteksrad> {
  const [rad] = await fraga<Biblioteksrad>(
    db,
    `SELECT d.person_id AS person, d.person_id IS NULL OR p.status = 'active' AS aktiv, ${raderad('$2')} AS raderad, d.status,
      CASE d.kind WHEN 'film' THEN EXISTS (SELECT FROM studio.scene_versions s WHERE s.film_dealer_id = d.id)
        ELSE EXISTS (SELECT FROM studio.dealer_versions v WHERE v.dealer_id = d.id AND v.review = 'approved') END AS godkand
    FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id WHERE d.id = $1`,
    [dealerId, RADERAD_DEALER],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  return rad;
}

/**
 * Tar dealern ur listan eller tar tillbaka den. Bara läget ändras: scener och spel som har dealern fortsätter. Den som väljer dealern i
 * ett utkast eller låser en scen med den har dealerns lås, så de två väntar på varandra. Det läge som redan gäller ger `oforandrat`.
 *
 * Tillbaka blir dealern klar när den har något godkänt, annars ett utkast. En okänd och en raderad dealer ger saknas, och en vars person
 * raderas ogiltigt. Fick dealern sin person under väntan blir det inaktuell: gör om hela transaktionen.
 */
export async function sattDealerlage(tx: Tx, val: { dealerId: string; urListan: boolean }): Promise<'sparat' | 'oforandrat'> {
  const { dealerId, urListan } = val;
  krav(arId(dealerId) && typeof urListan === 'boolean');
  const { person } = await lasBiblioteksraden(tx, dealerId);
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, dealerId, 'ensamt');
  const dealer = await lasBiblioteksraden(tx, dealerId);
  if (dealer.raderad) throw new SakertFel('saknas', 404);
  if (dealer.person !== person) throw new SakertFel('inaktuell', 409);
  krav(dealer.aktiv);
  if (urListan === (dealer.status === 'retired')) return 'oforandrat';
  await fraga(tx, 'UPDATE studio.dealers SET status = $2 WHERE id = $1', [dealerId, urListan ? 'retired' : dealer.godkand ? 'ready' : 'draft']);
  return 'sparat';
}

/** Väntar eller går ett jobb för dealern? Det hittas på målet eller beställningen, som i `lasJobb` i grund/jobb för en person. */
async function harJobb(db: Las, dealerId: string): Promise<boolean> {
  const jobb = await fraga(
    db,
    `SELECT FROM studio.jobs j LEFT JOIN studio.orders o ON o.id = j.order_id
    WHERE j.status IN ('queued', 'running')
      AND (o.dealer_id = $1::uuid OR $1::uuid::text = ANY (regexp_split_to_array(lower(j.target_key), '[/:]'))) LIMIT 1`,
    [dealerId],
  );
  return jobb.length > 0;
}

/**
 * Dealerns filer som inte är begärda bort, låsta till transaktionens slut: allt i vyn dealer_files och det som lämnades in men aldrig
 * blev en version. En fil som en annan dealer också har, eller som är inlämnad till den, är inte med så länge den dealern inte är raderad.
 */
async function taDealernsFiler(tx: Tx, dealerId: string): Promise<readonly string[]> {
  const egna = (await fraga<{ id: string }>(tx, 'SELECT DISTINCT asset_id AS id FROM studio.dealer_files WHERE dealer_id = $1', [dealerId])).map(({ id }) => id);
  const inlamnade = (await lasInlamnade(tx, dealerId)).map(({ fil }) => fil);
  // Dealerns lås stoppar inte en annan dealer som har samma fil. Filernas rader gör det, i samma ordning som i begarRadering.
  const lasta = (await fraga<{ id: string }>(
    tx, 'SELECT id FROM studio.assets WHERE id = ANY ($1::uuid[]) AND delete_requested_at IS NULL ORDER BY id FOR UPDATE', [[...egna, ...inlamnade]],
  )).map(({ id }) => id);
  // I en egen fråga efter låset, så att det som sparades under väntan syns.
  const delade = new Set((await fraga<{ id: string }>(
    tx,
    `SELECT f.asset_id AS id FROM studio.dealer_files f JOIN studio.dealers d ON d.id = f.dealer_id
    WHERE f.asset_id = ANY ($3::uuid[]) AND d.id <> $1 AND NOT ${raderad('$2')}
    UNION
    SELECT a.id FROM studio.assets a
    JOIN studio.jobs j ON j.kind IN ('ta-emot-docka', 'las-tagning') AND split_part(j.target_key, '/', 4) = a.id::text
    JOIN studio.dealers d ON starts_with(j.target_key, 'dealer/' || d.id || '/fil/')
    WHERE a.id = ANY ($3::uuid[]) AND d.id <> $1 AND NOT ${raderad('$2')}`,
    [dealerId, RADERAD_DEALER, lasta],
  )).map(({ id }) => id));
  return lasta.filter((id) => !delade.has(id));
}

/**
 * Raderar en dealer som ingen person är knuten till: filerna begärs bort, och städningen i dealerworkern tar dem. Går inte att ångra.
 * Raderna ligger kvar utan dealerns namn. En gång till ger `redan` och ändrar inget.
 *
 * Har en låst scenversion dealern blir svaret `anvands` med scenerna, också när scenen är gammal eller undanlagd: en låst version är
 * fast, och utan dealern går den inte att visa. Ett utkast nekar inte. Den som låser en scen har dealerns lås, så den som kommer sist
 * väntar. `sparaScenversion`, `frysDocka` och `frysFilm` nekar sedan en raderad dealer.
 *
 * Felen: `har_person` (raderas bara med allt annat om personen, av `borjaRadera`), `jobb_pagar` när ett jobb väntar eller går, för det
 * kan spara en ny fil, och saknas för en okänd dealer. Ger `begarRadering` anvands pekar en låst scen på en av filerna på ett annat sätt.
 * Den som anropar rullar tillbaka allt vid ett fel.
 */
export async function raderaDealer(tx: Tx, val: { dealerId: string }): Promise<Dealerradering> {
  const { dealerId } = val;
  krav(arId(dealerId));
  await taDealerlas(tx, dealerId, 'ensamt');
  const dealer = await lasBiblioteksraden(tx, dealerId);
  if (dealer.raderad) return { utfall: 'redan' };
  if (dealer.person !== null) throw new SakertFel('har_person', 409);
  const [hos] = await fraga<{ scener: readonly Dealerscen[] }>(tx, `SELECT s.scener FROM (${DEALERNS_SCENER}) s WHERE s.dealer_id = $1`, [dealerId]);
  const scener = (hos?.scener ?? []).filter(({ versioner }) => versioner.length > 0);
  if (scener.length > 0) return { utfall: 'anvands', scener };
  if (await harJobb(tx, dealerId)) throw new SakertFel('jobb_pagar', 409);
  const filer = await taDealernsFiler(tx, dealerId);
  await begarRadering(tx, { ids: filer });
  await fraga(tx, "UPDATE studio.dealers SET label = $2, status = 'retired' WHERE id = $1", [dealerId, RADERAD_DEALER]);
  return { utfall: 'raderad', filer: filer.length };
}

/**
 * De raderade dealrarna vars filer inte är borta än, den senast begärda först, som rollen studio. En som raderades med sin person är aldrig
 * med: den följs på personens kort. Filerna är de som `raderaDealer` letar bland, men bara de som är begärda bort, så en fil som en annan
 * dealer har kvar räknas inte.
 */
export async function lasDealerrester(db: Las): Promise<readonly Dealerrest[]> {
  return fraga<Dealerrest>(
    db,
    `WITH borta AS (SELECT d.id, d.kind FROM studio.dealers d WHERE d.person_id IS NULL AND ${raderad('$1')}), hos AS (
      SELECT f.dealer_id, f.asset_id FROM studio.dealer_files f JOIN borta b ON b.id = f.dealer_id
      UNION
      SELECT b.id, i.id FROM studio.jobs j JOIN borta b ON starts_with(j.target_key, 'dealer/' || b.id || '/fil/')
      JOIN studio.assets i ON i.id::text = split_part(j.target_key, '/', 4) WHERE j.kind IN ('ta-emot-docka', 'las-tagning')
    )
    SELECT b.id, b.kind AS slag, count(*)::int AS totalt, (count(*) FILTER (WHERE a.deleted_at IS NULL))::int AS kvar
    FROM borta b JOIN hos h ON h.dealer_id = b.id JOIN studio.assets a ON a.id = h.asset_id
    WHERE a.delete_requested_at IS NOT NULL
    GROUP BY b.id, b.kind HAVING bool_or(a.deleted_at IS NULL) ORDER BY max(a.delete_requested_at) DESC, b.id`,
    [RADERAD_DEALER],
  );
}

// Granska och godkänn --------------------------------------------------------------------------------------------------
//
// Bockarna, Godkänn dealern och Godkänn inte, som rollen studio. Låsen tas som i mottagningen: personens delat, dealerns ensamt
// och sist raderna. Dealerns tas alltså aldrig delat först, som i `dealerbevis`: två som godkänner samtidigt hade väntat på varandra.

/** Versionen som granskas, och kontot ur sessionen. */
type Granskat = { dealerId: string; version: number; av: string };
/** `personfilerOppna` är grinden PERSONFILER_OPPNA där anroparen kör. Den gäller bara en dealer med en person. */
type Medgrind = Granskat & { personfilerOppna: boolean; nu: Date };

const LAGEN = { pending: 'vantar', approved: 'godkand', rejected: 'underkand' } as const;
type Provet = NonNullable<Granskning['rorelser']>;
/** `stel`: ögonen eller munnen rör sig inte, så dockan går bara att titta på. */
type Versionsrad = { version: number; review: keyof typeof LAGEN; av: string | null; nar: Date | null; stel: boolean };

async function lasSenaste(db: Las, dealerId: string): Promise<Versionsrad | null> {
  const [rad] = await fraga<Versionsrad>(
    db,
    `SELECT v.version, v.review, v.reviewed_by AS av, v.reviewed_at AS nar, ${STEL} AS stel FROM studio.dealer_versions v
    WHERE v.dealer_id = $1 ORDER BY v.version DESC LIMIT 1`,
    [dealerId],
  );
  return rad ?? null;
}

/**
 * Provets rörelser ur versionens högsta bakning, i spelordning. null när någon saknas eller är begärd bort. Har en väg flera
 * rörelser tas paketets före dealerns egna, så att svaret alltid är detsamma.
 */
async function lasProvet(db: Las, dealerId: string, version: number): Promise<Provet | null> {
  const rader = await fraga<{ nr: number; fil: string }>(
    db,
    `SELECT DISTINCT ON (p.nr) p.nr, k.asset_id AS fil
    FROM jsonb_to_recordset($3::jsonb) AS p (nr integer, handling text, plats integer, hand integer, kort integer, fran text, till text)
    JOIN studio.motion_bakes k ON k.dealer_id = $1 AND k.dealer_version = $2 AND k.bake_version = (
      SELECT max(h.bake_version) FROM studio.motion_bakes h WHERE h.dealer_id = $1 AND h.dealer_version = $2
    )
    JOIN studio.motions m ON m.id = k.motion_id AND m.action = p.handling AND m.direction IS NULL
      AND m.seat IS NOT DISTINCT FROM p.plats AND m.hand IS NOT DISTINCT FROM p.hand AND m.card IS NOT DISTINCT FROM p.kort
    JOIN studio.motion_versions v ON v.motion_id = k.motion_id AND v.version = k.motion_version AND v.start_anchor = p.fran AND v.end_anchor = p.till
    JOIN studio.assets a ON a.id = k.asset_id AND a.delete_requested_at IS NULL
    ORDER BY p.nr, m.dealer_id IS NOT NULL, k.motion_version, k.motion_id`,
    [dealerId, version, JSON.stringify(RORELSEPROVET.map((rorelse, nr) => ({ nr, ...rorelse })))],
  );
  return rader.length === RORELSEPROVET.length ? rader.map(({ nr, fil }) => ({ ...RORELSEPROVET[nr]!, fil })) : null;
}

/**
 * Bockens namn i databasen: delen, och ett avtryck av filerna som provet spelar. Görs en av dem om gäller de gamla bockarna inte mer.
 * En bock går aldrig att ta bort, men de nya har andra namn. En ny bakning med samma fem filer rör dem inte.
 */
const bocknamn = (del: Dockdel, provet: Provet): string =>
  `${del}-${createHash('sha256').update(provet.map(({ fil }) => fil).join()).digest('hex').slice(0, 16)}`;

/** Bockarna för just den versionen och de filer som provet spelar nu, i delarnas ordning. Utan ett helt prov gäller ingen. */
async function lasBockar(db: Las, dealerId: string, version: number, provet: Provet | null): Promise<Granskning['bockar']> {
  if (provet === null) return [];
  return fraga<{ del: Dockdel; av: string; nar: Date }>(
    db,
    `SELECT d.del, c.checked_by AS av, c.checked_at AS nar FROM unnest($3::text[], $4::text[]) WITH ORDINALITY AS d (del, part, nr)
    JOIN studio.dealer_version_checks c ON c.dealer_id = $1 AND c.version = $2 AND c.part = d.part ORDER BY d.nr`,
    [dealerId, version, DOCKDELAR, DOCKDELAR.map((del) => bocknamn(del, provet))],
  );
}

/**
 * Den senaste versionen av dockan, med provets rörelser och bockarna för just den. null när det inte finns någon version, och för
 * en dealer som inte är med i `lasDockor`. Rör sig inte ögonen eller munnen är `rorelser` null, också när rörelserna är bakade.
 */
export async function lasGranskning(db: Las, dealerId: string): Promise<Granskning | null> {
  krav(arId(dealerId));
  const docka = await fraga(
    db,
    `SELECT FROM studio.dealers d LEFT JOIN studio.persons p ON p.id = d.person_id
    WHERE d.id = $1 AND d.kind = 'docka' AND d.status <> 'retired' AND (d.person_id IS NULL OR p.status = 'active')`,
    [dealerId],
  );
  const senaste = docka.length > 0 ? await lasSenaste(db, dealerId) : null;
  if (!senaste) return null;
  const { version, review, av, nar, stel } = senaste;
  const rorelser = stel ? null : await lasProvet(db, dealerId, version);
  return {
    version,
    lage: LAGEN[review],
    granskad: av === null || nar === null ? null : { av, nar },
    rorelser,
    bockar: await lasBockar(db, dealerId, version, rorelser),
  };
}

/** Kräver dealerns lås, så att ingen hinner spara en ny version efteråt. En äldre version, och en dealer ur bruk, ger inaktuell. */
async function kravSenaste(tx: Tx, { dealerId, version }: Granskat, status: Dealerrad['status']): Promise<Versionsrad> {
  const senaste = await lasSenaste(tx, dealerId);
  if (!senaste || version > senaste.version) throw new SakertFel('saknas', 404);
  if (version < senaste.version || status === 'retired') throw new SakertFel('inaktuell', 409);
  return senaste;
}

/**
 * Det som en bock och ett godkännande har gemensamt: låsen, grinden, personens ja, den senaste versionen, ögon och mun som rör sig
 * och ett prov som går att spela.
 */
async function kravGranskbar(tx: Tx, val: Medgrind): Promise<{ review: 'pending' | 'approved'; provet: Provet }> {
  const { dealerId, version, av, personfilerOppna, nu } = val;
  krav([dealerId, av].every(arId) && heltal(version, 1));
  const { person, status } = await taDockansLas(tx, dealerId);
  if (person !== null) {
    if (personfilerOppna !== true) throw new SakertFel('nekad', 403);
    await kravPerson(tx, { personId: person, andamal: 'bygga', nu });
  }
  const { review, stel } = await kravSenaste(tx, val, status);
  const provet = await lasProvet(tx, dealerId, version);
  if (review === 'rejected' || stel || provet === null) throw new SakertFel('inaktuell', 409);
  return { review, provet };
}

/**
 * Sätter en bock för en del av dealerns senaste version, som den ser ut med provets filer just nu. Den går aldrig att ta bort. Samma
 * bock en gång till ger `fanns`, och den förstas konto och tid står kvar. En underkänd eller äldre version, en utan hela provet
 * bakat och en vars ögon eller mun inte rör sig ger inaktuell. Hos en dealer med en person ger en stängd grind nekad, och utan
 * personens ja blir det samtycke_saknas.
 */
export async function sattBock(tx: Tx, val: Medgrind & { del: Dockdel }): Promise<'ny' | 'fanns'> {
  const { dealerId, version, av, del } = val;
  krav(DOCKDELAR.includes(del));
  const { provet } = await kravGranskbar(tx, val);
  const nya = await fraga(
    tx,
    'INSERT INTO studio.dealer_version_checks (dealer_id, version, part, checked_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING part',
    [dealerId, version, bocknamn(del, provet), av],
  );
  return nya.length > 0 ? 'ny' : 'fanns';
}

/**
 * Godkänner dealerns senaste version och gör dealern klar, när alla delar har en bock för just den och för provets filer. En gång
 * till ger `fanns` och ändrar varken vem eller när. En saknad bock ger inaktuell, och de andra felen är som i `sattBock`. Ingen
 * scen ändras. Godkännandet gäller versionen och står kvar när rörelserna görs om efteråt.
 */
export async function godkannGranskad(tx: Tx, val: Medgrind): Promise<'ny' | 'fanns'> {
  const { dealerId, version, av } = val;
  const { review, provet } = await kravGranskbar(tx, val);
  if ((await lasBockar(tx, dealerId, version, provet)).length < DOCKDELAR.length) throw new SakertFel('inaktuell', 409);
  await godkannDockversion(tx, { dealerId, version, av });
  return review === 'approved' ? 'fanns' : 'ny';
}

/**
 * Underkänner dealerns senaste version. Det går inte att ångra, och dealerns läge är orört: en äldre godkänd version gäller. Kräver
 * varken bockar, prov, grinden eller personens ja, för det öppnar inget. En gång till ger `fanns`. En godkänd eller äldre version
 * ger inaktuell.
 */
export async function underkannDockversion(tx: Tx, val: Granskat): Promise<'ny' | 'fanns'> {
  const { dealerId, version, av } = val;
  krav([dealerId, av].every(arId) && heltal(version, 1));
  const { status } = await taDockansLas(tx, dealerId);
  const { review } = await kravSenaste(tx, val, status);
  if (review === 'approved') throw new SakertFel('inaktuell', 409);
  if (review === 'rejected') return 'fanns';
  await fraga(
    tx,
    `UPDATE studio.dealer_versions SET review = 'rejected', reviewed_by = $3, reviewed_at = now() WHERE dealer_id = $1 AND version = $2`,
    [dealerId, version, av],
  );
  return 'ny';
}

// Dockans person ---------------------------------------------------------------------------------------------------------

/**
 * Personen bakom en docka, för den som ska märka en fil med henne innan filen sparas. `personId` är null för en docka utan person.
 * Svaret är null när dealern inte är en docka i bruk. Personens ja prövar anroparen med `dealerbevis`, under låsen.
 */
export async function lasDockansPerson(db: Las, dealerId: string): Promise<{ personId: string | null } | null> {
  krav(arId(dealerId));
  const [rad] = await fraga<{ personId: string | null }>(
    db, `SELECT person_id AS "personId" FROM studio.dealers WHERE id = $1 AND kind = 'docka' AND status <> 'retired'`, [dealerId],
  );
  return rad ?? null;
}
