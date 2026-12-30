import { oppen, svar } from '@scout/grund-konton';
import { app, saknade } from '../../../miljo.ts';
import paket from '../../../package.json' with { type: 'json' };

// Svarar 200 så länge webben lever, också utan databas. Vad som saknas står bara i loggen, en gång per ändring.
// varjeVard: hälsan svarar på varje adress, också när webbens egen adress saknas eller är fel, till exempel på ett
// förhandsbygge. Svaret bär inget hemligt och rutten läser ingen kaka.
let loggat = '';

export const GET = oppen(app(), { slag: 'las', varjeVard: true }, async () => {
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
