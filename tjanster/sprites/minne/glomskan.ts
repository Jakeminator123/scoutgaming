// Glömskan: en revision per spelare, som höjs när spelaren glöms, och vilka bilder som är äldre än glömskan.
import { KLOCKTOLERANS_MS, type GlomHosDealer, type GlomSpelaren, type Plats } from '../kontrakt.ts';

export type Glomd = GlomHosDealer | GlomSpelaren;

export const nyckelAv = (vem: Glomd): string => ('bolag' in vem ? `${vem.bolag}/${vem.dealer}/${vem.spelare}` : vem.spelare);
/** Sant när glömskan gäller spelaren hos den dealern i det bolaget. */
export const traffar = (glomd: Glomd, vem: GlomHosDealer): boolean =>
  glomd.spelare === vem.spelare && (!('bolag' in glomd) || (glomd.bolag === vem.bolag && glomd.dealer === vem.dealer));

/** Så länge minns processen att en spelare har glömts. Det är längre än varje talfönster och varje bilds resa. */
const KVAR_MS = 600_000;

export type Glomskan = ReturnType<typeof skapaGlomskan>;

export function skapaGlomskan(nu: () => number) {
  const startad = nu();
  const glomda = new Map<string, { revision: number; tid: number }>();
  let senaste = 0;
  const tiden = (nyckel: string): number => glomda.get(nyckel)?.tid ?? 0;
  /** Sant när en bild som skickades då inte säkert är nyare än `tid`. Spelserverns klocka får gå före med toleransen. */
  const aldre = (skickad: number, tid: number): boolean => skickad <= tid + KLOCKTOLERANS_MS;

  return {
    hoj(vem: Glomd): void {
      glomda.set(nyckelAv(vem), { revision: ++senaste, tid: nu() });
    },
    /** Höjs av båda glömskorna. Ett svar som byggdes på en äldre revision kastas. */
    revision: (vem: GlomHosDealer): number => Math.max(glomda.get(nyckelAv(vem))?.revision ?? 0, glomda.get(vem.spelare)?.revision ?? 0),
    /**
     * Platsen utan det som har glömts: utan historik efter den ena glömskan, och borta efter den andra. En bild som inte säkert
     * är nyare än processens start bär ingen historik, för efter en omstart vet ingen längre vilka som har glömts.
     */
    rensa(vem: GlomHosDealer, plats: Plats, skickad: number): Plats[] {
      if (aldre(skickad, tiden(vem.spelare))) return [];
      return [aldre(skickad, Math.max(startad, tiden(nyckelAv(vem)))) ? utanHistorik(plats) : plats];
    },
    /**
     * Sant när bilden får bli ett minne: den är nyare än varje glömska och än processens start. Starten räknas, för efter en
     * omstart vet ingen längre vilka som har glömts, och det ska inte heller stå på disken.
     */
    farMinnas: (vem: GlomHosDealer, skickad: number): boolean => !aldre(skickad, Math.max(startad, tiden(nyckelAv(vem)), tiden(vem.spelare))),
    stada(): void {
      for (const [nyckel, { tid }] of glomda) if (nu() - tid > KVAR_MS) glomda.delete(nyckel);
    },
  };
}

export const utanHistorik = (plats: Plats): Plats => ({ ...plats, historik: { senaste: [], sittning: { hander: 0, netto: 0 } } });
