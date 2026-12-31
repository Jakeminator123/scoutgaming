import { BolagsFel, hittaBolag, skapaBolag } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasNyttBolag } from '../../bolagskroppar.ts';

// Valutan är Scouts egen och kommer aldrig ur kroppen. Databasen har en rad per adress, så två tryck ger ett bolag.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.skapa', indata: lasNyttBolag },
  async ({ tx, aktor, indata: { namn, adress }, begaran }) => {
    const hus = await hittaBolag(tx, { hus: true });
    if (!hus) throw new BolagsFel('lagring');
    const { slug } = await skapaBolag(tx, aktor, { slug: adress, namn, valuta: hus.valuta, requestId: begaran });
    return svar(200, { adress: slug });
  },
);
