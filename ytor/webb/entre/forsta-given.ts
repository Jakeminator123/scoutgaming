// Filmens sista delar: dealern delar ut ess och knekt till plats fyra. Följer filmens tid, också när någon hoppar i den.
import type { Salong } from '@scout/visning-salong';
import { SPELPLATSER } from '@scout/visning-salong/platser';
import type { Kort } from '@scout/visning-salong/typer';

const KORTEN: readonly { readonly vid: number; readonly kort: Kort }[] = [
  { vid: 12.9, kort: { r: 'A', s: '♠' } },
  { vid: 13.9, kort: { r: 'J', s: '♥' } },
];
/** Så långt efter sin tid ligger kortet redan på bordet, i sekunder. Den som hoppar förbi ska inte vänta på given. */
const SENT = 1.2;

export type Forstagiven = {
  /** Ser till att korten ligger där de ska vid tiden. */
  vid(tid: number): void;
  /** Bordet är tomt igen. */
  borjaOm(): void;
};

export function skapaForstaGiven(salong: Salong): Forstagiven {
  let delade = 0;
  const plats = SPELPLATSER.blackjack.spelare;
  return {
    vid(tid) {
      for (const [nr, { vid, kort }] of KORTEN.entries()) {
        if (nr < delade || tid < vid) continue;
        delade = nr + 1;
        if (tid - vid < SENT) {
          // Avbryts given ligger bordet redan tomt, och då finns inget att göra.
          salong.giv.dela(plats.kort(nr), kort).catch(() => {});
          continue;
        }
        const lagt = salong.kort.nytt(kort);
        lagt.objekt.visible = true;
        void lagt.till(plats.kort(nr), { sekunder: 0, upp: 'fram' });
      }
    },
    borjaOm() {
      delade = 0;
      salong.giv.avbryt(true);
    },
  };
}
