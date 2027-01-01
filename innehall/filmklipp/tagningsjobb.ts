// Jobbet som läser en uppladdad film till en tagning: uppgiften, målet, och vad filmen måste klara. Ren kod: webbläsaren prövar
// filmen före uppladdningen, rutten köar jobbet och dealerworkern prövar om. Jobbets prövning är den som gäller.
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Filmfakta } from './filmfil.ts';

export type Tagningsjobb = {
  /** Dealerns id. */
  readonly dealer: string;
  /** Filmens id i filregistret. */
  readonly fil: string;
  /** Om kort syns i filmen. */
  readonly kort: boolean;
  /** Om filmen är gjord med AI. Gäller bara en dealer utan person. */
  readonly genererad: boolean;
  /** Det som dealern gör, i ordning: avtryck ur rörelselistan. Tom när ägaren inte har valt något. */
  readonly foljd: readonly string[];
};

export const LANGSTA_FOLJD = 40;
export const FLEST_SEKUNDER = 600;
export const SNABBAST = 60;
/** Mätningen av det gröna har plats för fyra gånger så många rader som kolumner, se tagning.ts. */
const HOGST_MOT_BREDDEN = 4;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const AVTRYCK = /^[0-9a-f]{64}$/;
const ar = (form: RegExp, v: unknown): v is string => typeof v === 'string' && form.test(v);

/** Uppgiften ur jobbets payload, eller null. Ett fält för mycket är också fel, så att inget annat följer med i kön. */
export function lasTagningsjobb(payload: unknown): Tagningsjobb | null {
  if (!arPost(payload)) return null;
  const { dealer, fil, kort, genererad, foljd, ...resten } = payload;
  if (Object.keys(resten).length > 0 || !ar(UUID, dealer) || !ar(UUID, fil)) return null;
  if (typeof kort !== 'boolean' || typeof genererad !== 'boolean') return null;
  // Array.from fyller hål i listan med undefined, så att de också prövas.
  if (!Array.isArray(foljd) || foljd.length > LANGSTA_FOLJD || !Array.from<unknown>(foljd).every((avtryck) => ar(AVTRYCK, avtryck))) return null;
  return { dealer, fil, kort, genererad, foljd: foljd as readonly string[] };
}

/** Jobbets mål i kön. Dealern står först, så att raderingen av en person hittar jobbet, och samma film ger ett enda jobb åt gången. */
export const tagningsmal = ({ dealer, fil }: Pick<Tagningsjobb, 'dealer' | 'fil'>): string => `dealer/${dealer}/fil/${fil}`;

/** Takten som sparas: den närmaste hela. 29,97 blir 30, och varje ruta är kvar. */
export const helTakt = (bilderPerSekund: number): number => Math.round(bilderPerSekund);

/** En mening som får visas, eller null när filmen duger. Samma prövning i webbläsaren och i jobbet. */
export function provaTagningsfilm({ bredd, hojd, rutor, bilderPerSekund, jamnTakt }: Filmfakta): string | null {
  const takt = helTakt(bilderPerSekund);
  if (!(bredd >= 1 && hojd >= 1)) return 'Filen har ingen bild.';
  if (hojd > HOGST_MOT_BREDDEN * bredd) return 'Filmen är för smal. Den får vara högst fyra gånger så hög som den är bred.';
  if (!(rutor >= 2)) return 'Filmen har bara en bild. Välj en film där något händer.';
  if (!jamnTakt) return 'Filmen har ojämn takt. Exportera den med fast takt, till exempel 30 bilder per sekund, och välj den igen.';
  if (!(takt >= 1)) return 'Filmen har för få bilder per sekund. Exportera den med minst en bild per sekund.';
  if (takt > SNABBAST) return `Filmen har för många bilder per sekund. Exportera den med högst ${SNABBAST}.`;
  if (rutor > FLEST_SEKUNDER * takt) return `Filmen är för lång. Den får vara högst ${FLEST_SEKUNDER / 60} minuter.`;
  return null;
}
