// Byggspärren: bordet tar insatser, så produktionen byggs aldrig utan vägen till spelservern. Ren kod.
import type { Miljo } from './miljo.ts';

const KRAV = ['SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET'] as const;

/** Kastar när produktionens bygge saknar en inställning. Ett tomt värde räknas som saknat, och felet har bara namnen. */
export function provaBygget(miljo: Miljo): void {
  if (miljo.VERCEL_ENV !== 'production') return;
  const borta = KRAV.filter((namn) => !miljo[namn]?.trim());
  if (borta.length > 0) throw new Error(`Bygget stannar. Inställningen saknas i produktionen: ${borta.join(', ')}`);
}
