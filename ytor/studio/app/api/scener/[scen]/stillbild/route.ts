import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { harStillbild } from '@scout/innehall-scener/lagring';
import { laggUppBilden, registreraBilden } from '../../../../../lagg-ut/stillbild.ts';
import { ruttapp } from '../../../../../miljo.ts';
import type { Stillbildssvar } from '../../../../../scenrutter.ts';
import { kravScenId, lasStillbild, STORSTA_BILDKROPP } from '../../indata.ts';

const SPARAD: Stillbildssvar = { sparad: true };

// Bilden ur webbläsaren, före Lägg ut. Ett nej hindrar inget: scenen läggs då ut utan egen bild. En sparning har högst en bild.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela', indata: lasStillbild, storst: STORSTA_BILDKROPP,
    redan: async ({ tx, delar, indata: { revision } }) => (await harStillbild(tx, { sceneId: kravScenId(delar), revision }) ? svar(200, SPARAD) : null),
    forarbete: async ({ delar, indata }) => laggUppBilden(kravScenId(delar), indata),
  },
  async ({ tx, aktor, delar, indata: { revision }, forarbetat: fil }) => {
    await registreraBilden(tx, { sceneId: kravScenId(delar), revision }, fil);
    await lasOmAktor(tx, aktor);
    return svar(200, SPARAD);
  },
);
