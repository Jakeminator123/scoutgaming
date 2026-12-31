// Ren kod: namnet på det som ändrade saldot, och när det hände.
import { handelser } from '../../../texter/chef/konton.ts';

/** Slagen är plånbokens. Ett okänt slag får ett eget ord, så att raden och beloppet aldrig försvinner. */
export function handelsenamn(slag: string): string {
  return Object.hasOwn(handelser.slag, slag) ? handelser.slag[slag as keyof typeof handelser.slag] : handelser.annan;
}

const KLOCKA = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Stockholm' });

/** Svensk tid, också när servern går i en annan. */
export const tidpunkt = (vid: Date): string => KLOCKA.format(vid);
