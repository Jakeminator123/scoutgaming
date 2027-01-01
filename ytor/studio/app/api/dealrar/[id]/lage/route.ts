import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { sattDealerlage } from '@scout/innehall-dockor/lagring';
import type { Dealerlagesfraga } from '../../../../../dealerrutter.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { kravDealerId, lasDealerlage } from '../../indata.ts';

// Tar dealern ur listan eller tar tillbaka den. Scener och spel som har den fortsätter. Samma fråga igen ger samma läge och ingen ny
// rad i journalen. Ta tillbaka skriver ingen rad alls: journalen har inget ord för det än.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasDealerlage },
  async ({ tx, aktor, delar, indata: { urListan }, begaran }) => {
    const id = kravDealerId(delar);
    // Tar själv personens och dealerns lås, före kontots.
    const utfall = await sattDealerlage(tx, { dealerId: id, urListan });
    await lasOmAktor(tx, aktor);
    if (utfall === 'sparat' && urListan) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'dealer.retired', slag: 'dealer', id, fore: null, efter: null, detalj: {}, requestId: begaran,
      });
    }
    return svar(200, { urListan } satisfies Dealerlagesfraga);
  },
);
