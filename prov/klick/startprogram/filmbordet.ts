// Filmbordet på den egna datorn: Provbolagets spelbord där dealern är på film, vid Dealerbordets bord. Startinnehållets Filmscen
// har ett bord utan 3D-fil och hade blivit platt, så här låses en egen filmscen, genom samma dörrar som studion och sidorna.
//
// Två saker går runt reglerna, och bara här, i den databas som startprogrammet självt har startat och som försvinner med det:
// 1. Filmdealerns status sätts till ready med SQL. Ingen dörr gör det än, och publiceringen nekar ett utkast.
// 2. Scenprovet godtas när den enda bristen är att en filmad dealer inte går att lägga ut än. provaScen säger så till varje filmscen,
//    för den prövar inte vilka klipp som finns. Varje annan brist stoppar utläggningen.
// Överallt annars nekas scenen som förut. När provaScen och innehall/dockor klarar en filmdealer tas båda bort.
import { transaktion, type Tx } from '@scout/grund-databas';
import type { Scenprov } from '@scout/grund-publicering';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { frysFilm, lasScenunderlag, skapaScen } from '@scout/innehall-scener/lagring';
import { ID } from '@scout/prov-fixtur';
import { BORD_ID, KRAV, laggUtMedScenen, lasDelarna } from './dealerbordet.ts';
import { medPool } from './konton.ts';
import type { Igang } from './spelen.ts';

export const FILMBORDET = { namn: 'Filmbordet', adress: 'filmbordet' } as const;
/** Namnet som startinnehållet ger den filmade dockan. */
export const DEN_FILMADE_DOCKAN = 'Standarddealern på film';

const SCEN = { sceneId: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f915', version: 1, namn: 'Filmbordet' } as const;
/** Ordagrant som i provaScen. Ändras meningen stannar starten, och då ska det här läsas om. */
const GAR_INTE_AN = 'En scen med en filmad dealer går inte att lägga ut än.';

/**
 * `dealern` är namnet på vilken filmdealer som helst med en godkänd version. Scenen får den senaste, och schemat som den är gjord
 * för. Körs en gång per databas, efter laggUtDealerbordet, som lägger in bordet.
 */
export async function laggUtFilmbordet(igang: Igang, dealern: string): Promise<void> {
  const { databas } = igang;
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, (tx) => lasFilmscenen(tx, dealern)));
  await laggUtMedScenen(igang, { ...FILMBORDET, sceneId: SCEN.sceneId, scenprovet });
}

async function lasFilmscenen(tx: Tx, dealern: string): Promise<void> {
  const { rows: [film] } = await tx.query<{ id: string; version: number; schema: string; schemaversion: number }>(
    `SELECT d.id, v.version, v.schedule_id AS schema, v.schedule_version AS schemaversion
     FROM studio.dealers d JOIN studio.film_dealer_versions v ON v.dealer_id = d.id
     WHERE d.label = $1 AND d.kind = 'film' AND v.review = 'approved' ORDER BY v.version DESC LIMIT 1`, [dealern],
  );
  if (!film) throw new Error('Filmbordet har ingen filmdealer med godkända klipp att visa.');
  await tx.query("UPDATE studio.dealers SET status = 'ready' WHERE id = $1 AND status = 'draft'", [film.id]);
  const { sceneId, version, namn } = SCEN, skapadAv = ID.konton.scout;
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  await frysFilm(tx, {
    sceneId, version, bord: BORD_ID, ...(await lasDelarna(tx)), stol: null, stillbild: null, skapadAv,
    filmdealer: { id: film.id, version: film.version }, schema: { id: film.schema, version: film.schemaversion },
  });
}

async function scenprovet(tx: Tx): Promise<Scenprov> {
  const { brister, ...prov } = provaScen(await lasScenunderlag(tx, SCEN.sceneId, SCEN.version, null), KRAV);
  const andra = brister.filter((brist) => brist !== GAR_INTE_AN);
  if (andra.length > 0) throw new Error(`Filmbordet gick inte att lägga ut. ${andra.join(' ')}`);
  return { ...prov, godkand: true };
}
