// Jobbet som räknar fram fler kort ur ett klipp: uppgiften och målet. Ren kod: rutten köar jobbet, sidan letar upp det och
// dealerworkern läser uppgiften. Vad klippet är står i databasen, aldrig i uppgiften.
import { arPost } from '@scout/innehall-bord/kontroll';
import { iKortordning, type Listrad, sammaKort, type Spelarkort, spelarkort } from './framrakning.ts';

export type Raknajobb = {
  /** Dealerns id. */
  readonly dealer: string;
  /** Källklippets id. */
  readonly klipp: string;
  /** Korten som ska räknas fram. Minst ett, och varje kort en gång. */
  readonly mal: readonly Spelarkort[];
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/**
 * Uppgiften ur jobbets payload, eller null. Ett fält för mycket är också fel, så att inget annat följer med i kön. Varje mål ska vara
 * ett kort i spelets lista, så målen är aldrig fler än listans kort. De kommer i plats-, hand- och kortordning: samma val är då
 * samma jobb, i vilken ordning korten än valdes.
 */
export function lasRaknajobb(payload: unknown, lista: readonly Pick<Listrad, 'mal'>[]): Raknajobb | null {
  if (!arPost(payload)) return null;
  const { dealer, klipp, mal, ...resten } = payload;
  if (Object.keys(resten).length > 0 || !arId(dealer) || !arId(klipp) || !Array.isArray(mal) || mal.length === 0) return null;
  const korten = lista.map(spelarkort);
  const valda: Spelarkort[] = [];
  for (const ett of mal as readonly unknown[]) {
    if (!arPost(ett)) return null;
    const { plats, hand, kort, ...mer } = ett;
    const ur = korten.find((en) => en !== null && en.plats === plats && en.hand === hand && en.kort === kort);
    if (Object.keys(mer).length > 0 || !ur || valda.some((en) => sammaKort(en, ur))) return null;
    valda.push(ur);
  }
  return { dealer, klipp, mal: valda.sort(iKortordning) };
}

/**
 * Jobbets mål i kön. Dealern står först, så att raderingen av en person hittar jobbet. Korten står inte med: ett klipp har ett jobb i
 * taget, och andra kort får vänta tills det är slut.
 */
export const raknamal = ({ dealer, klipp }: Pick<Raknajobb, 'dealer' | 'klipp'>): string => `dealer/${dealer}/klipp/${klipp}`;
