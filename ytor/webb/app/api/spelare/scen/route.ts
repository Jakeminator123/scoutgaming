import { KontoFel, skyddad, svar } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasScenval } from '../../../[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { lasScenpaket } from '../../../[bolag]/[spel]/[spelbord]/scenpaket.ts';

// Varje nej är samma 404, så svaret säger aldrig att bordet finns. Bolaget, spelet och scenen läses ur bordet, aldrig ur adressen.
export const GET = skyddad(app(), { slag: 'las', yta: 'player', sok: ['bord', 'version'] }, async ({ tx, aktor, sok }) => {
  const val = await lasScenval(tx, aktor, { bord: sok.get('bord'), version: sok.get('version') });
  if (!val) throw new KontoFel('saknas');
  // Körs när behörighetens läsning är stängd. En scen eller en lista som inte gick att läsa ger null, aldrig ett fel i svaret.
  return async () => svar(200, await lasScenpaket(val));
});
