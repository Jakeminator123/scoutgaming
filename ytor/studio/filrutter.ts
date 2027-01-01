// Kontraktet mellan rutterna för filer och webbläsaren. Ren kod: den läser bara grund/filer/format, och servern prövar samma tabell.
import { STORSTA_FIL } from '@scout/grund-filer/format';

export type Uppladdningsslag = 'dockor' | 'rorelser' | 'filmklipp' | 'personer' | 'bevis';

/** 250 MB. Webbläsaren räknar avtrycket på hela filen i minnet. */
const HOGST = Math.min(250 * 1024 * 1024, STORSTA_FIL);

const rad = (...typer: readonly string[]): { typer: readonly string[]; hogst: number } => Object.freeze({ typer: Object.freeze(typer), hogst: HOGST });

/** Bilden, filmen eller dokumentet av en verklig person. Slaget kräver alltid en person. */
const PERSONFIL = rad('image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf');

/** Det som går att ladda upp: filtyperna och flest byte per slag. Allt annat nekas. Ett nytt slag är en rad här. */
export const TILLATNA: Readonly<Record<Uppladdningsslag, { typer: readonly string[]; hogst: number }>> = Object.freeze({
  dockor: rad('model/gltf-binary'),
  rorelser: rad('model/gltf-binary'),
  filmklipp: rad('video/mp4', 'video/webm', 'video/quicktime'),
  personer: PERSONFIL,
  // Beviset för personens ja, den enda filen som tas emot före det. Den sparas med slaget personer.
  bevis: PERSONFIL,
});

/** Kroppen till POST /studio/api/filer/tillstand. Exakt de här fälten. person är personens id, eller null när ingen verklig person syns. */
export type Tillstandsfraga = { slag: Uppladdningsslag; person: string | null; sha256: string; bytes: number; typ: string };

/** Filen skickas med PUT till adress, med precis huvudena i huvuden. Adressen gäller bara den filen, till gallerTill (ISO). */
export type Tillstandssvar = { id: string; adress: string; huvuden: Readonly<Record<string, string>>; gallerTill: string };

/**
 * Kroppen till POST /studio/api/filer/[tillstand]/klar. Ett bevis bär versionen av texten som stod på skärmen: då sparas filen och
 * personens ja i samma steg. Är versionen en annan än serverns blir svaret inaktuell. Alla andra filer har kroppen {}.
 */
export type Klarfraga = { readonly bevis?: { readonly textversion: string } };

/** Svaret. Samma fråga en gång till ger samma fil. */
export type Klarsvar = { fil: { id: string; sha256: string; bytes: number; typ: string } };
