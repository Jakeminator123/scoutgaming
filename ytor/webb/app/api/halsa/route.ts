import { oppen, svar } from '@scout/grund-konton';
import { app, saknade } from '../../../miljo.ts';
import paket from '../../../package.json' with { type: 'json' };

// Svarar 200 så länge webben lever, också utan databas. Vad som saknas står bara i loggen, en gång per ändring.
// oppen() prövar värden först: på en annan adress än publikAdress() blir svaret 403, och då loggas inget.
let loggat = '';

export const GET = oppen(app(), { slag: 'las' }, async () => {
  const borta = saknade().join(', ');
  if (borta !== loggat) {
    if (borta) console.error(`Webben är inte klar. Saknas eller är fel: ${borta}`);
    loggat = borta;
  }
  return svar(200, {
    tjanst: 'webb',
    version: paket.version,
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    klar: borta === '',
  });
});
