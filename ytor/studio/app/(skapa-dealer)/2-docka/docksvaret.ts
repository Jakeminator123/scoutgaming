// Vad jobbet som prövade dockan svarade, ur dess sista framsteg. Ren kod. Meningarna står i texter/dockbesked.ts.
import type { Framsteg, Jobblage } from '@scout/grund-jobb/typer';
import { type Dockbrist, type Docksvar, HANDPROFILER, type Handprofil } from '@scout/innehall-dockor/format';
import { dockbesked } from '../../../texter/dockbesked.ts';

export type Svaret = {
  /** Dockan togs inte emot, och det finns inget att visa. */
  nekad: boolean;
  /** En mening per brist. Tom: dockan är utan brister. */
  meningar: readonly string[];
  namnBort: boolean;
  /** Storleken måste väljas först, och den här ligger närmast. */
  narmast: Handprofil | null;
};

/** Bristerna per svar. Ögon och mun står bredvid, som ett tal. */
const BRIST: Readonly<Record<Docksvar, { nekad: boolean; brister: readonly Dockbrist[] }>> = {
  klar: { nekad: false, brister: [] },
  handstorlek: { nekad: false, brister: ['handstorlek'] },
  olaslig: { nekad: true, brister: ['olaslig'] },
  'ror-sig-inte': { nekad: true, brister: ['ror-sig-inte'] },
  'for-tung': { nekad: true, brister: ['for-tung'] },
};
const arSvar = (steg: string): steg is Docksvar => Object.hasOwn(BRIST, steg);

type Bildjobb = { readonly lage: Jobblage; readonly framsteg: Framsteg | null };

/** Bilderna som följde med dockan: hur många som inte gick att använda, och den som ska visas som ett jobb. Den som pågår går före. */
export function bildlaget<T extends Bildjobb>(alla: readonly T[]): { olasliga: number; kvar: T | null } {
  const kvar = alla.filter(({ lage }) => lage !== 'succeeded');
  return {
    olasliga: alla.filter(({ lage, framsteg }) => lage === 'succeeded' && framsteg?.steg === 'olaslig').length,
    kvar: kvar.find(({ lage }) => lage === 'queued' || lage === 'running') ?? kvar[0] ?? null,
  };
}

/** null: jobbet har inte svarat, eller svarar något som sidan inte känner. */
export function docksvaret(framsteg: Framsteg | null): Svaret | null {
  if (framsteg === null || !arSvar(framsteg.steg)) return null;
  const { steg, tal } = framsteg;
  const { nekad, brister } = BRIST[steg];
  const alla: readonly Dockbrist[] = !nekad && tal.ogonMun === 1 ? [...brister, 'ogon-mun'] : brister;
  return {
    nekad,
    meningar: alla.map((brist) => dockbesked[brist]),
    namnBort: tal.namnBort === 1,
    narmast: steg === 'handstorlek' ? (HANDPROFILER[tal.narmast ?? 0] ?? HANDPROFILER[0]) : null,
  };
}
