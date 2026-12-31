// Tangenterna för spelarens drag. Ren funktion: den som ritar lyssnar, och skickar draget som om knappen trycktes.
import type { Atgard } from '@scout/spel-blackjack/kontrakt/lage';

export const TANGENTER: Readonly<Record<Atgard, 'H' | 'S' | 'D' | 'P'>> = Object.freeze({ hit: 'H', stand: 'S', double: 'D', split: 'P' });
export type Tangenttryck = Pick<
  KeyboardEvent, 'key' | 'code' | 'repeat' | 'isComposing' | 'defaultPrevented' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

/**
 * Bokstaven som skrevs avgör, så H är H på alla latinska tangentbord. Skriver tangentbordet andra tecken gäller tangentens
 * plats. En tangent med ett namn, som Enter eller Dead, är ingen bokstav. En webbläsare kan skicka ett tryck utan key.
 */
function bokstav({ key, code }: Tangenttryck): string {
  if (typeof key !== 'string') return '';
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  return key.length === 1 && /^Key[A-Z]$/.test(code) ? code.slice(3) : '';
}

/**
 * Draget för ett tryck, eller null. iPanelen är sant när en av dragens knappar har fokus: en bokstav som skrivs någon
 * annanstans får aldrig dubbla eller dela en insats. tillatna är dragen ur konsolen.
 */
export function dragForTangent<Drag extends Atgard>(tryck: Tangenttryck, { iPanelen, tillatna }: { iPanelen: boolean; tillatna: readonly Drag[] }): Drag | null {
  if (!iPanelen || tryck.defaultPrevented || tryck.repeat || tryck.isComposing) return null;
  if (tryck.ctrlKey || tryck.metaKey || tryck.altKey || tryck.shiftKey) return null;
  const skriven = bokstav(tryck);
  return tillatna.find((drag) => TANGENTER[drag] === skriven) ?? null;
}
