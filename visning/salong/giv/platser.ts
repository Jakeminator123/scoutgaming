// Var korten, insatserna och summorna hör hemma i varje kortspel vid bordet. Den som spelar säger "spelarens tredje kort", inte var det är.
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Kortlage, Punkt } from '@scout/innehall-bord/format';
import { BACCARAT, TREKORT } from '../bord/platser.ts';

/** En hand på bordet: var kort nummer `nr` (från 0) ligger, och var summan kan stå bredvid. */
export type Handplats = { kort(nr: number): Kortlage; readonly summa: Punkt };

const ur = (lagen: readonly Kortlage[], summa: Punkt): Handplats => ({ kort: (nr) => lagen[Math.min(nr, lagen.length - 1)]!, summa });

/** Spelaren sitter på plats fyra, mitt emot dealern. */
const MIN_RING = MATT.ringar.mitt[3]!;

export const SPELPLATSER = {
  blackjack: {
    spelare: { kort: (nr) => kortplats(`P4H1C${Math.min(nr, 9) + 1}`), summa: [0.125, 0.01, -1.03] },
    dealer: { kort: (nr) => kortplats(`DC${Math.min(nr, 9) + 1}`), summa: [0.125, 0.01, -1.355] },
  },
  baccarat: {
    spelare: ur(BACCARAT.spelare, [-0.22, 0.01, -1.175]),
    bank: ur(BACCARAT.bank, [0.22, 0.01, -1.175]),
  },
  trekort: {
    spelare: ur(TREKORT.spelare, [0.165, 0.01, -1.09]),
    dealer: ur(TREKORT.dealer, [0.165, 0.01, -1.33]),
  },
} as const satisfies Record<string, Record<string, Handplats>>;

/** Mitt på bordet, mellan händerna. Här står utfallet, ovanpå trycket och fritt från korten. */
export const UTFALLET: Punkt = [0, 0.01, -1.2];

/** Var markerna ligger. `dubbelt` är den andra insatsen i blackjack. */
export const INSATSPLATSER = {
  blackjack: { insats: MIN_RING, dubbelt: [MIN_RING[0] - 0.048, 0, MIN_RING[2]] },
  baccarat: { spelare: BACCARAT.falt.spelare.mitt, lika: BACCARAT.falt.lika.mitt, bank: BACCARAT.falt.bank.mitt },
  trekort: { ante: TREKORT.falt.ante.mitt, spela: TREKORT.falt.spela.mitt },
} as const satisfies Record<string, Record<string, Punkt>>;

/** Mitt i brickan framför dealern: härifrån kommer vinsten, och hit går det som är förlorat. */
export const BRICKAN: Punkt = [0, 0.012, -1.49];
/** Spelarens eget förråd, utanför bilden närmast kameran. */
export const MIN_HOG: Punkt = [0.02, 0.1, -0.5];
