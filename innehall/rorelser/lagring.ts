// Paketets rörelser i databasen. Bara för servern, och bara rollen studio skriver.
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel. En sparad version ändras aldrig: en ändring får ett
// nytt nummer. Rörelserna sparas före schemat och bakningen, som pekar på dem.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { SakertFel, type Tx } from '@scout/grund-databas';
import { registreraFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { text } from '@scout/innehall-bord/kontroll';
import type { Ankare } from './format.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Samma regel som spärren på studio.motions.slug. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;
/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;
const KALLOR: readonly string[] = ['film', 'editor', 'drawn'];
const RATTIGHETER: readonly string[] = ['unclear', 'cleared', 'blocked'];

type Nyrorelse = {
  id: string; slug: string; namn: string; version: number; filId: string;
  handling: string; mal: { plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in' };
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
    && (riktning === undefined || riktning === 'ut' || riktning === 'in')
    && heltal(r.bilderPerSekund, 1) && heltal(r.rutor, 1) && (r.handbyte === null || heltal(r.handbyte, 0, r.rutor - 1))
    && KALLOR.includes(r.kalla) && RATTIGHETER.includes(r.rattighet);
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
  const { id, version, namn, rattighet, filId, mal, fran, till } = rorelse;
  await lasFilerForPekare(tx, [{ id: filId, slag: 'rorelser' }]);

  const rorelsen = {
    slug: rorelse.slug, action: rorelse.handling, seat: mal.plats ?? null, hand: mal.hand ?? null, card: mal.kort ?? null, direction: mal.riktning ?? null,
  };
  // Sparar någon annan samma rörelse just nu väntar satsen, och läsningen efteråt ser den andras rad.
  await tx.query(
    `INSERT INTO studio.motions (id, label, slug, action, seat, hand, card, direction) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT DO NOTHING`,
    [id, namn, ...Object.values(rorelsen)],
  );
  const { rows: [sparad] } = await tx.query(
    'SELECT slug, action, seat, hand, card, direction, dealer_id FROM studio.motions WHERE id = $1', [id],
  );
  // Saknas raden har en annan rörelse slugen.
  if (!isDeepStrictEqual({ ...sparad }, { ...rorelsen, dealer_id: null })) throw new SakertFel('inaktuell', 409);

  const versionen = {
    asset_id: filId, fps: rorelse.bilderPerSekund, frames: rorelse.rutor, start_anchor: fran.namn, start_anchor_version: fran.version,
    end_anchor: till.namn, end_anchor_version: till.version, handover_frame: rorelse.handbyte, table_shape: rorelse.bordsform, source: rorelse.kalla,
  };
  const kolumner = Object.keys(versionen).join(', ');
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.motion_versions (motion_id, version, rights, ${kolumner})
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT DO NOTHING RETURNING version`,
    [id, version, rattighet, ...Object.values(versionen)],
  );
  if (nya.length > 0) return 'ny';
  const { rows: [finns] } = await tx.query(
    `SELECT ${kolumner}, reference_asset_id, derived_by FROM studio.motion_versions WHERE motion_id = $1 AND version = $2`, [id, version],
  );
  if (!isDeepStrictEqual({ ...finns }, { ...versionen, reference_asset_id: null, derived_by: null })) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}
