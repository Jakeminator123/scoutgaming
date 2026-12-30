// Hela adressen till bolagets lobby, så som bolaget delar den. Bara på servern: den läser webbens inställning.
import type { Bolag } from '@scout/grund-bolag';
import { publikAdress } from '../miljo.ts';
import { lobbyadress, type Sidvag } from '../sidor.ts';

const SCOUTS = '/lobby' satisfies Sidvag;

/** Scouts lobby är den gemensamma. null när adressen inte går att använda: fel form, eller ett namn som webben själv har. */
export function lobbylank({ slug, hus }: Pick<Bolag, 'slug' | 'hus'>, bas: string = publikAdress()): string | null {
  try {
    return URL.parse(hus ? SCOUTS : lobbyadress(slug), bas)?.href ?? null;
  } catch (fel) {
    if (fel instanceof RangeError) return null;
    throw fel;
  }
}
