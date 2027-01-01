// Hopsättningen av Lägg ut. Det enda stället som når både scenens versioner och bolagens spel.
//
// Allt sker i ruttens transaktion, i den här ordningen: bolagens lås, personens och dealerns, scenens rad och versionen, provet,
// spelen som följer med, tilldelningen, Scouts spel och journalen. Kontots lås kommer efter dealerns, så spelen läses inte förrän
// då. Ett nej från rutten rullar tillbaka allt.
import { skrivJournal } from '@scout/grund-bolag';
import { transaktion, type Tx } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton';
import { lasSpelMedScen, type SpelMedScen } from '@scout/grund-publicering';
import { pool } from '../miljo.ts';
import type { Bolagsrad, Forkontrollsvar, Kvittosvar, Laggutfraga } from '../scenrutter.ts';
import { type Frysning, frysScenen } from './frys.ts';
import { laggPaSpelen, lasBolagsraderna, lasDeValda, lasFoljder } from './spelen.ts';

type Krock = Extract<Frysning, { utfall: 'krock' }>;
type Brister = Extract<Frysning, { utfall: 'brister' }>;

// Förarbetet: läses utan lås, före transaktionen -------------------------------------------------------------------------

export type Underlag = { readonly spelen: readonly SpelMedScen[]; readonly bolag: Bolagsrad[] };
/** Spelen som visar scenen, och bolagen så som steg 5 visar dem. En okänd scen ger saknas. */
export const lasUnderlaget = (aktor: ScoutAktor, sceneId: string): Promise<Underlag> =>
  transaktion(pool(), async (tx) => {
    const spelen = await lasSpelMedScen(tx, aktor, sceneId);
    return { spelen, bolag: await lasBolagsraderna(tx, aktor, sceneId, spelen) };
  }, { lage: 'las' });

// Rutterna ---------------------------------------------------------------------------------------------------------------

/**
 * Det som Lägg ut hade svarat, utan att något är skrivet: samma kod låser scenen, och sparpunkten tar tillbaka den. Bristerna
 * före trycket är då de som trycket ger.
 */
export async function forkontrollera(
  tx: Tx, aktor: ScoutAktor, { sceneId, revision, underlag, nu }: { sceneId: string; revision: number; underlag: Underlag; nu: Date },
): Promise<Krock | { readonly utfall: 'klar'; readonly svaret: Forkontrollsvar }> {
  await tx.query('SAVEPOINT forkontroll');
  const fryst = await frysScenen(tx, { sceneId, revision, kontoId: aktor.kontoId, nu });
  await tx.query('ROLLBACK TO SAVEPOINT forkontroll');
  if (fryst.utfall === 'krock') return fryst;
  const { scen, andrad, nyttNamn, anmarkningar, scenprov } = fryst;
  const brister = fryst.utfall === 'brister' ? [...fryst.brister] : [];
  const spel = await lasFoljder(tx, underlag.spelen, scenprov);
  return { utfall: 'klar', svaret: { scen, brister, anmarkningar: [...anmarkningar], andrad, nyttNamn, bolag: underlag.bolag, spel } };
}

/**
 * Ett tryck på Lägg ut. Samma tryck en gång till ger samma kvitto eller ett nej, och skriver inget. Vid en krock och vid brister ska
 * rutten svara nej, så att allt rullas tillbaka. Kvittots bolag är alla som har scenen efter trycket: de övrigas lås är inte tagna, så
 * de kommer ur `underlag`.
 */
export async function laggUt(
  tx: Tx, aktor: ScoutAktor, { sceneId, fraga, underlag, nu }: { sceneId: string; fraga: Laggutfraga; underlag: Underlag; nu: Date },
): Promise<Krock | Brister | { readonly utfall: 'klar'; readonly kvitto: Kvittosvar }> {
  const { nyckel, revision, aterkallade } = fraga;
  const medSpel = underlag.spelen.map(({ bolag }) => bolag.id);
  const valda = await lasDeValda(tx, fraga.bolag, medSpel);
  const fryst = await frysScenen(tx, { sceneId, revision, kontoId: aktor.kontoId, nu });
  if (fryst.utfall !== 'klar') return fryst;

  const { scen: { namn }, scenprov, dealerId, andrad, nyttNamn } = fryst;
  const { spel, scoutspel, nytt, upprepad } = await laggPaSpelen(tx, aktor, { scenprov, namn, valda, aterkallade, nyckel });
  const { sceneVersion: version } = scenprov;
  if (andrad || nyttNamn || nytt) {
    // Raderna för bolagen och spelen skrivs av publiceringen. antal är spelen som bytte, och Scouts nya. Namnet står aldrig här.
    await skrivJournal(tx, {
      operatorId: null, aktor, handling: 'scene.released', slag: 'scene', id: sceneId, fore: null, efter: null,
      detalj: { dealerId, version, antal: spel.length + (scoutspel === null ? 0 : 1) }, requestId: nyckel,
    });
  }
  const bolag = underlag.bolag.filter(({ id, lage }) => lage === 'har' || fraga.bolag.includes(id)).map((ett) => ett.namn);
  return { utfall: 'klar', kvitto: { namn, utlaggning: version, ny: andrad || upprepad, bolag, spel, scoutspel } };
}
