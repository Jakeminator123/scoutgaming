// Läsningen till Ändra spel: spelets egna val, bolagets val, och det som spelet har kvar fast det inte går att välja på nytt.
// Sidan ritar bara. Skrivningen står i publicera.ts.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import { lasBolagetsSpel } from '@scout/grund-publicering';
import type { Dealerval } from '@scout/innehall-scener/format';
import { lasScenval } from '@scout/innehall-scener/lagring';
import type { Gransniva } from '@scout/spel-blackjack/kontrakt/granser';
import { lageradress } from '../../../../../delar/lager.ts';
import type { Bolagslage } from '../../../../../delar/med-bolag.ts';
import { type Lagesord, spellage } from '../../../../../delar/spellage.ts';
import { EGET } from '../../../bolagsval.ts';
import type { Publicerat } from '../../../publicera.ts';
import type { Spelval } from '../../../spelval.ts';
import { type Dealerrad, type Kvarval, lasValen, scenbilden, scenprovet, type Valen } from '../../nytt/nytt.ts';

/** nu är valen som spelet har. revision skickas med ändringen, så att en gammal sida aldrig skriver över en nyare. */
export type Speletssida = {
  bolag: Bolag;
  harFlera: boolean;
  spel: { adress: string; namn: string; revision: number; lage: Lagesord };
  valen: Valen;
  nu: Spelval;
};

/** null för ett okänt spel, ett borttaget, ett annat bolags och ett som aldrig har lagts ut. Sidan svarar 404. */
export async function lasSpeletssida(p: Bolagslage): Promise<Speletssida | null> {
  const { tx, aktor, bolag, delar } = p;
  const spel = (await lasBolagetsSpel(tx, aktor, bolag.id)).find(({ adress }) => adress === delar.spel);
  if (!spel?.publicerat) return null;
  const { publicerat } = spel;

  const { valen, dealern } = await lasDealrarna(p, publicerat);
  const { backgroundId, tableDesignId } = publicerat;
  const eget = dealern.bakgrund === EGET;
  // Bolagets bord är sparat, och dealerns visas. Formen är den hos versionen som sparas.
  const bytt = publicerat.ownTableDesignId === null
    ? null
    : { scen: dealern.scen, form: (await scenprovet(tx, dealern.scen, dealern.version, null)).bordsform };
  return {
    bolag,
    harFlera: (await minaBolag(tx, aktor)).length > 1,
    spel: { adress: spel.adress, namn: spel.namn, revision: spel.revision, lage: spellage(spel) },
    valen: {
      ...valen,
      // Spelet har redan ett namn, så dealern föreslår inget.
      dealers: valen.dealers.map((rad) => ({ ...rad, spelnamn: '' })),
      kvar: {
        bakgrunder: kvarvalen(eget, backgroundId, valen.bakgrunder.some(({ id }) => id === backgroundId)),
        bord: kvarvalen(eget, tableDesignId, valen.bord.some(({ bord }) => bord.id === tableDesignId)),
      },
      sparat: { bakgrund: backgroundId, bord: bytt && dealern.bord !== EGET ? dealern.bord : tableDesignId },
      ...(bytt && { bytt }),
    },
    nu: {
      scen: dealern.scen,
      bakgrund: backgroundId ?? dealern.bakgrund,
      bord: bytt ? EGET : tableDesignId ?? dealern.bord,
      namn: spel.namn,
      sprak: publicerat.sprak,
      // Skrivs bara av provaRegler. En nivå som inte finns längre är inte vald i formuläret, och rutten nekar den.
      grans: publicerat.granser.forval as Gransniva,
    },
  };
}

type Dealrarna = { valen: Valen; dealern: Dealerrad };

/**
 * En rad för en scen som inte har någon bland valen. Dealern kan stå där med en annan av bolagets scener, och då byter raden scen.
 * Annars läggs en rad först. Sidan vet inte vilken bakgrund och vilket bord som är scenens egna. gar: scenen klarar prövningen.
 * bild är scenens egen, för den andra scenens bild visar ett annat rum.
 */
export function medSpeletsRad(
  { valen, klara }: { valen: Valen; klara: readonly Pick<Dealerval, 'scener'>[] },
  { gar, slag, namn, ...scenen }: Pick<Dealerrad, 'scen' | 'version' | 'slag' | 'namn'> & { gar: boolean; bild?: string | null },
): Dealrarna {
  const egna = { ...scenen, bakgrund: EGET, bord: EGET };
  const plats = klara.findIndex(({ scener }) => scener.includes(scenen.scen));
  const rad = valen.dealers[plats];
  if (rad && gar) {
    const dealern = { ...rad, ...egna };
    return { valen: { ...valen, dealers: valen.dealers.with(plats, dealern) }, dealern };
  }
  const dealern: Dealerrad = { bild: null, ...egna, slag, namn, spelnamn: '', kvar: gar ? 'gar' : 'maste_bytas' };
  return { valen: { ...valen, dealers: [dealern, ...valen.dealers] }, dealern };
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Bolagets val, och raden för scenen som spelet visar. */
async function lasDealrarna(p: Bolagslage, { sceneId: scen, sceneVersion: version }: Publicerat): Promise<Dealrarna> {
  const val = await lasValen(p);
  const dealern = val.valen.dealers.find((rad) => rad.scen === scen);
  if (dealern) return { valen: val.valen, dealern };
  const { godkand, rattighet, dealer: slag } = await scenprovet(p.tx, scen, version, null);
  const namn = val.tilldelade.find(({ sceneId }) => sceneId === scen)?.namn ?? '';
  const gar = godkand && rattighet !== 'blocked';
  const bild = gar ? scenbilden(await lasScenval(p.tx, [scen], lageradress), { scen, version }) : null;
  return medSpeletsRad(val, { scen, version, slag, namn, gar, bild });
}

/** Spelets eget val när det inte står bland bolagets, och dealerns egen när raden inte säger vilken det är. */
const kvarvalen = (eget: boolean, id: string | null, finns: boolean): readonly Kvarval[] => [
  ...(id === null || finns ? [] : [{ id, slag: 'nu' } as const]),
  ...(eget ? [{ id: EGET, slag: 'eget' } as const] : []),
];
