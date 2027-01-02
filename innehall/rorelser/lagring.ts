// Paketets rörelser och dealrarnas egna i databasen. Bara för servern, och bara rollen studio skriver.
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel. Undantaget är laggEgenfil, som har en egen. En sparad
// version ändras aldrig: en ändring får ett nytt nummer. Rörelserna sparas före schemat och bakningen, som pekar på dem.
//
// Låsen för en egen rörelse är personens, dealerns, filens rad och sist rörelsens rader. `sparaEgen` tar personens och dealerns
// delat, genom dealerbevis. Ska samma transaktion sedan ha dealerns lås ensamt, som i laggTillBakad och sparaKlippval, tar
// anroparen själv personens lås och sedan dealerns ensamt före `sparaEgen`. Går två från delat till ensamt låser de fast varandra.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import {
  type Databaspool, Lagringsfel, type Las, pagar, type Rad, SakertFel, saktDatabasfel, STUDIOGRANSER, transaktion, type Tx,
} from '@scout/grund-databas';
import { FilFel, type PrivatLager, registreraFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { text } from '@scout/innehall-bord/kontroll';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { egenfil, type Egenrad, type Egenrorelse, egenUr, EGET_NAMN, STORSTA_EGENFIL } from './egna.ts';
import type { Ankare, GjordUr, Kallhand, Rorelse } from './format.ts';
import { provaRorelse } from './kontroll.ts';
import { arRattKallhand, sparadKallhand } from './paket/delning.ts';

export { type Egenrad, type Egenrorelse, lasEgenfil, STORSTA_EGENFIL } from './egna.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Samma regel som spärren på studio.motions.slug. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;
/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;
const KALLOR: readonly string[] = ['film', 'editor', 'drawn'];
const RATTIGHETER: readonly string[] = ['unclear', 'cleared', 'blocked'];

type Nyrorelse = {
  id: string; slug: string; namn: string; version: number; filId: string;
  handling: string; mal: { plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in'; franHand?: number };
  fran: Ankare; till: Ankare; bilderPerSekund: number; rutor: number; handbyte: number | null; bordsform: string;
  kalla: 'film' | 'editor' | 'drawn'; rattighet: 'unclear' | 'cleared' | 'blocked';
};

/**
 * Registrerar paketets lista i repot som filen bakom paketets rörelser. `filId` är listans id i studio.assets. Sökvägen bär
 * listans avtryck, så en ny lista kräver ett nytt id. Samma id med annat innehåll, och samma lista med ett annat id, ger inaktuell.
 */
export async function sparaPaketlistan(tx: Tx, { filId }: { filId: string }): Promise<void> {
  if (!UUID.test(filId)) throw new SakertFel('ogiltigt', 422);
  const listan = await readFile(new URL('paket/lista.json', import.meta.url));
  const sha256 = createHash('sha256').update(listan).digest('hex');
  await registreraFil(tx, {
    id: filId,
    slag: 'rorelser',
    store: 'repo',
    path: `innehall/rorelser/paket/lista.json@${sha256}`,
    sha256,
    bytes: listan.byteLength,
    contentType: 'application/json',
    personId: null,
  });
}

const heltal = (v: unknown, minst: number, hogst: number = STORST): boolean => Number.isInteger(v) && (v as number) >= minst && (v as number) <= hogst;
const kortText = (v: unknown, hogst: number): boolean => text(hogst)(v) === null;

/** Samma gränser som databasens. Allt prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. */
function harRattForm(r: Nyrorelse): boolean {
  const { plats, hand, kort, riktning } = r.mal;
  return UUID.test(r.id) && UUID.test(r.filId) && SLUG.test(r.slug) && heltal(r.version, 1)
    && kortText(r.namn, 120) && kortText(r.handling, 80) && kortText(r.bordsform, 40)
    && [r.fran, r.till].every(({ namn, version }) => kortText(namn, 40) && kortText(version, 100))
    && (plats === undefined || heltal(plats, 1, 7)) && (hand === undefined || heltal(hand, 1, 4)) && (kort === undefined || heltal(kort, 1))
    && (riktning === undefined || riktning === 'ut' || riktning === 'in') && arRattKallhand(r)
    && heltal(r.bilderPerSekund, 1) && heltal(r.rutor, 1) && (r.handbyte === null || heltal(r.handbyte, 0, r.rutor - 1))
    && KALLOR.includes(r.kalla) && RATTIGHETER.includes(r.rattighet);
}

type Rorelseraden = {
  slug: string; action: string; seat: number | null; hand: number | null; card: number | null; direction: 'ut' | 'in' | null; source_hand: number | null;
  dealer_id: string | null;
};
type Versionsraden = {
  asset_id: string; fps: number; frames: number; start_anchor: string; start_anchor_version: string; end_anchor: string; end_anchor_version: string;
  handover_frame: number | null; table_shape: string; source: string; reference_asset_id: string | null; derived_motion_id: string | null;
  derived_motion_version: number | null; derived_by: string | null;
};
const platser = (fran: number, antal: number): string => Array.from({ length: antal }, (_, nr) => `$${fran + nr}`).join(', ');

/** Rörelsens rad och versionens. Finns de redan med samma innehåll blir det `fanns`, och med ett annat inaktuell. */
async function skrivRader(
  tx: Tx, { id, version, namn, rattighet }: { id: string; version: number; namn: string; rattighet: string }, rorelsen: Rorelseraden, versionen: Versionsraden,
): Promise<'ny' | 'fanns'> {
  const falt = Object.keys(rorelsen).join(', ');
  // Sparar någon annan samma rörelse just nu väntar satsen, och läsningen efteråt ser den andras rad.
  await tx.query(
    `INSERT INTO studio.motions (id, label, ${falt}) VALUES (${platser(1, 2 + Object.keys(rorelsen).length)}) ON CONFLICT DO NOTHING`,
    [id, namn, ...Object.values(rorelsen)],
  );
  const { rows: [sparad] } = await tx.query(`SELECT ${falt} FROM studio.motions WHERE id = $1`, [id]);
  // Saknas raden har en annan rörelse slugen.
  if (!isDeepStrictEqual({ ...sparad }, rorelsen)) throw new SakertFel('inaktuell', 409);

  const kolumner = Object.keys(versionen).join(', ');
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.motion_versions (motion_id, version, rights, ${kolumner}) VALUES (${platser(1, 3 + Object.keys(versionen).length)})
    ON CONFLICT DO NOTHING RETURNING version`,
    [id, version, rattighet, ...Object.values(versionen)],
  );
  if (nya.length > 0) return 'ny';
  const { rows: [finns] } = await tx.query(`SELECT ${kolumner} FROM studio.motion_versions WHERE motion_id = $1 AND version = $2`, [id, version]);
  if (!isDeepStrictEqual({ ...finns }, versionen)) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/**
 * Sparar en version av en av paketets rörelser. Den har ingen dealer, och är varken gjord ur en annan rörelse eller en referens.
 *
 * Samma innehåll en gång till ger `fanns`, och annat innehåll på samma id eller nummer ger inaktuell. Namnet, rättigheten och
 * anmärkningen jämförs inte: dem får studion ändra i efterhand, och en ny körning ändrar dem aldrig tillbaka. Fel form ger
 * ogiltigt. En fil som är okänd, borttagen eller av ett annat slag ger saknas.
 */
export async function sparaRorelse(tx: Tx, rorelse: Nyrorelse): Promise<'ny' | 'fanns'> {
  if (!harRattForm(rorelse)) throw new SakertFel('ogiltigt', 422);
  const { slug, filId, mal, fran, till } = rorelse;
  await lasFilerForPekare(tx, [{ id: filId, slag: 'rorelser' }]);
  return skrivRader(tx, rorelse, {
    slug, action: rorelse.handling, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null,
    source_hand: sparadKallhand(mal), dealer_id: null,
  }, {
    asset_id: filId, fps: rorelse.bilderPerSekund, frames: rorelse.rutor, start_anchor: fran.namn, start_anchor_version: fran.version,
    end_anchor: till.namn, end_anchor_version: till.version, handover_frame: rorelse.handbyte, table_shape: rorelse.bordsform, source: rorelse.kalla,
    reference_asset_id: null, derived_motion_id: null, derived_motion_version: null, derived_by: null,
  });
}

// ---- En dealers egna rörelser ----

const ogiltigt = (): SakertFel => new SakertFel('ogiltigt', 422);

/** Drivrutinens eget fel kan bära hela raden. Det byts mot ett utan värden. */
async function utanVarden<T>(arbete: Promise<T>): Promise<T> {
  try {
    return await arbete;
  } catch (fel) {
    if (fel instanceof SakertFel) throw fel;
    const sakert = saktDatabasfel(fel);
    // Filens märke är inte dealerns person: fel person angavs, eller så fick dealern sin sedan filen sparades.
    throw sakert.regel === 'file_person_follows_dealer' ? new PersonFel('annan_person', { falt: 'personId' }) : sakert;
  }
}

/** Databasens ord för sätten. */
const SATTET: Readonly<Record<GjordUr['satt'], string>> = { 'flyttat kort': 'flyttat-kort', baklänges: 'baklanges', justerad: 'justerad' };

type Kallan = { id: string; version: number; satt: string; source: string; rights: string };

/**
 * Källan ska vara paketets eller dealerns egen, annars saknas. Databasens spärr jämför personer och släpper igenom två dealrar
 * utan person, så regeln finns bara här.
 */
async function lasKallan(tx: Tx, dealerId: string, gjordUr: GjordUr | null): Promise<Kallan> {
  if (gjordUr === null || !UUID.test(gjordUr.rorelse)) throw ogiltigt();
  const { rorelse: id, version, satt } = gjordUr;
  const { rows: [kallan] } = await utanVarden(tx.query<Pick<Kallan, 'source' | 'rights'>>(
    `SELECT v.source, v.rights FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id
    WHERE v.motion_id = $1 AND v.version = $2 AND (m.dealer_id IS NULL OR m.dealer_id = $3)`,
    [id, version, dealerId],
  ));
  if (!kallan) throw new SakertFel('saknas', 404);
  return { id, version, satt: SATTET[satt], ...kallan };
}

/** Raderna bär aldrig text som någon har skrivit: slug är id:t och namnet ett fast ord. */
const skrivEgen = (tx: Tx, { id, version, dealerId, filId, rorelse: r }: Egenrorelse, kallan: Kallan): Promise<'ny' | 'fanns'> =>
  utanVarden(skrivRader(tx, { id, version, namn: EGET_NAMN, rattighet: kallan.rights }, {
    slug: `egen-${id}`, action: r.handling, seat: r.plats, hand: r.hand, card: r.kort, direction: r.riktning,
    source_hand: sparadKallhand(r), dealer_id: dealerId,
  }, {
    asset_id: filId, fps: r.bilderPerSekund, frames: r.spar.frames.length, start_anchor: r.fran.namn, start_anchor_version: r.fran.version,
    end_anchor: r.till.namn, end_anchor_version: r.till.version, handover_frame: r.handbyte, table_shape: r.bordsform, source: kallan.source,
    reference_asset_id: null, derived_motion_id: kallan.id, derived_motion_version: kallan.version, derived_by: kallan.satt,
  }));

type Egenlager = Pick<PrivatLager, 'spara' | 'provaMetadata' | 'provaInnehall' | 'taBort'>;
type Blobfil = ReturnType<typeof egenfil>['fil'];

async function laggUpp(lager: Egenlager, fil: Blobfil, innehall: Uint8Array, avbryt: AbortSignal | undefined): Promise<void> {
  const lage = await lager.provaMetadata(fil, avbryt);
  if (lage === 200) return lager.provaInnehall(fil, avbryt);
  if (lage !== 404) throw new FilFel(lage === 409 ? 'inaktuell' : 'lagring');
  try {
    await lager.spara(fil, innehall, avbryt);
  } catch (fel) {
    // Hann ett annat försök före ligger samma fil redan där: sökvägen bär innehållets avtryck.
    if ((await lager.provaMetadata(fil, avbryt)) !== 200) throw fel;
    await lager.provaInnehall(fil, avbryt);
  }
}

/**
 * Raderingen av en person väntar inte på uppladdningen. Blev den klar först letar ingen efter filen igen, så är raden begärd bort tas
 * filen här. Är den inte det ligger filen redan uppe när den begärs bort, och då tar raderingen den.
 *
 * Bara raden avgör. Har personen tagit tillbaka sitt ja utan att raderas ska filen ligga kvar: ett annat försök kan ha sparat rörelsen.
 * Den som anropar kan ha gett upp, men det här görs ändå klart.
 */
async function kravRadenKvar(pool: Databaspool, lager: Egenlager, fil: Blobfil): Promise<void> {
  try {
    await transaktion(pool, (tx) => utanVarden(lasFilerForPekare(tx, [{ id: fil.id, slag: 'rorelser' }])), { granser: STUDIOGRANSER });
  } catch (fel) {
    if (fel instanceof FilFel && fel.kod === 'saknas') await lager.taBort(fil);
    throw fel;
  }
}

/**
 * Det första av två steg när en dealer får en egen rörelse: filens rad i en egen transaktion, och sedan filen i det privata lagret.
 * Svaret går till `sparaEgen`. Utan det steget går inget att välja. Ett avbrott går att köra om med samma nyckel: det som är gjort
 * görs inte en gång till. En fil skrivs aldrig över, och den tas bara bort när raden är begärd bort medan den lades upp: då blir
 * svaret saknas. Anropa aldrig inne i en transaktion: då hade filen kommit före sin rad, och det ger ogiltig_transaktion.
 *
 * Id:t räknas ur `nyckel`, som är beställningens. Samma nyckel med annat innehåll, en annan person eller en annan dealer ger
 * inaktuell. En rörelse som inte håller kontrollen, eller som inte säger vad den är gjord ur, ger ogiltigt, och en för stor for_stor.
 * En källa som varken är paketets eller dealerns egen ger saknas. Personens nej är samma fel som ur `dealerbevis`.
 *
 * `personId` är dealerns person, eller null. Mappen får inte läsa dealern, och beviset säger inte vem det gäller. Fel person ger
 * annan_person innan något är sparat. Att dealern är en docka i bruk prövar anroparen.
 */
export async function laggEgenfil(
  { pool, lager }: { readonly pool: Databaspool; readonly lager: Egenlager },
  { nyckel, dealerId, personId, rorelse, nu }: {
    readonly nyckel: string; readonly dealerId: string; readonly personId: string | null; readonly rorelse: Rorelse; readonly nu: Date;
  },
  avbryt?: AbortSignal,
): Promise<Egenrorelse> {
  if (pagar(pool)) throw new Lagringsfel('ogiltig_transaktion');
  if (!UUID.test(nyckel) || !UUID.test(dealerId)) throw ogiltigt();
  const egen = egenUr(nyckel, dealerId, rorelse);
  if (egen.rorelse.gjordUr === null || provaRorelse(egen.rorelse).length > 0) throw ogiltigt();
  const { innehall, fil } = egenfil(egen, personId);
  if (fil.bytes > STORSTA_EGENFIL) throw new FilFel('for_stor');

  await transaktion(pool, async (tx) => {
    await utanVarden(dealerbevis(tx, { dealerId, andamal: 'bygga', nu }));
    const kallan = await lasKallan(tx, dealerId, egen.rorelse.gjordUr);
    await utanVarden(registreraFil(tx, fil));
    // Rörelsens rader prövas av databasen redan här och tas tillbaka. Bara den vet att personen är dealerns, och det som den nekar
    // får ingen fil.
    await tx.query('SAVEPOINT prov');
    await skrivEgen(tx, egen, kallan);
    await tx.query('ROLLBACK TO SAVEPOINT prov');
  }, { granser: STUDIOGRANSER });

  try {
    await laggUpp(lager, fil, innehall, avbryt);
  } finally {
    // Också efter ett fel: ett avbrott säger inte om filen hann upp.
    await kravRadenKvar(pool, lager, fil);
  }
  return egen;
}

/**
 * Det andra steget: rörelsens två rader, i anroparens transaktion tillsammans med beställningen och jobbet. `egen` är svaret från
 * `laggEgenfil`. Samma rörelse en gång till ger `fanns`. Personens ja och källan prövas igen, eftersom tid har gått. En fil som är
 * borta eller begärd bort ger saknas.
 */
export async function sparaEgen(tx: Tx, egen: Egenrorelse, nu: Date): Promise<'ny' | 'fanns'> {
  await utanVarden(dealerbevis(tx, { dealerId: egen.dealerId, andamal: 'bygga', nu }));
  const kallan = await lasKallan(tx, egen.dealerId, egen.rorelse.gjordUr);
  await utanVarden(lasFilerForPekare(tx, [{ id: egen.filId, slag: 'rorelser' }]));
  return skrivEgen(tx, egen, kallan);
}

/**
 * Den senaste versionen av de valda rörelserna som är dealerns egna, i id-ordning. En annan dealers, paketets, ett okänt id och en
 * vars fil är begärd bort är inte med i svaret. Rollen studio eller dealerworker. Den som sedan läser filen prövar först storleken i
 * registret mot STORSTA_EGENFIL.
 */
export async function lasEgna(db: Las, { dealerId, ids }: { readonly dealerId: string; readonly ids: readonly string[] }): Promise<readonly Egenrad[]> {
  if (!UUID.test(dealerId)) throw ogiltigt();
  const valda = ids.filter((id) => UUID.test(id));
  if (valda.length === 0) return [];
  type Raden = Omit<Egenrad, 'fran' | 'till' | 'franHand'> & { franHand: Kallhand | null } & Rad & Pick<Versionsraden, 'start_anchor' | 'start_anchor_version' | 'end_anchor' | 'end_anchor_version'>;
  const { rows } = await utanVarden(db.query<Raden>(
    `SELECT e.* FROM (
      SELECT DISTINCT ON (m.id) m.id, v.version, m.action AS handling, m.seat AS plats, m.hand, m.card AS kort, m.direction AS riktning, m.source_hand AS "franHand",
        v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version, v.fps AS "bilderPerSekund", v.handover_frame AS handbyte,
        v.frames AS rutor, v.asset_id AS "filId"
      FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id
      WHERE m.dealer_id = $1 AND m.id = ANY ($2::uuid[]) ORDER BY m.id, v.version DESC
    ) e JOIN studio.assets a ON a.id = e."filId"
    WHERE a.delete_requested_at IS NULL ORDER BY e.id`,
    [dealerId, valda],
  ));
  return rows.map(({ start_anchor, start_anchor_version, end_anchor, end_anchor_version, franHand, ...resten }) => ({
    ...resten, ...(franHand !== null && { franHand }), fran: { namn: start_anchor, version: start_anchor_version }, till: { namn: end_anchor, version: end_anchor_version },
  }));
}
