// Lägg till en scen i bolagets lista, tills studions Lägg ut gör det (etapp 6, 6.1-3). Då tas den här filen bort, med sin import
// och sin rad i page.tsx. Därför läser den själv, och orden står här. Bara meningen om rättigheterna delas med Scener.
import { type Bolag, kravBehorighet, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import type { Scenval } from '@scout/innehall-scener/format';
import { lasAllaScener } from '@scout/innehall-scener/lagring';
import { Kort, Listrad, Sektion } from '@scout/visning-utseende';
import { lasKalla } from '../../../../delar/las.ts';
import { bolaget } from '../../../../texter/chef/bolag.ts';
import { lasScener } from '../bolaget.ts';
import { Scenknapp } from './scenknapp.tsx';

const ord = {
  rubrik: 'Lägg till en scen',
  rad: 'Bolaget kan använda scenen så fort du har lagt till den.',
  knapp: 'Lägg till',
  inga: 'Det finns inga fler scener att lägga till.',
  olast: 'Kunde inte läsas',
} as const;

/** Bara för ett bolag som är öppet: i ett avstängt går inget att ändra. */
export async function LaggTill({ aktor, bolag }: { aktor: ScoutAktor; bolag: Bolag }) {
  const kvar = await lasKalla('Scenerna att lägga till', (tx) => lasKvar(tx, aktor, bolag.id));
  return (
    <Sektion rubrik={ord.rubrik} rad={ord.rad}>
      {kvar === null || kvar.length === 0 ? (
        <Kort>{kvar === null ? ord.olast : ord.inga}</Kort>
      ) : (
        <ul aria-label={ord.rubrik} className="grid gap-3">
          {kvar.map(({ sceneId, namn, rattighet }) => (
            <Listrad
              key={sceneId}
              rubrik={namn}
              rad={bolaget.scener.rattighet[rattighet]}
              atgarder={rattighet === 'blocked' ? null : <Scenknapp bolag={bolag.slug} scen={{ id: sceneId, namn }} far knapp={ord.knapp} />}
            />
          ))}
        </ul>
      )}
    </Sektion>
  );
}

/** Alla aktiva scener som bolaget inte har. Transaktionen är ny, så rätten prövas igen. Ingen bild: filernas värd är inte inställd. */
async function lasKvar(tx: Tx, aktor: ScoutAktor, bolagId: string): Promise<readonly Scenval[]> {
  await kravBehorighet(tx, aktor, bolagId, 'scen.tilldela');
  const har = new Set((await lasScener(tx, aktor, bolagId)).map(({ id }) => id));
  return (await lasAllaScener(tx, () => null)).filter(({ sceneId }) => !har.has(sceneId));
}
