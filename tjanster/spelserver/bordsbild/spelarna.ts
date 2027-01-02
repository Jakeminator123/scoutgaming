// Det Sprites får veta om en spelare: referensen, namnet och den korta historiken. Allt ligger i minnet och börjar om tomt
// efter en omstart, och historiken också när spelaren har bett att bli glömd. Kontots id lämnar aldrig filen.
import { createHmac } from 'node:crypto';
import { maskeraEpost, visningsnamn } from '@scout/grund-konton/regler';
import { type Glomska, GLOMSKAN_SYNS_MS, type Glomskerad } from '@scout/grund-spelbord';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { FLEST_I_HISTORIKEN, liknarEpost, type AvgjordHand, type Bordet, type Historik } from '@scout/tjanster-sprites/kontrakt';
import { avgjordHand } from './bilden.ts';

/** Så många spelare minns servern, räknat för namnen och för historikerna var för sig. Den som har varit tyst längst faller bort. */
export const FLEST_SPELARE = 5_000;

/**
 * Namnet som får visas. En e-postadress blir sin första bokstav och tre stjärnor, utan domän. Ett namn som inte duger, eller som
 * servern inte känner till, blir platsens nummer. Platserna räknas från 1, som en spelare räknar dem.
 */
export function namnet(namn: string | undefined, plats: number): string {
  const stadat = visningsnamn(namn);
  if (stadat !== null && !liknarEpost(stadat)) return stadat;
  const maskat = stadat === null ? null : visningsnamn(maskeraEpost(stadat.normalize('NFKC')).split('@')[0]);
  return maskat === null || maskat.startsWith('*') || liknarEpost(maskat) ? `Spelare ${plats + 1}` : maskat;
}

/** Spelarens avtryck hos Sprites: densamma vid alla bord, hos alla dealers och i alla bolag. */
export const referensen = (hemlighet: string, kontoId: string): string => createHmac('sha256', hemlighet).update(kontoId).digest('hex');

/** Lägger sist det som just användes, och släpper det äldsta över taket. */
function minns<V>(karta: Map<string, V>, nyckel: string, varde: V, flest: number): void {
  karta.delete(nyckel);
  karta.set(nyckel, varde);
  for (const aldst of karta.keys()) {
    if (karta.size <= flest) return;
    karta.delete(aldst);
  }
}

/** borden är var spelaren sitter hos dealern, och rundan i det senaste kvittot därifrån som är räknat. */
type Sittning = { borden: Map<string, string | null>; senaste: readonly AvgjordHand[]; hander: number; netto: number };

export type Spelarna = ReturnType<typeof skapaSpelarna>;

export function skapaSpelarna(hemlighet: string, flest = FLEST_SPELARE) {
  const namnen = new Map<string, string>();
  /** En per bolag, dealer och spelare. Två bolag delar aldrig en, inte heller för samma dealer och samma spelare. */
  const sittningar = new Map<string, Sittning>();
  /** Per bord: spelarna som sitter där, och nyckeln till deras sittning. */
  const vidBorden = new Map<string, Map<string, string>>();
  /** Glömskorna som är gjorda här, och när var och en skrevs. De behövs så länge som kön visar dem. */
  const glomda = new Map<string, number>();
  let revision = 0;
  const referens = (kontoId: string): string => referensen(hemlighet, kontoId);
  const nyckeln = ({ bolag, dealer }: Bordet, kontoId: string): string => `${bolag}:${dealer}:${referens(kontoId)}`;
  const galler = ({ spelare, hos }: Glomska) => (nyckel: string): boolean =>
    hos ? nyckel === `${hos.bolag}:${hos.dealer}:${spelare}` : nyckel.endsWith(`:${spelare}`);

  function res(bord: string, kontoId: string, nyckel: string): void {
    const sittning = sittningar.get(nyckel);
    sittning?.borden.delete(bord);
    // Sittningen tar slut med den sista platsen hos dealern.
    if (sittning?.borden.size === 0) sittningar.delete(nyckel);
    vidBorden.get(bord)?.delete(kontoId);
  }
  const sitterNagonstans = (kontoId: string): boolean => [...vidBorden.values()].some((spelare) => spelare.has(kontoId));

  return {
    referens,

    heter: (kontoId: string, namn: string): void => minns(namnen, kontoId, namn, flest),
    namn: (kontoId: string, plats: number): string => namnet(namnen.get(kontoId), plats),

    /** Säger vilka som sitter vid bordet nu. Den som har rest sig glöms, och också den vars dealer har bytts. */
    sitter(bordet: Bordet, spelare: readonly string[]): void {
      const { bord } = bordet;
      const fore = vidBorden.get(bord) ?? new Map<string, string>();
      const innan = [...fore.keys()];
      vidBorden.set(bord, fore);
      for (const [kontoId, nyckel] of fore) if (!spelare.includes(kontoId) || nyckel !== nyckeln(bordet, kontoId)) res(bord, kontoId, nyckel);
      for (const kontoId of spelare) fore.set(kontoId, nyckeln(bordet, kontoId));
      if (fore.size === 0) vidBorden.delete(bord);
      for (const kontoId of innan) if (!sitterNagonstans(kontoId)) namnen.delete(kontoId);
    },

    /**
     * Historiken, med kvittot inräknat en gång. Anropas bara när det senaste på bordet har visats. Första gången spelaren syns vid
     * bordet räknas inte kvittot: det är från före sittningen eller omstarten.
     */
    historik(bordet: Bordet, kontoId: string, kvitto: Bordslage['me']['lastSettlement']): Historik {
      const nyckel = nyckeln(bordet, kontoId);
      const sittning: Sittning = sittningar.get(nyckel) ?? { borden: new Map(), senaste: [], hander: 0, netto: 0 };
      minns(sittningar, nyckel, sittning, flest);
      const raknad = sittning.borden.get(bordet.bord);
      if (kvitto && raknad !== undefined && raknad !== kvitto.roundId) {
        const nya = (kvitto.hands ?? []).map((hand) => avgjordHand(hand, kvitto.roundId));
        sittning.senaste = [...nya, ...sittning.senaste].slice(0, FLEST_I_HISTORIKEN);
        sittning.hander += nya.length;
        sittning.netto += nya.reduce((summa, { netto }) => summa + netto, 0);
      }
      sittning.borden.set(bordet.bord, kvitto?.roundId ?? null);
      return { senaste: sittning.senaste, sittning: { hander: sittning.hander, netto: sittning.netto } };
    },

    // Glömskan -----------------------------------------------------------------------------------------------------------

    /**
     * Historiken och sittningen börjar om, hos dealern i bolaget eller överallt. Falskt när samma begäran redan är gjord här.
     * Kvittot som ligger på bordet räknas inte heller efteråt: spelaren är som ny vid bordet.
     */
    glom(glomska: Glomskerad): boolean {
      const { spelare, hos, skriven } = glomska;
      const vad = hos ? `${hos.bolag}:${hos.dealer}:${spelare}` : spelare;
      if ((glomda.get(vad) ?? -Infinity) >= skriven) return false;
      for (const [en, vid] of glomda) if (vid < skriven - 2 * GLOMSKAN_SYNS_MS) glomda.delete(en);
      glomda.set(vad, skriven);
      for (const nyckel of [...sittningar.keys()].filter(galler(glomska))) sittningar.delete(nyckel);
      revision += 1;
      return true;
    },
    /** Alla historiker börjar om, när servern inte vet vilka som har glömts. */
    glomAlla(): void {
      sittningar.clear();
      revision += 1;
    },
    /** Ökar för varje glömska, och när dess nya bild ska gå. Det som lästes före en ökning kan vara för gammalt, och räknas aldrig. */
    revision: (): number => revision,
    hojRevisionen: (): void => void (revision += 1),
    /** Borden där spelaren sitter hos dem som glömskan gäller. */
    bordenFor: (glomska: Glomska): string[] =>
      [...vidBorden].filter(([, spelare]) => [...spelare.values()].some(galler(glomska))).map(([bord]) => bord),

    antal: () => ({ namn: namnen.size, sittningar: sittningar.size, bord: vidBorden.size }),
  };
}
