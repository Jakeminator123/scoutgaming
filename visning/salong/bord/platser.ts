// Var korten och satsningsfälten ligger i baccarat och trekortspoker. Blackjackens platser kommer ur innehall/bord.
// Trycket ritar fälten här, och den som delar ut lägger korten på samma tal. Meter i bordets koordinater.
import type { Kortlage, Punkt } from '@scout/innehall-bord/format';

const lage = (x: number, z: number, vridning = 0): Kortlage => ({ mitt: [x, 0, z], vridning, skala: 1 });

/** Spelarens hand ligger till vänster i bilden och bankens till höger. Det tredje kortet ligger på tvären, längst ut. */
export const BACCARAT = {
  spelare: [lage(-0.255, -1.27), lage(-0.185, -1.27), lage(-0.346, -1.27, 90)],
  bank: [lage(0.185, -1.27), lage(0.255, -1.27), lage(0.346, -1.27, 90)],
  /** Fälten där man satsar: mitten, bredden och djupet. */
  falt: {
    spelare: { mitt: [-0.2, 0, -1.02], bredd: 0.185, djup: 0.1 },
    lika: { mitt: [0, 0, -1.02], bredd: 0.185, djup: 0.1 },
    bank: { mitt: [0.2, 0, -1.02], bredd: 0.185, djup: 0.1 },
  },
} as const satisfies {
  spelare: readonly Kortlage[];
  bank: readonly Kortlage[];
  falt: Record<string, { mitt: Punkt; bredd: number; djup: number }>;
};

/** Dealerns tre kort närmast dealern och spelarens tre framför, med två ringar för insatserna. */
export const TREKORT = {
  dealer: [lage(-0.075, -1.33), lage(0, -1.33), lage(0.075, -1.33)],
  spelare: [lage(-0.075, -1.09), lage(0, -1.09), lage(0.075, -1.09)],
  falt: { ante: { mitt: [-0.055, 0, -0.945] }, spela: { mitt: [0.055, 0, -0.945] } },
  ringradie: 0.034,
} as const satisfies {
  dealer: readonly Kortlage[];
  spelare: readonly Kortlage[];
  falt: Record<string, { mitt: Punkt }>;
  ringradie: number;
};
