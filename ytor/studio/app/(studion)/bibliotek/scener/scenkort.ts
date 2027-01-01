// Ett kort i Dina scener: läget, vad som saknas, valen som bilden ritas ur och länken till steg 4. Ren kod.
import { lasFilsokvag } from '@scout/grund-filer/format';
import type { Scenpost, Scenutkast } from '@scout/innehall-scener/format';
import { scenlank } from '../../../../scenadress.ts';
import { studioadress } from '../../../../steg.ts';
import type { Utbud } from '../../../../utbud.ts';
import { lasValen, type Scenval, skrivValen, VALEN } from '../../../../valen.ts';

/** Ett val som inte går att använda längre, eller `filmdealer`: Film är valt utan dealer. */
export type Brist = keyof Scenval | 'filmdealer';

export type Scenkort = {
  readonly id: string;
  readonly namn: string;
  /** `ofullstandig` går före de andra. */
  readonly lage: Scenpost['lage'] | 'ofullstandig';
  readonly brister: readonly Brist[];
  readonly utkast: Scenutkast;
  /** Adressen till bilden som togs när scenen lades ut. Null när den saknas, och när scenen är ändrad sedan dess: då gäller ritningen. */
  readonly bild: string | null;
  readonly lank: string;
  /** Minst ett bolag har scenen, också när den är ofullständig. */
  readonly utlagd: boolean;
};

const STEG_4 = studioadress('/4-gra-studio');
const forvalet = (utbud: Utbud): Scenval => lasValen(new URLSearchParams(), utbud).val;

/** Steg 4 med förvalen. Utan val i adressen hade fliken öppnat den senaste scenen igen. */
export const nyScenlank = (utbud: Utbud): string => STEG_4 + scenlank(forvalet(utbud), null);

/** Samma prövning som steg 4 gör av adressen: ett val som den byter mot förvalet går inte att välja längre. */
function bristerna(utkast: Scenutkast, utbud: Utbud): readonly Brist[] {
  const { val } = lasValen(new URLSearchParams(skrivValen(utkast)), utbud);
  const borta = VALEN.filter((namn) => val[namn] !== utkast[namn]);
  return utkast.dealer === 'film' ? ['filmdealer', ...borta] : borta;
}

/** Den låsta versionens val. Den säger bara namnen på bordet och bakgrunden. Det som inte hittas i utbudet blir förvalet. */
function urLasta(last: Scenpost['last'], utbud: Utbud): Scenutkast {
  const forval = forvalet(utbud);
  if (last === null) return forval;
  return {
    ...forval,
    dealer: utbud.filmdealrar.find(({ id }) => id === last.dealer)?.id ?? (last.slag === 'film' ? 'film' : forval.dealer),
    bakgrund: utbud.bakgrunder.find(({ namn, visning }) => visning !== null && namn === last.bakgrund)?.id ?? forval.bakgrund,
    bord: utbud.bord.find(({ namn }) => namn === last.bord)?.id ?? forval.bord,
  };
}

/** Null utan lager, och för en sökväg som lagret inte kan ha gett. */
const bildadress = (sokvag: string | null, lagret: string | null): string | null =>
  lagret !== null && sokvag !== null && lasFilsokvag(sokvag) ? `${lagret}/${sokvag}` : null;

/**
 * En scen som låstes utanför studion har inget utkast. Den är hel, och är därför aldrig ofullständig. `lagret` är `film` ur
 * `lasFiler`: början på adressen till det publika lagrets filer, utan snedstreck sist.
 */
export function scenkort({ id, namn, utkast, revision, lage, last }: Scenpost, utbud: Utbud, lagret: string | null): Scenkort {
  const visas = utkast ?? urLasta(last, utbud);
  const brister = utkast === null ? [] : bristerna(utkast, utbud);
  return {
    id,
    namn,
    lage: brister.length > 0 ? 'ofullstandig' : lage,
    brister,
    utkast: visas,
    bild: lage === 'utlagd' ? bildadress(last?.bild ?? null, lagret) : null,
    lank: STEG_4 + scenlank(visas, { id, revision }),
    utlagd: lage !== 'utkast',
  };
}
