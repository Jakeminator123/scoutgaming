// Dealern, dockans versioner och de bakade rörelserna i databasen. Bara för servern, och bara rollen studio skriver.
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel. En sparad version och en sparad bakning ändras aldrig.
import { randomUUID } from 'node:crypto';
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { text } from '@scout/innehall-bord/kontroll';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import { taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
// Bara typen: baka.ts drar in three.
import type { Bakrad } from '@scout/innehall-rigg/baka';
import type { Dealer, Dealerslag, Filmdealer } from './format.ts';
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
