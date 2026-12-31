// Läsningen till Nytt spel: det bolaget får välja, och det som är ifyllt från början. Ändra spel läser samma val. Sidorna ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { lasBolagetsSpel, lasTilldelade, type Tilldelning } from '@scout/grund-publicering';
import type { Bakgrundsval, Bordsval, Dealerslag, Dealerval } from '@scout/innehall-scener/format';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasBolagsval, lasScenunderlag } from '@scout/innehall-scener/lagring';
import type { Gransniva, Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { bildadress, lageradress } from '../../../../delar/lager.ts';
import type { Bolagslage } from '../../../../delar/med-bolag.ts';

/**
 * En dealer med scenen som följer med. bakgrund och bord är scenens egna, och spelnamn är scenens namn. En stillbild har ingen
 * dealer. kvar står bara på raden som ett spel har sedan förut och som inte går att välja på nytt. Med maste_bytas går spelet
 * bara att spara med en annan dealer, eller med bara ett nytt namn.
 */
export type Dealerrad = {
  scen: string; version: number; slag: Dealerslag; namn: string; spelnamn: string; bild: string | null; bakgrund: string; bord: string;
  kvar?: 'gar' | 'maste_bytas';
};
/** Ett val som spelet har men som bolaget inte kan välja på nytt. eget är dealerns egen, med id:t EGET. Orden står i texterna. */
export type Kvarval = { id: string; slag: 'eget' | 'nu' };
/** ejKlara är namnen på de dealers som inte går att lägga ut än. kvar finns bara i Ändra spel, och står först i raderna. */
export type Valen = {
  dealers: readonly Dealerrad[]; ejKlara: readonly string[]; bakgrunder: readonly Bakgrundsval[]; bord: readonly Bordsval[];
  kvar?: { bakgrunder: readonly Kvarval[]; bord: readonly Kvarval[] };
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

/** Det bolaget får välja nu. klara är dealrarna i samma ordning som raderna. tilldelade har också de återkallade. */
export async function lasValen(
  { tx, aktor, bolag }: Bolagslage,
): Promise<{ valen: Valen; klara: readonly Dealerval[]; tilldelade: readonly Tilldelning[] }> {
  const { dealers: alla, bakgrunder, bord } = await lasBolagsval(tx, bolag.id, lageradress);
  const tilldelade = await lasTilldelade(tx, aktor, bolag.id);
  const spelnamn = new Map(tilldelade.map(({ sceneId, namn }) => [sceneId, namn]));

  const klara: Dealerval[] = [];
  const ejKlara: string[] = [];
  for (const dealer of alla) {
    const { godkand } = await scenprovet(tx, dealer.sceneId, dealer.version, null);
    if (godkand) klara.push(dealer);
    else ejKlara.push(dealer.namn);
  }
  return {
    valen: {
      dealers: klara.map(({ sceneId: scen, version, slag, namn, bild, forval }) => (
        { scen, version, slag, namn, spelnamn: spelnamn.get(scen) ?? namn, bild: bildadress(bild), ...forval })),
      ejKlara,
      bakgrunder: bakgrunder.map((en) => ({ ...en, bild: bildadress(en.bild) })),
      bord: bord.map((ett) => ({ ...ett, bild: bildadress(ett.bild) })),
    },
    klara,
    tilldelade,
  };
}

export async function lasNyttSpelsidan(p: Bolagslage): Promise<NyttSpelsidan> {
  const { tx, aktor, bolag } = p;
  const { valen, klara, tilldelade } = await lasValen(p);
  // Den senaste scenen som bolaget har kvar och vars dealer går att välja.
  const senast = tilldelade.filter(({ aterkallad }) => aterkallad === null)
    .flatMap(({ sceneId }) => klara.find(({ scener }) => scener.includes(sceneId)) ?? []).at(-1);
  const publicerade = (await lasBolagetsSpel(tx, aktor, bolag.id)).flatMap(({ publicerat }) => publicerat ?? []);
  const sprak = publicerade.toSorted((a, b) => b.vid.getTime() - a.vid.getTime())[0]?.sprak ?? 'sv';
  return {
    bolag,
    harFlera: (await minaBolag(tx, aktor)).length > 1,
    valen,
    forval: senast ? { scen: senast.sceneId, sprak, grans: 'prive' } : null,
  };
}
