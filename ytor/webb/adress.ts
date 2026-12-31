// Ren kod: känner igen en adress mot sidlistan och bygger om den ur listan. Den når webbläsaren.
import { SIDOR, type Sidrad } from './sidor.ts';

/** Det en platshållare får vara: samma tecken som grund/konton tar, så att ingen kodning tolkas på två sätt. */
const LED = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/;
const arPlats = (del: string): boolean => del.startsWith('[');

/** Sidan som adressen går till, också en som kommer. Adressen är byggd ur listan, med bara sidans egna sökfrågor. */
export function hittaSida(adress: string, rader: readonly Sidrad[] = SIDOR): { rad: Sidrad; adress: string } | null {
  const traffar = rader.flatMap((rad) => {
    const egen = egenAdress(rad, adress);
    // Ett fast led går före en platshållare, räknat från vänster. Så väljer Next också.
    return egen === null ? [] : [{ rad, adress: egen, rang: rad.vag.split('/').map((del) => (arPlats(del) ? '1' : '0')).join('') }];
  });
  const [forst] = traffar.sort((a, b) => (a.rang < b.rang ? -1 : 1));
  return forst ? { rad: forst.rad, adress: forst.adress } : null;
}

/** Adressen som inloggningen får skicka tillbaka till: alltid sidans egen, utan okända sökfrågor. null: adressen är en annan sidas. */
export function egenAdress({ vag, sok }: Pick<Sidrad, 'vag' | 'sok'>, adress: string): string | null {
  const [stig = '', ...fraga] = adress.split('?');
  const led = stig.split('/');
  const monster = vag.split('/');
  const passar = monster.length === led.length && monster.every((del, nr) => (arPlats(del) ? LED.test(led[nr]!) : del === led[nr]));
  if (!passar) return null;
  const egen = monster.map((del, nr) => (arPlats(del) ? led[nr] : del)).join('/');
  const kvar = egnaFragor(new URLSearchParams(fraga.join('?')), sok);
  return kvar.size > 0 ? `${egen}?${kvar}` : egen;
}

/** Studion är ett eget projekt under /studio, så dess sidor står inte i listan. /studion är inte studion. */
export const arStudions = (stig: string): boolean => stig === '/studio' || stig.startsWith('/studio/');

/**
 * Sidans egna sökfrågor med varje värde, också dem som står två gånger. Till sidan som ska neka en dubbel fråga:
 * egnaFragor stryker den, och då ser den ut att saknas.
 */
export function allaFragor(sok: URLSearchParams, namn: readonly string[]): URLSearchParams {
  return new URLSearchParams(namn.flatMap((ett) => sok.getAll(ett).map((varde) => [ett, varde])));
}

/** Bara sidans egna sökfrågor, och bara dem som står en gång. */
export function egnaFragor(sok: URLSearchParams, namn: readonly string[]): URLSearchParams {
  return new URLSearchParams(namn.flatMap((ett) => {
    const [varde, fler] = sok.getAll(ett);
    return varde !== undefined && fler === undefined ? [[ett, varde]] : [];
  }));
}
