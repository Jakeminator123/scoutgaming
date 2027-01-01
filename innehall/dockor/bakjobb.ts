// Jobbet som räknar ut rörelserna för en docka: uppgiften, målet och stegen i förloppet. Ren kod: rutten köar jobbet och läser dess
// läge, och dealerworkern prövar uppgiften en gång till. Jobbets prövning är den som gäller.
import { arPost } from '@scout/innehall-bord/kontroll';

export type Bakjobb = {
  /** Dealerns id. */
  readonly dealer: string;
  /** Dockans version. */
  readonly version: number;
  /**
   * Tom för hela listan, annars rörelsernas id:n i stigande ordning utan dubbletter: samma val är alltid samma jobb. Ett valt id
   * får också vara en av dealerns egna rörelser. Jobbet prövar vems den är, för här finns ingen databas.
   */
  readonly rorelser: readonly string[];
};

/** Så många valda rörelser ryms i jobbets uppgift. Hela listan skickas som en tom lista och har ingen gräns. */
export const FLEST_VALDA = 300;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Uppgiften ur jobbets payload, eller null. Ett fält för mycket, en dubblett och fel ordning är också fel. */
export function lasBakjobb(payload: unknown): Bakjobb | null {
  if (!arPost(payload)) return null;
  const { dealer, version, rorelser, ...resten } = payload;
  if (Object.keys(resten).length > 0 || !arId(dealer)) return null;
  if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > STORST) return null;
  if (!Array.isArray(rorelser) || rorelser.length > FLEST_VALDA) return null;
  // Array.from fyller hål i listan med undefined, så att de också prövas.
  const valda = Array.from<unknown>(rorelser);
  if (!valda.every((id, nr) => arId(id) && (nr === 0 || (valda[nr - 1] as string) < id))) return null;
  return { dealer, version: version as number, rorelser: valda as string[] };
}

/** Jobbets mål i kön. Dealern står först, så att raderingen av en person hittar jobbet, och en version har ett enda jobb åt gången. */
export const bakmal = ({ dealer, version }: Pick<Bakjobb, 'dealer' | 'version'>): string => `dealer/${dealer}/version/${version}`;

/** Framstegets steg. Talen är klara och alla, och i `klar` också gickInte. */
export type Baksteg = 'bakar' | 'klar';
