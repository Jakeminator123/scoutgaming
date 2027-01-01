import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { laggUt, lasUnderlaget } from '../../../../../lagg-ut/lagg-ut.ts';
import { ruttapp } from '../../../../../miljo.ts';
import type { Bristsvar, Krocksvar } from '../../../../../scenrutter.ts';
import { kravScenId, lasLaggut } from '../../indata.ts';

// Trycket på Lägg ut: allt eller inget, i en transaktion. Varje nej rullar tillbaka. Samma tryck igen ger samma kvitto.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela', indata: lasLaggut, redan: null,
    forarbete: async ({ aktor, delar }) => ({ varde: await lasUnderlaget(aktor, kravScenId(delar)), stada: null }),
  },
  async ({ tx, aktor, delar, indata: fraga, forarbetat: underlag, nu, begaran }) => {
    const utfallet = await laggUt(tx, aktor, { sceneId: kravScenId(delar), fraga, underlag, nu });
    await lasOmAktor(tx, aktor);
    if (utfallet.utfall === 'krock') return svar(409, { kod: 'krock', scen: utfallet.scen, begaran } satisfies Krocksvar);
    if (utfallet.utfall === 'brister') return svar(422, { kod: 'ofullstandig', brister: [...utfallet.brister], begaran } satisfies Bristsvar);
    return svar(200, utfallet.kvitto);
  },
);
