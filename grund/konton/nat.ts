// Nätets nyckel för försökstaken: IPv4, IPv6 per /64, eller okänt.
import { isIP } from 'node:net';

const OKANT = Object.freeze({ nyckel: 'okant', okant: true });

/** En maskin får byta adress fritt inom sin /64, så IPv6 räknas på de fyra första grupperna. */
function prefix64(adress: string): string {
  const [vanster = '', hoger] = adress.toLowerCase().split('::');
  const delar = (text: string): string[] => (text === '' ? [] : text.split(':'));
  // En inbäddad IPv4-adress sist står för två grupper.
  const bredd = (grupper: readonly string[]): number =>
    grupper.reduce((summa, grupp) => summa + (grupp.includes('.') ? 2 : 1), 0);
  const [fore, efter] = [delar(vanster), delar(hoger ?? '')];
  const nollor = hoger === undefined ? 0 : 8 - bredd(fore) - bredd(efter);
  const grupper = [...fore, ...Array<string>(nollor).fill('0'), ...efter];
  return `${grupper.slice(0, 4).map((grupp) => Number.parseInt(grupp, 16).toString(16)).join(':')}::/64`;
}

/** Allt som inte är en adress är samma okända nät. */
export function natnyckel(adress: string | null): { nyckel: string; okant: boolean } {
  if (typeof adress !== 'string') return OKANT;
  const ren = adress.split(',')[0]!.trim().split('%')[0]!;
  const inbaddad = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ren)?.[1];
  const ip4 = inbaddad ?? ren;
  if (isIP(ip4) === 4) return { nyckel: ip4, okant: false };
  return isIP(ren) === 6 ? { nyckel: prefix64(ren), okant: false } : OKANT;
}
