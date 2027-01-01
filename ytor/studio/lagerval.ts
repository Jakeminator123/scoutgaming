// Vilket fillager miljön pekar ut: det på den egna datorn, molnets eller inget. Ren kod, så att säkerhetsregeln i proxy.ts och
// lagret i lager.ts alltid gör samma val.
import { UPPLADDNINGSADRESS } from '@scout/grund-filer/format';
import type { Miljo } from './miljo.ts';
import { ursprung } from './varden.ts';

export type Fillagerval =
  | { readonly slag: 'lokalt'; readonly adress: string; readonly nyckel: string }
  | { readonly slag: 'molnet'; readonly nyckel: string };

const LOKAL_ADRESS = /^http:\/\/localhost(?::\d{1,5})?(?:\/[a-z0-9-]+)+$/;
const LOKAL_NYCKEL = /^[A-Za-z0-9_-]{32,200}$/;
/** Samma form som NYCKELFORM i grund/filer/blob.ts. Den filen får inte läsas här, för då följer leverantörens paket med in i proxyn. */
const MOLNETS_NYCKEL = /^vercel_blob_rw_[a-zA-Z0-9]+_\S+$/;
/** Leverantörens paket läser de här på egen hand. De kan byta nyckel eller värd, eller skriva ut anropen i loggen. */
const PAKETETS = /^(?:BLOB_|VERCEL_BLOB_|NEXT_PUBLIC_VERCEL_BLOB_)|^(?:NEXT_PUBLIC_)?DEBUG$/;

const tomt = (varde: string | undefined): boolean => varde === undefined || varde === '';

/** null när inget lager är valt, eller när miljön säger emot sig själv. Kastar aldrig och skriver aldrig ut ett värde. */
export function lasLagerval(miljo: Miljo = process.env): Fillagerval | null {
  const { FILLAGER, FILLAGER_NYCKEL, STUDIO_PRIVAT_NYCKEL, PUBLIK_ADRESS } = miljo;
  if (tomt(STUDIO_PRIVAT_NYCKEL)) {
    const duger = FILLAGER !== undefined && LOKAL_ADRESS.test(FILLAGER) && URL.canParse(FILLAGER) && FILLAGER_NYCKEL !== undefined && LOKAL_NYCKEL.test(FILLAGER_NYCKEL);
    return duger ? { slag: 'lokalt', adress: FILLAGER, nyckel: FILLAGER_NYCKEL } : null;
  }
  // Kravet på https håller en egen dator borta från det riktiga lagret.
  const duger =
    MOLNETS_NYCKEL.test(STUDIO_PRIVAT_NYCKEL!) &&
    ursprung(PUBLIK_ADRESS)?.startsWith('https:') &&
    tomt(FILLAGER) &&
    tomt(FILLAGER_NYCKEL) &&
    !Object.entries(miljo).some(([namn, varde]) => varde !== undefined && PAKETETS.test(namn));
  return duger ? { slag: 'molnet', nyckel: STUDIO_PRIVAT_NYCKEL! } : null;
}

/** Den enda adress utanför webben som en sida får skicka filer till. null utom när molnet är valt. */
export const uppladdningsadress = (miljo: Miljo = process.env): typeof UPPLADDNINGSADRESS | null =>
  lasLagerval(miljo)?.slag === 'molnet' ? UPPLADDNINGSADRESS : null;
