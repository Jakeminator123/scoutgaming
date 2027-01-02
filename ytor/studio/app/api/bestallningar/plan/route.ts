import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { planera } from '../../../../bestall-klipp.ts';
import type { Plansvar } from '../../../../bestallningsrutter.ts';
import { lagret } from '../../../../lager.ts';
import { pool, ruttapp } from '../../../../miljo.ts';
import { lasPlanfraga } from '../indata.ts';

// Vad en beställning skulle ge just nu, för rutan på kartan. Skriver inget. Räkna fram prövas på riktigt ur spåren, och det görs före
// transaktionen: en läsning ur fillagret får inte hålla en rad låst.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasPlanfraga,
    redan: null,
    forarbete: async ({ indata }) => ({ varde: await planera({ pool: pool(), lager: lagret()?.privat ?? null }, indata), stada: null }),
  },
  async ({ tx, aktor, forarbetat: plan }) => {
    await lasOmAktor(tx, aktor);
    return svar(200, plan satisfies Plansvar);
  },
);
