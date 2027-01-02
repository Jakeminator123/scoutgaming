// Dealerbordet på den egna datorn: Provbolagets tredje spelbord, med dockan. Kvällsbordet och Nattbordet är platta.
//
// Dockan läggs in av dealerworkerns eget kommando, ur mappen i --docka eller provdockan. Dess filer lämnas ut av
// startprogrammet på webbens FILVAG, och försvinner när allt stängs. Resten går genom samma dörrar som sidorna.
// Mappen i --film läggs in på samma gång, som en filmdealer i studion. Hon delar vid Filmbordet, se filmbordet.ts.
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bolagBakom } from '@scout/grund-bolag';
import { transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { publiceraVersion, type Scenprov, sattLage, skapaSpel, tilldelaScen } from '@scout/grund-publicering';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { sparaBord } from '@scout/innehall-bord/lagring';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { frysDocka, lasScenunderlag, skapaScen } from '@scout/innehall-scener/lagring';
import { bordMedFil } from '@scout/innehall-scener/rader';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { ID } from '@scout/prov-fixtur';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { provaRegler } from '@scout/spel-blackjack/spelbord';
import { laggInStartinnehallet, type Publika } from '../demo/startinnehall.ts';
import { skrivDockmapp } from './dockmapp.ts';
import { BORDSFIL, laggTillPublika } from './filerna.ts';
import { medPool, PROVBOLAG } from './konton.ts';
import { ADMINISTRATOREN, type Igang, kakorna, loggaInMed, provapp, UTVECKLAREN, utfor } from './spelen.ts';
import type { Startat } from './typer.ts';

export const DEALERBORDET = { namn: 'Dealerbordet', adress: 'dealerbordet' } as const;

export const DEALERSCENEN = { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f914', version: 1, namn: 'Dealerbordet' } as const;
/** Bordets namn i valet under Mer. Det har Casinogröns färger, och då står bara ett av dem i listan. */
export const BORDETS_NAMN = 'Klassisk grön';
export const BORD_ID = '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f912';
const BORDSFILENS_ID = '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f913';
/** Namnen som startinnehållet ger dockan och en av bakgrunderna utan bild. */
const [DEALERN, BAKGRUNDEN] = ['Standarddealern', 'Studio'];

type Dockmappar = { docka?: string | undefined; film?: string | undefined };

/** Samma krav som Nytt spel ställer på en scen. */
export const KRAV = {
  handlingar: Object.entries(HANDLINGAR).filter(([, { kravs }]) => kravs).map(([handling]) => handling),
  tider: speltider(),
};

/** Körs en gång per databas, efter laggUtSpelen. docka är mappen med den riktiga dockan, och film den som är filmad av samma docka. */
export async function laggUtDealerbordet(igang: Pick<Startat, 'adress' | 'konton' | 'databas' | 'filer'>, { docka, film }: Dockmappar = {}): Promise<void> {
  const { databas, filer } = igang;
  const dockans = await laggInDockan(databas, { docka, film });
  const bordet = filer.svar.get(BORDSFIL)!.innehall;
  const fil = filraden(bordet);
  laggTillPublika(filer, [...dockans, [fil.path, bordet]]);
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, (tx) => lasScenen(tx, fil)));
  await laggUtMedScenen(igang, { ...DEALERBORDET, sceneId: DEALERSCENEN.sceneId, scenprovet });
}

/**
 * Ger Provbolaget scenen, och lägger ut ett öppet spelbord med den genom samma dörrar som sidorna. `scenprovet` kastar när scenen
 * inte får läggas ut.
 */
export async function laggUtMedScenen(
  { adress, databas, konton: [scout, bolagets] }: Igang,
  { sceneId, scenprovet: prova, ...spelbordet }: { namn: string; adress: string; sceneId: string; scenprovet: (tx: Tx) => Promise<Scenprov> },
): Promise<void> {
  if (!scout || !bolagets) throw new Error('Startprogrammet gav inte två konton.');
  await medPool(databas.webb, databas.ca, async (pool) => {
    const app = provapp(adress, pool);
    const utvecklaren = { app, krav: UTVECKLAREN, cookie: kakorna(await loggaInMed(app, scout, 'scout')) };
    const administratoren = { app, krav: ADMINISTRATOREN, cookie: kakorna(await loggaInMed(app, bolagets, 'operator')) };

    const operatorId = await utfor(administratoren, async (tx, aktor) => (await bolagBakom(tx, aktor, PROVBOLAG.slug, 'spel.skapa')).bolag.id);
    await utfor(utvecklaren, (tx, aktor, requestId) => tilldelaScen(tx, aktor, { operatorIds: [operatorId], sceneId, requestId }));
    const { spel: utkast } = await utfor(administratoren, (tx, aktor, requestId) =>
      skapaSpel(tx, aktor, { operatorId, spel: 'blackjack', ...spelbordet, requestId }));
    const ettSpel = { operatorId, gameId: utkast.id };
    const { spel: publicerat } = await utfor(administratoren, async (tx, aktor, requestId) => publiceraVersion(tx, aktor, {
      ...ettSpel, expectedRevision: utkast.revision, regelprov: provaRegler({ sprak: 'sv', forval: 'casual' }), scenprov: await prova(tx),
      backgroundId: null, tableDesignId: null, requestId,
    }));
    await utfor(administratoren, (tx, aktor, requestId) =>
      sattLage(tx, aktor, { ...ettSpel, lage: 'live', expectedRevision: publicerat.revision, requestId }));
  });
}

/** Startinnehållet med dockan. Provdockans mapp görs här och finns bara så länge kommandot går. */
async function laggInDockan(databas: Startat['databas'], { docka, film }: Dockmappar): Promise<Publika> {
  const val = { databas, kontoId: ID.konton.scout, film };
  if (docka !== undefined) return laggInStartinnehallet({ ...val, docka });
  const mapp = await mkdtemp(join(tmpdir(), 'scout-provdocka-'));
  try {
    await skrivDockmapp(mapp);
    return await laggInStartinnehallet({ ...val, docka: mapp });
  } finally {
    await rm(mapp, { recursive: true, force: true });
  }
}

function filraden(innehall: Uint8Array): Fil {
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const contentType = 'model/gltf-binary';
  return {
    id: BORDSFILENS_ID, slag: 'bord', store: 'public', path: filsokvag('bord', BORDSFILENS_ID, sha256, contentType), sha256,
    bytes: innehall.length, contentType, personId: null,
  };
}

/** Bordet med sin 3D-fil, och scenen med dockan mot en bakgrund utan bild. Skon och slasken är startscenens. */
async function lasScenen(tx: Tx, fil: Fil): Promise<void> {
  await registreraFil(tx, fil);
  const { filt, tryck, tra, form } = BORDEN.find(({ id }) => id === 'casinogron')!;
  await sparaBord(tx, { id: BORD_ID, namn: BORDETS_NAMN, form, filt, tryck, tra }, { fil: fil.id });
  // Lägg ut tar bara filen ur startinnehållets bord. Just Grafit, för egna-scener.ts slår upp två av de andra på namnet.
  const grafit = BORDEN.find(({ id }) => id === 'grafit')!;
  await sparaBord(tx, { ...grafit, id: bordMedFil(grafit.id, fil.id) }, { fil: fil.id });

  const delar = await lasDelarna(tx);
  // Schemat är det som dockans egna rörelser står i. Fixturen har ett annat med samma namn.
  const { rows: [dockans] } = await tx.query<{ dealer: string; version: number; bakning: number; schema: string; schemaversion: number }>(
    `SELECT k.dealer_id AS dealer, k.dealer_version AS version, k.bake_version AS bakning, i.schedule_id AS schema, i.schedule_version AS schemaversion
     FROM studio.dealers d
     JOIN studio.motion_bakes k ON k.dealer_id = d.id
     JOIN studio.motion_schedule_items i ON i.motion_id = k.motion_id AND i.motion_version = k.motion_version
     WHERE d.label = $1 LIMIT 1`, [DEALERN],
  );
  if (!dockans) throw new Error('Startinnehållet har ingen docka att visa.');
  const skapadAv = ID.konton.scout;
  const { sceneId, version, namn } = DEALERSCENEN;
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  await frysDocka(tx, {
    sceneId, version, bord: BORD_ID, ...delar, stol: null, stillbild: null, skapadAv,
    dealer: { id: dockans.dealer, version: dockans.version, bakning: dockans.bakning }, schema: { id: dockans.schema, version: dockans.schemaversion },
  });
}

/** Startscenens sko och slask, och en bakgrund utan bild. */
export async function lasDelarna(tx: Tx): Promise<{ bakgrund: string; sko: string; slask: string }> {
  const { rows: [delar] } = await tx.query<{ bakgrund: string; sko: string; slask: string }>(
    `SELECT s.shoe_id AS sko, s.discard_id AS slask, (SELECT b.id FROM studio.backgrounds b WHERE b.label = $3) AS bakgrund
     FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = $2`, [STARTSCEN.sceneId, STARTSCEN.version, BAKGRUNDEN],
  );
  if (!delar?.bakgrund) throw new Error('Startinnehållet måste ligga i databasen före scenen.');
  return delar;
}

/** Webbens rätt att läsa räcker, som när ett bolag lägger ut scenen. */
async function scenprovet(tx: Tx): Promise<Scenprov> {
  const { brister, ...prov } = provaScen(await lasScenunderlag(tx, DEALERSCENEN.sceneId, DEALERSCENEN.version, null), KRAV);
  if (!prov.godkand) throw new Error(`Dealerbordet gick inte att lägga ut. ${brister.join(' ')}`);
  return prov;
}
