// Läsningen till Nytt spel: det bolaget får välja, och det som är ifyllt från början. Sidan ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { lasBolagetsSpel, lasTilldelade } from '@scout/grund-publicering';
import type { Bakgrundsval, Bordsval, Dealerslag } from '@scout/innehall-scener/format';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasBolagsval, lasScenunderlag } from '@scout/innehall-scener/lagring';
import type { Gransniva, Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { bildadress, lageradress } from '../../../../delar/lager.ts';
import type { Bolagslage } from '../../../../delar/med-bolag.ts';

/** En dealer med scenen som följer med. bakgrund och bord är scenens egna, och spelnamn är scenens namn. En stillbild har ingen dealer. */
export type Dealerrad = {
  scen: string; version: number; slag: Dealerslag; namn: string; spelnamn: string; bild: string | null; bakgrund: string; bord: string;
};
/** ejKlara är namnen på de dealers som inte går att lägga ut än. */
export type Valen = {
  dealers: readonly Dealerrad[]; ejKlara: readonly string[]; bakgrunder: readonly Bakgrundsval[]; bord: readonly Bordsval[];
};
export type Forval = { scen: string; sprak: Sprak; grans: Gransniva };
/** forval är null när det inte finns någon dealer att välja. */
export type NyttSpelsidan = { bolag: Bolag; harFlera: boolean; valen: Valen; forval: Forval | null };

/** Det som dockan måste kunna, och tiderna som spelet får. */
const KRAV = {
  handlingar: Object.entries(HANDLINGAR).filter(([, { kravs }]) => kravs).map(([handling]) => handling),
  tider: speltider(),
};

/** Får scenen läggas ut? Sidan och publiceringen frågar här, så att de aldrig svarar olika. bord null är scenens eget. */
export const scenprovet = async (tx: Tx, scen: string, version: number, bord: string | null) =>
  provaScen(await lasScenunderlag(tx, scen, version, bord), KRAV);

export async function lasNyttSpelsidan({ tx, aktor, bolag }: Bolagslage): Promise<NyttSpelsidan> {
  const { dealers: alla, bakgrunder, bord } = await lasBolagsval(tx, bolag.id, lageradress);
  const tilldelade = (await lasTilldelade(tx, aktor, bolag.id)).filter(({ aterkallad }) => aterkallad === null);
  const spelnamn = new Map(tilldelade.map(({ sceneId, namn }) => [sceneId, namn]));

  const klara: typeof alla[number][] = [];
  const ejKlara: string[] = [];
  for (const dealer of alla) {
    const { godkand } = await scenprovet(tx, dealer.sceneId, dealer.version, null);
    if (godkand) klara.push(dealer);
    else ejKlara.push(dealer.namn);
  }
  // Den senaste scenen vars dealer går att välja.
  const senast = tilldelade.flatMap(({ sceneId }) => klara.find(({ scener }) => scener.includes(sceneId)) ?? []).at(-1);
  const publicerade = (await lasBolagetsSpel(tx, aktor, bolag.id)).flatMap(({ publicerat }) => publicerat ?? []);
  const sprak = publicerade.toSorted((a, b) => b.vid.getTime() - a.vid.getTime())[0]?.sprak ?? 'sv';

  return {
    bolag,
    harFlera: (await minaBolag(tx, aktor)).length > 1,
    valen: {
      dealers: klara.map(({ sceneId: scen, version, slag, namn, bild, forval }) => (
        { scen, version, slag, namn, spelnamn: spelnamn.get(scen) ?? namn, bild: bildadress(bild), ...forval })),
      ejKlara,
      bakgrunder: bakgrunder.map((en) => ({ ...en, bild: bildadress(en.bild) })),
      bord: bord.map((ett) => ({ ...ett, bild: bildadress(ett.bild) })),
    },
    forval: senast ? { scen: senast.sceneId, sprak, grans: 'prive' } : null,
  };
}
