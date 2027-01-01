import { KontoFel, skyddad, svar } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasScenval } from '../../../[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { lasScenpaket } from '../../../[bolag]/[spel]/[spelbord]/scenpaket.ts';

// Varje nej är samma 404, så svaret säger aldrig att bordet finns. Bolaget, spelet och scenen läses ur bordet, aldrig ur adressen.
// En fråga utan bord eller version är 422, innan något bord läses: då säger svaret inget om något bord heller.
export const GET = skyddad(app(), { slag: 'las', yta: 'player', sok: ['bord', 'version'] }, async ({ tx, aktor, sok }) => {
  const [bord, version] = [sok.get('bord'), sok.get('version')];
  if (bord === null || version === null) throw new KontoFel('ogiltigt');
  const val = await lasScenval(tx, aktor, { bord, version });
  if (!val) throw new KontoFel('saknas');
  // Körs när behörighetens läsning är stängd. En scen eller en lista som inte gick att läsa ger null, aldrig ett fel i svaret.
  return async () => svar(200, await lasScenpaket(val));
});
