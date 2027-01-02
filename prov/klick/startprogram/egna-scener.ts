// Scener som ett bolag kan lägga ut på den egna datorn: startscenen och två stillbilder till, utan person. Fixturens två syns
// aldrig i bolagets val, för deras filer ligger inte i det publika lagret. Körs efter laggUtSpelen, som lägger in fixturen.
import { bolagBakom } from '@scout/grund-bolag';
import { transaktion, type Tx } from '@scout/grund-databas';
import { skyddad, svar } from '@scout/grund-konton';
import { tilldelaScen } from '@scout/grund-publicering';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { frysStillbild, skapaScen } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { ID, INLOGGNING, PROVLOSENORD } from '@scout/prov-fixtur';
import { laggInStartinnehallet } from '../demo/startinnehall.ts';
import { medPool } from './konton.ts';
import { type Igang, loggaInMed, provapp } from './spelen.ts';

/** Den tredje bakgrunden. Startinnehållet har bara två utan bilder. */
const KVALLSBLA = {
  id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f901', namn: 'Kvällsblå', visning: { slag: 'farg', farg: '#14213d' }, ursprung: null, filer: null,
} as const;
/** bord och bakgrund är namnen på raderna. Id:na är fasta, så att en körning till hittar scenerna. */
const EGNA = [
  { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f902', version: 1, namn: 'Studiobordet', bord: 'Casinogrön', bakgrund: 'Studio' },
  { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f903', version: 1, namn: 'Kvällssalongen', bord: 'Vinröd', bakgrund: KVALLSBLA.namn },
] as const;
/** I den ordning bolaget får dem, med versionen i en ny databas. Den sista är förvald i Nytt spel. */
export const EGNA_SCENER: readonly { sceneId: string; version: number; namn: string }[] = [STARTSCEN, ...EGNA];
/** Scenens version ur listan, så att ett prov aldrig skriver startscenens själv. En scen som inte står där får 1. */
export const egnaVersionen = (sceneId: string): number => EGNA_SCENER.find((en) => en.sceneId === sceneId)?.version ?? 1;

/** Bolagets slug. Går att köra om, och för flera bolag. */
export async function geEgnaScener({ databas, bolag: slug }: Pick<Igang, 'databas'> & { bolag: string }): Promise<void> {
  const skapadAv = ID.konton.scout;
  await laggInStartinnehallet({ databas, kontoId: skapadAv });
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, (tx) => lasStillbilderna(tx, skapadAv)));

  await medPool(databas.webb, databas.ca, async (pool) => {
    const app = provapp(URSPRUNG, pool);
    const inne = await loggaInMed(app, { namn: INLOGGNING.scout, losenord: PROVLOSENORD }, 'scout');
    const cookie = inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
    // En transaktion per scen: tiden avgör vilken som är den senaste.
    for (const { sceneId, namn } of EGNA_SCENER) {
      const tilldela = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'scen.tilldela' }, async ({ tx, aktor, begaran }) => {
        const { bolag } = await bolagBakom(tx, aktor, slug, 'scen.tilldela');
        await tilldelaScen(tx, aktor, { operatorIds: [bolag.id], sceneId, requestId: begaran });
        return svar(200, { ok: true });
      });
      const { status } = await tilldela(
        new Request(`${URSPRUNG}/prov`, { method: 'POST', headers: { origin: URSPRUNG, cookie } }), { params: Promise.resolve({}) },
      );
      if (status !== 200) throw new Error(`Scenen ${namn} gick inte att ge till bolaget (${status}).`);
    }
  });
}

/** Rutterna nås bara inne i processen. */
const URSPRUNG = 'http://localhost';

/** Låser de två scenerna med startscenens sko och slask. */
async function lasStillbilderna(tx: Tx, skapadAv: string): Promise<void> {
  await sparaBakgrund(tx, KVALLSBLA);
  const { rows: [start] } = await tx.query<{ sko: string; slask: string }>(
    'SELECT shoe_id AS sko, discard_id AS slask FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [STARTSCEN.sceneId, STARTSCEN.version],
  );
  for (const { sceneId, version, namn, ...delar } of EGNA) {
    const { rows: [val] } = await tx.query<{ bord: string; bakgrund: string }>(
      `SELECT (SELECT t.id FROM studio.table_designs t WHERE t.label = $1) AS bord,
         (SELECT b.id FROM studio.backgrounds b WHERE b.label = $2) AS bakgrund`,
      [delar.bord, delar.bakgrund],
    );
    await skapaScen(tx, { id: sceneId, namn, skapadAv });
    await frysStillbild(tx, { sceneId, version, ...val!, ...start!, stol: null, stillbild: null, skapadAv });
  }
}
