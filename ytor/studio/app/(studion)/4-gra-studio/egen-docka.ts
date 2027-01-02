// Prova egen docka, utan React: vad som räknas ut ur en docka, hur hon ställs vid bordet och vad beskedet säger. Valet, tiderna och
// avbrotten står i egen-fil.ts.
import type { Egenbesked, Egenbrist, Egenprov, Filmatt } from '@scout/innehall-dockor/format';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Docka } from '@scout/visning-scen3d';
import { VILANS_FIL } from '../3-rorelser/leden.ts';
import { lasRorelse } from './dockan.ts';
import { type Egenfil, type Fillage, type Nej, skapaEgenFil } from './egen-fil.ts';
import { type Efter, efterKlockan, type Filprov, skapaFilprov } from './filprovet.ts';

/** Så länge får vilan hämtas, i ms. */
const VILANS_TID = 4000;
/** Så högt över höften ska huvudet vara när hon står vid bordet, i meter. Annars passar rörelserna henne inte. */
const HUVUDET_OVER = 0.35;

export type Egetsvar = {
  readonly filnamn: string;
  readonly besked: Egenbesked;
  readonly saknas: readonly Egenbrist[];
  readonly matt: Filmatt | null;
  /** Som i filen, i meter. */
  readonly hojd: number | null;
  /** Varför filen inte går att öppna. Null för de andra beskeden. */
  readonly skal: Nej | null;
  /** Beskedet är `delar`, men dockan står stilla: rörelserna passar henne inte, eller finns inte på datorn. */
  readonly still: 'passar-inte' | 'finns-inte' | null;
};

/** `docka` delar kort, och är null när den egna dockan bara står där. */
export type Egenlage = Fillage<Egetsvar> & { readonly docka: Docka | null };

/** Det som sparas av filen. */
type Duglig = {
  readonly filnamn: string;
  readonly innehall: Blob;
  readonly prov: Exclude<Egenprov, { skal: unknown }>;
  readonly hojd: number | null;
  /** Null när hon inte delar, eller när rörelserna inte går att använda. Då säger `still` varför. */
  readonly vila: Bakning | null;
  readonly still: Egetsvar['still'];
};

const star = (docka: Docka): boolean => {
  const [huvud, hoft] = [docka.punkt('Head'), docka.punkt('Hips')];
  return huvud !== null && hoft !== null && huvud[1] - hoft[1] >= HUVUDET_OVER;
};

/** Den vanliga dockan kan ha ställts fram under tiden, och då nekas den här. Därför två försök. */
async function envist<T>(avbrott: AbortSignal, gor: () => Promise<T>): Promise<T> {
  try {
    return await gor();
  } catch {
    avbrott.throwIfAborted();
    return gor();
  }
}

/** `dockfiler` är början på adressen till rörelserna, och null när de inte finns på datorn. Resten är till för provet. */
export const skapaEgenDocka = (
  { dockfiler, prova = skapaFilprov(), hamta = fetch, efter = efterKlockan }: { dockfiler: string | null; prova?: Filprov; hamta?: typeof fetch; efter?: Efter },
): Egenfil<Egenlage> =>
  skapaEgenFil<Duglig, Egetsvar, Pick<Egenlage, 'docka'>>({
    efter,
    utan: { docka: null },
    async prova(fil, avbrott, inom) {
      let vila = null as Bakning | null;
      const svar = await prova(fil, avbrott, async () => {
        if (dockfiler !== null) vila = await inom(VILANS_TID, avbrott, (signal) => lasRorelse(dockfiler + VILANS_FIL, signal, hamta));
        return vila;
      });
      if ('skal' in svar) return svar.skal;
      const { prov, innehall, hojd, passar } = svar;
      if (prov.besked === 'oppnas-inte') return prov.skal;
      if (!innehall) return 'ingen-kontroll';
      return {
        filnamn: fil.name, innehall: new Blob([innehall]), prov, hojd, vila: passar ? vila : null,
        still: prov.besked !== 'delar' || passar ? null : vila ? 'passar-inte' : 'finns-inte',
      };
    },
    async stall(scen, { filnamn, prov, hojd, vila, still }, fil, avbrott, vidByte) {
      const svar: Egetsvar = { filnamn, ...prov, hojd, skal: null, still };
      if (vila) {
        const docka = await envist(avbrott, () => scen.docka({ fil, vila, avbryt: avbrott })).catch(() => null);
        if (docka && star(docka)) return { svar, mer: { docka }, stang: () => docka.stang() };
        if (docka) vidByte();
        if (avbrott.aborted) docka?.stang();
        avbrott.throwIfAborted();
      }
      // De andra beskeden säger att dockan står stilla, också när filen har egna rörelser.
      const spela = prov.besked === 'ror-sig';
      const modell = await envist(avbrott, () => scen.modell({ fil, spela, avbryt: avbrott }));
      return { svar: { ...svar, hojd: modell.hojd, still: vila ? 'passar-inte' : still }, mer: { docka: null }, stang: () => modell.stang() };
    },
    nej: (filnamn, skal, sparad) => ({ filnamn, besked: 'oppnas-inte', saknas: [], matt: sparad?.prov.matt ?? null, hojd: null, skal, still: null }),
  });
