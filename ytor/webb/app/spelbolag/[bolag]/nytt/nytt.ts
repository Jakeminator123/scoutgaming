// Läsningen till Nytt spel: det bolaget får välja, och det som är ifyllt från början. Ändra spel läser samma val. Sidorna ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { lasBolagetsSpel, lasTilldelade, type Tilldelning } from '@scout/grund-publicering';
import type { Bakgrundsval, Bordsval, Dealerscen, Dealerslag, Dealerval, Scenval } from '@scout/innehall-scener/format';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasBolagsval, lasScenunderlag, lasScenval } from '@scout/innehall-scener/lagring';
import type { Gransniva, Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { bildadress, lageradress } from '../../../../delar/lager.ts';
import type { Bolagslage } from '../../../../delar/med-bolag.ts';

/**
 * En dealer med scenen som följer med. bakgrund och bord är scenens egna, och spelnamn är scenens namn. En stillbild har ingen
 * dealer. bild är adressen till bilden av just den scenen och versionen. kvar står bara på raden som ett spel har sedan förut och som inte går att välja på nytt. Med maste_bytas går spelet
 * bara att spara med en annan dealer, eller med bara ett nytt namn.
 */
export type Dealerrad = {
  scen: string; version: number; slag: Dealerslag; namn: string; spelnamn: string; bild: string | null; bakgrund: string; bord: string;
  kvar?: 'gar' | 'maste_bytas';
};
/** Ett val som inte står bland bolagets: spelets eget, eller dealerns egen, med id:t EGET. Orden står i texterna. */
export type Kvarval = { id: string; slag: 'eget' | 'nu' };
/**
 * ejKlara är namnen på de dealers som inte går att lägga ut än. kvar finns bara i Ändra spel, och står först i raderna. sparat är
 * också bara där: bakgrunden och bordet som bolaget en gång valde, och null när spelet följer scenen.
 *
 * bytt finns bara i Ändra spel, och bara när dealerns bord visas för att bolagets eget har en annan form. scen är spelets, och form
 * är formen på scenens bord. Då är sparat.bord dealerns bord: så betyder det med sitt namn ett nytt val, och Dealerns egen inget.
 */
export type Valen = {
  dealers: readonly Dealerrad[]; ejKlara: readonly string[]; bakgrunder: readonly Bakgrundsval[]; bord: readonly Bordsval[];
  kvar?: { bakgrunder: readonly Kvarval[]; bord: readonly Kvarval[] };
  sparat?: { bakgrund: string | null; bord: string | null };
  bytt?: { scen: string; form: string };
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

/**
 * Raderna att välja bland. En dealer med flera scener får den första som godkand säger ja till, och är inte klar bara när ingen
 * går. Raderna har ingen bild än: lasValen hämtar den när scenen är vald. klara är dealrarna i samma ordning som raderna, med scenen som raden har. spelnamn är scenernas namn.
 */
export async function provaDealrarna(
  alla: readonly Dealerval[], spelnamn: ReadonlyMap<string, string>, godkand: (scen: Dealerscen) => Promise<boolean>,
): Promise<{ rader: Dealerrad[]; klara: Dealerval[]; ejKlara: string[] }> {
  const klara: Dealerval[] = [];
  const ejKlara: string[] = [];
  for (const dealer of alla) {
    let vald: Dealerscen | undefined;
    for (const scen of dealer.perScen) {
      if (!(await godkand(scen))) continue;
      vald = scen;
      break;
    }
    if (vald) klara.push({ ...dealer, ...vald });
    else ejKlara.push(dealer.namn);
  }
  const rader = klara.map(({ sceneId: scen, version, slag, namn, forval }) => (
    { scen, version, slag, namn, spelnamn: spelnamn.get(scen) ?? namn, bild: null, ...forval }));
  return { rader, klara, ejKlara };
}

/** Bilden av varje scen, när den är tagen av just den versionen. En annan scen med samma dealer har ett annat rum, så dess bild duger inte. */
export function scenbilden(scener: readonly Pick<Scenval, 'sceneId' | 'version' | 'stillbild'>[], { scen, version }: Pick<Dealerrad, 'scen' | 'version'>): string | null {
  return bildadress(scener.find((en) => en.sceneId === scen && en.version === version)?.stillbild ?? null);
}

/** Det bolaget får välja nu. klara är som i provaDealrarna. tilldelade har också de återkallade. */
export async function lasValen(
  { tx, aktor, bolag }: Bolagslage,
): Promise<{ valen: Valen; klara: readonly Dealerval[]; tilldelade: readonly Tilldelning[] }> {
  const { dealers: alla, bakgrunder, bord } = await lasBolagsval(tx, bolag.id, lageradress);
  const tilldelade = await lasTilldelade(tx, aktor, bolag.id);
  const spelnamn = new Map(tilldelade.map(({ sceneId, namn }) => [sceneId, namn]));

  const { rader, klara, ejKlara } = await provaDealrarna(
    alla, spelnamn, async ({ sceneId, version }) => (await scenprovet(tx, sceneId, version, null)).godkand);
  const scener = await lasScenval(tx, rader.map(({ scen }) => scen), lageradress);
  return {
    valen: {
      dealers: rader.map((rad) => ({ ...rad, bild: scenbilden(scener, rad) })),
      ejKlara,
      bakgrunder: bakgrunder.map((en) => ({ ...en, bild: bildadress(en.bild) })),
      // Bordets bild är en hel scen med dealer och rum. Filten säger bättre vilket bord det är.
      bord: bord.map((ett) => ({ ...ett, bild: null })),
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
