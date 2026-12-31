// Händelsen bakom Spara, utan React. Formuläret prövar namnet med serverns egen regel, och servern avgör.
import type { Profil } from '@scout/grund-konton';
import { lasProfil } from '@scout/grund-konton/regler';
import { ettITaget, skicka, type Utfall } from '../../delar/skicka.ts';
import { feltext } from '../../texter/fel/konto.ts';
import { profil as texter } from '../../texter/spelare/profil.ts';
import type { Sprak } from '../../texter/sprak.ts';

type Nej = Extract<Utfall<never>, { ok: false }>;
/** brist: namnet duger inte, och inget är skickat. */
export type Sparlage = { laddar: boolean; brist: boolean; sparat: boolean; fel: Nej | null };

export const VILAR: Sparlage = { laddar: false, brist: false, sparat: false, fel: null };

/** Skapas en gång per sida. visa ritar läget, och klar får det som servern sparade. */
export function skapaSparning({ visa, klar, hamta }: {
  visa(lage: Sparlage): void;
  klar(profil: Profil): void;
  hamta?: typeof fetch;
}): { spara(profil: Profil): Promise<void> } {
  const spara = ettITaget(async (skrivet: Profil) => {
    const profil = lasProfil(skrivet);
    if (!profil) return visa({ ...VILAR, brist: true });
    visa({ ...VILAR, laddar: true });
    const utfall = await skicka('/api/spelare/profil', profil, lasProfil, { metod: 'PUT', hamta });
    if (!utfall.ok) return visa({ ...VILAR, fel: utfall });
    visa({ ...VILAR, sparat: true });
    klar(utfall.data);
  });
  return { spara };
}

/** lagring är lika oklart som ett tappat svar: bryts databasens anslutning vid sparandet kan det vara sparat. */
export function sparfel(nej: Pick<Nej, 'kod' | 'vanta'>, sprak: Sprak): string {
  return nej.kod === 'okant' || nej.kod === 'lagring' ? texter[sprak].oklart : feltext(nej, sprak);
}
