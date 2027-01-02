// Prova eget bord, utan React: hur det ställs i scenen och vad beskedet säger. Valet, tiderna och avbrotten står i egen-fil.ts, och
// mätningen görs av bordsarbetaren.ts. Korten ligger där de alltid ligger: det är bordet som ställs efter dem.
import type { Bordsprov } from '@scout/innehall-bord/kontroll';
import type { Bordsstallning } from '@scout/visning-scen3d/bordsmatning';
import { type Egenfil, type Fillage, type Nej, skapaEgenFil } from './egen-fil.ts';
import { type Bordsfilprov, type Efter, efterKlockan, skapaBordsfilprov } from './filprovet.ts';

export type Bordssvar = {
  readonly filnamn: string;
  readonly besked: 'passar' | 'korten-fel' | 'oppnas-inte';
  /** Varför korten hamnar fel, med måtten ur filen. Null när filen inte går att öppna. */
  readonly prov: Bordsprov | null;
  /** Bordet är flyttat eller ändrat i storlek i bilden, så att det syns. */
  readonly flyttat: boolean;
  /** Färgerna i valet av bord gäller också det här. */
  readonly fargas: boolean;
  readonly skal: Nej | null;
};
export type Bordslage = Fillage<Bordssvar>;

/** Det som sparas av filen. Mätningen gäller också i nästa scen. */
type Duglig = { readonly filnamn: string; readonly innehall: Blob; readonly stallning: Bordsstallning };

/** `val` är till för provet. */
export const skapaEgetBord = ({ prova = skapaBordsfilprov(), efter = efterKlockan }: { prova?: Bordsfilprov; efter?: Efter } = {}): Egenfil<Bordslage> =>
  skapaEgenFil<Duglig, Bordssvar, object>({
    efter,
    utan: {},
    async prova(fil, avbrott) {
      const svar = await prova(fil, avbrott);
      return 'skal' in svar ? svar.skal : { filnamn: fil.name, innehall: new Blob([svar.innehall]), stallning: svar.stallning };
    },
    async stall(scen, { filnamn, stallning: { prov, plats, flyttat } }, fil, avbrott) {
      const bordet = await scen.egetBord({ fil, plats, avbryt: avbrott });
      const svar: Bordssvar = { filnamn, besked: prov.brister.length === 0 ? 'passar' : 'korten-fel', prov, flyttat, fargas: bordet.fargas, skal: null };
      return { svar, mer: {}, stang: () => bordet.stang() };
    },
    nej: (filnamn, skal) => ({ filnamn, besked: 'oppnas-inte', prov: null, flyttat: false, fargas: false, skal }),
  });
