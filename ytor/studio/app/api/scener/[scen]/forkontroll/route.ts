import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { forkontrollera, lasUnderlaget } from '../../../../../lagg-ut/lagg-ut.ts';
import { ruttapp } from '../../../../../miljo.ts';
import type { Krocksvar } from '../../../../../scenrutter.ts';
import { kravScenId, lasForkontroll } from '../../indata.ts';

// Vad som saknas, och vilka spel som byter, innan någon trycker på Lägg ut. Skriver inget.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela', indata: lasForkontroll, redan: null,
    forarbete: async ({ aktor, delar }) => ({ varde: await lasUnderlaget(aktor, kravScenId(delar)), stada: null }),
  },
  async ({ tx, aktor, delar, indata: { revision }, forarbetat: underlag, nu, begaran }) => {
    const utfallet = await forkontrollera(tx, aktor, { sceneId: kravScenId(delar), revision, underlag, nu });
    await lasOmAktor(tx, aktor);
    return utfallet.utfall === 'krock' ? svar(409, { kod: 'krock', scen: utfallet.scen, begaran } satisfies Krocksvar) : svar(200, utfallet.svaret);
  },
);
