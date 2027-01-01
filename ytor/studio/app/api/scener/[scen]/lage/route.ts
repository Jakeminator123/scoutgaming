import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { sattScenlage } from '@scout/innehall-scener/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Lagesfraga } from '../../../../../scenrutter.ts';
import { kravScenId, lasLage } from '../../indata.ts';

// Lägger undan scenen eller tar tillbaka den. Ett spel som visar den fortsätter.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasLage },
  async ({ tx, aktor, delar, indata: { undanlagd } }) => {
    await sattScenlage(tx, { sceneId: kravScenId(delar), undanlagd });
    await lasOmAktor(tx, aktor);
    return svar(200, { undanlagd } satisfies Lagesfraga);
  },
);
