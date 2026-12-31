import { oppen, svar } from '@scout/grund-konton';
import { app, saknade } from '../../../miljo.ts';
import paket from '../../../package.json' with { type: 'json' };
import { lasScoutlobby } from '../../lobby/katalog.ts';

// Svarar 200 när webben lever, också utan inställningar. Vad som saknas står bara i loggen, en gång per ändring.
// 503 när lobbyn inte går att läsa: /lobby svarar 200 med ett besked också då, för en sida i Next kan inte sätta en felstatus och
// ändå rita beskedet på servern. Felets kod står i loggen. En stängd lobby är avsiktlig, och inget fel.
// varjeVard: hälsan svarar på varje adress, också när webbens egen adress saknas eller är fel, till exempel på ett
// förhandsbygge. Svaret bär inget hemligt och rutten läser ingen kaka.
let loggat = '';

export const GET = oppen(app(), { slag: 'las', varjeVard: true }, async () => {
  const borta = saknade().join(', ');
  if (borta !== loggat) {
    if (borta) console.error(`Webben är inte klar. Saknas eller är fel: ${borta}`);
    loggat = borta;
  }
  const { lage: lobby } = await lasScoutlobby(new URLSearchParams());
  return svar(lobby === 'fel' ? 503 : 200, {
    tjanst: 'webb',
    version: paket.version,
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    klar: borta === '',
    lobby,
  });
});
