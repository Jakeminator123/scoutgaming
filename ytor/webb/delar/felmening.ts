// Ren kod: meningen till ett nej från en egen rutt. Serverns text visas aldrig.
import { feltext } from '../texter/fel/konto.ts';

/** egna är meningarna ur texter/fel/ för det som knappen gör. En kod utan egen mening får kontots. */
export function felmening(egna: Readonly<Record<string, string>>): (nej: { kod: string; vanta?: number }) => string {
  return (nej) => (Object.hasOwn(egna, nej.kod) ? egna[nej.kod]! : feltext(nej, 'sv'));
}
