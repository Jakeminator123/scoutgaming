// En påhittad lista med tre korta rörelser, och en docka som kan få dem, till uppladdningen.test.ts och dealern.test.ts. Inga egna prov.
// Listan har samma id som den riktiga, så den går bara i en databas utan startinnehållet (start.ts utan --med-spel). Ägarens
// rörelsepaket öppnas aldrig: raderna och rutorna kommer ur listan i repot, och bara filernas rader läggs in, aldrig själva filerna.
import { createHash, randomUUID } from 'node:crypto';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { filsokvag, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import { sattDealerperson, skapaDealer, sparaBakning, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { knytPerson } from '@scout/innehall-personer/lagring';
import { RIGGNAMN } from '@scout/innehall-rigg/format';
import { sparaRigg } from '@scout/innehall-rigg/lagring';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { LISTANS_FIL } from '@scout/tjanster-dealerworker/jobb/dockan';

/** Rollen studio gör allt. */
type Studio = Databaspool;
type Listrorelse = { readonly id: string; readonly version: number };

const provId = (nr: number): string => `5d1c7a52-90f3-4b6e-8a27-3e64c0b1${nr}`;
const PROVRIGG = { id: provId(9421), filId: provId(9422) };
/** Tre korta rader i listans ordning, som går ihop: vilan, till skon och hem igen. */
const RADER = (['vila', 'till-skon', 'fran-skon'] as const).map((handling) => FORSTA_RADERNA.find((rad) =>
  rad.handling === handling && [rad.fran, rad.till].every(({ namn }) => namn === 'A1' || namn === 'A2.3'))!);
/** Rörelserna till raderna, i samma ordning. */
const RORELSER: readonly Listrorelse[] = RADER.map((_, nr) => ({ id: provId(9431 + nr), version: 1 }));
/** Måtten som dockan och dess rörelser är gjorda med. */
const MATTEN = { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };

/** Lägger in listan, låst. Svaret är dess rörelser i ordning. En gång till ändrar inget. */
export const laggInProvlistan = (studio: Studio): Promise<readonly Listrorelse[]> => transaktion(studio, async (tx) => {
  // Startprogrammet har redan lagt in samma lista med rörelseprovets rader, och ett annat id på den nekas.
  await sparaPaketlistan(tx, { filId: LISTANS_FIL });
  for (const [nr, { handling, mal, fran, till, rutor }] of RADER.entries()) {
    await sparaRorelse(tx, {
      ...RORELSER[nr]!, slug: `provlistan-${nr + 1}`, namn: 'Provrörelse', filId: LISTANS_FIL, handling, mal, fran, till,
      bilderPerSekund: LISTA.bilderPerSekund, rutor, handbyte: null, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
    });
  }
  await frysSchema(tx, {
    id: fastId('schema', 'standard-1'), version: 1, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
    rader: RADER.map((rad, nr) => ({ rad, rorelse: RORELSER[nr]! })),
  });
  return RORELSER;
});

/** En rad i registret utan en fil i lagret. */
async function nyRad(tx: Tx, slag: 'dockor' | 'rorelser', personId: string | null): Promise<string> {
  const [id, contentType] = [randomUUID(), slag === 'dockor' ? 'model/gltf-binary' : 'application/gzip'];
  const sha256 = createHash('sha256').update(id).digest('hex');
  await registreraFil(tx, { id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: 4, contentType, personId });
  return id;
}

/** Riggen som finns, annars den i repot. Bara en docka med rätt ledlista går att göra rörelser för, men det prövar jobbet. */
async function riggen(tx: Tx): Promise<string> {
  const { rows: [finns] } = await tx.query<{ id: string }>('SELECT id FROM studio.rigs ORDER BY name = $1 DESC LIMIT 1', [RIGGNAMN]);
  if (!finns) await sparaRigg(tx, PROVRIGG);
  return finns?.id ?? PROVRIGG.id;
}

/**
 * En docka med en version, en tung fil i registret och de `klara` första av provlistans rörelser sparade. Inget i lagret. Med
 * `personId` är den knuten till personen, som ska ha sagt ja.
 */
export const laggInProvdealer = (studio: Studio, { namn, klara, personId }: { namn: string; klara: number; personId?: string }): Promise<Listrorelse> =>
  transaktion(studio, async (tx) => {
    const [id, version, person] = [randomUUID(), 1, personId ?? null];
    await skapaDealer(tx, { id, namn, slag: 'docka', person: null, agare: 'scout' });
    if (person !== null) await knytPerson(tx, { dealerIds: [id], personId: person, nu: new Date() }, sattDealerperson);
    const [kalla, dator, telefon] = [await nyRad(tx, 'dockor', person), await nyRad(tx, 'dockor', person), await nyRad(tx, 'dockor', person)];
    await sparaDockversion(tx, { dealerId: id, version, riggId: await riggen(tx), kalla, dator, telefon, kallhojdMm: 1750, rad: MATTEN });
    const rorelser = [];
    for (const rorelsen of RORELSER.slice(0, klara)) rorelser.push({ ...rorelsen, filId: await nyRad(tx, 'rorelser', person), rad: MATTEN });
    if (rorelser.length > 0) await sparaBakning(tx, { dealerId: id, version, bakning: 1, rorelser });
    return { id, version };
  });
