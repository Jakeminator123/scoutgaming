// Rummen som spelaren kan byta till vid Dealerbordet på den egna datorn: två stillbilder utan person, med varsitt rum och bord.
// Bilden är den i --bilder, eller provrummet. Körs efter laggUtDealerbordet, som lägger in borden och skon.
import { createHash } from 'node:crypto';
import { bolagBakom } from '@scout/grund-bolag';
import { transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { tilldelaScen } from '@scout/grund-publicering';
import { type NyBakgrund, sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { frysStillbild, skapaScen } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { ID, INLOGGNING, PROVLOSENORD } from '@scout/prov-fixtur';
import { laggTillPublika, RUMSBILDER } from './filerna.ts';
import { medPool } from './konton.ts';
import { kakorna, loggaInMed, provapp, UTVECKLAREN, utfor } from './spelen.ts';
import type { Startat } from './typer.ts';

/** rum är id:t i RUMMEN och bord namnet på raden. Id:na är fasta, så att en körning till hittar allt. */
const RUMSSCENER = [
  { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f921', bakgrund: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f922', fil: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f923', rum: 'takvaning', bord: 'Nattblå' },
  { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f924', bakgrund: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f925', fil: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f926', rum: 'venedig', bord: 'Grafit' },
] as const;

/** Bakgrunden som bara det andra bolaget har. Provbolagets spelare får aldrig se den. */
export const ANNATS_BAKGRUND = {
  id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f928', namn: 'Grannens korall', visning: { slag: 'farg', farg: '#ff6f59' }, ursprung: null, filer: null,
} as const satisfies NyBakgrund;
const ANNATS_SCEN = { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f927', namn: 'Grannens scen', bakgrund: ANNATS_BAKGRUND.id, bord: 'Casinogrön' } as const;

type Scen = { sceneId: string; namn: string; bakgrund: string; bord: string };

/** slug är bolaget som får rummen. annat får en egen scen med ANNATS_BAKGRUND. Går att köra om. */
export async function geRumsscener({ databas, filer }: Pick<Startat, 'databas' | 'filer'>, { slug, annat }: { slug: string; annat?: string }): Promise<void> {
  const rummen = RUMSSCENER.map(({ sceneId, bakgrund, fil: filId, rum: rumId, bord }) => {
    const rum = RUMMEN.find(({ id }) => id === rumId)!, { typ, innehall } = filer.svar.get(RUMSBILDER + rumId)!;
    const sha256 = createHash('sha256').update(innehall).digest('hex');
    const fil: Fil = {
      id: filId, slag: 'bakgrunder', store: 'public', path: filsokvag('bakgrunder', filId, sha256, typ), sha256, bytes: innehall.length, contentType: typ, personId: null,
    };
    const ny: NyBakgrund = { id: bakgrund, namn: rum.namn, visning: rum.visning, ursprung: rum.ursprung, filer: { bild: filId, telefonbild: null } };
    return { fil, innehall, ny, scen: { sceneId, namn: rum.namn, bakgrund, bord } satisfies Scen };
  });
  laggTillPublika(filer, rummen.map(({ fil, innehall }) => [fil.path, innehall]));
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, async (tx) => {
    for (const { fil, ny, scen } of rummen) {
      await registreraFil(tx, fil);
      await sparaBakgrund(tx, ny);
      await lasScenen(tx, scen);
    }
    if (annat === undefined) return;
    await sparaBakgrund(tx, ANNATS_BAKGRUND);
    await lasScenen(tx, ANNATS_SCEN);
  }));

  await medPool(databas.webb, databas.ca, async (pool) => {
    const app = provapp('http://localhost', pool);
    const utvecklaren = { app, krav: UTVECKLAREN, cookie: kakorna(await loggaInMed(app, { namn: INLOGGNING.scout, losenord: PROVLOSENORD }, 'scout')) };
    const ge = (bolaget: string, { sceneId }: Scen): Promise<void> => utfor(utvecklaren, async (tx, aktor, requestId) => {
      const { bolag } = await bolagBakom(tx, aktor, bolaget, 'scen.tilldela');
      await tilldelaScen(tx, aktor, { operatorIds: [bolag.id], sceneId, requestId });
    });
    for (const { scen } of rummen) await ge(slug, scen);
    if (annat !== undefined) await ge(annat, ANNATS_SCEN);
  });
}

/** Låser scenen med startscenens sko och slask. Bordet är det utan 3D-fil: dealerbordet.ts lägger in Grafit en gång till, med fil. */
async function lasScenen(tx: Tx, { sceneId, namn, bakgrund, bord }: Scen): Promise<void> {
  const { rows: [delar] } = await tx.query<{ bord: string; sko: string; slask: string }>(
    `SELECT t.id AS bord, s.shoe_id AS sko, s.discard_id AS slask FROM studio.scene_versions s JOIN studio.table_designs t ON t.label = $3 AND t.asset_id IS NULL
     WHERE s.scene_id = $1 AND s.version = $2`, [STARTSCEN.sceneId, STARTSCEN.version, bord],
  );
  if (!delar) throw new Error('Startinnehållet måste ligga i databasen före rummen.');
  const skapadAv = ID.konton.scout;
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  await frysStillbild(tx, { sceneId, version: 1, bakgrund, ...delar, stol: null, stillbild: null, skapadAv });
}
