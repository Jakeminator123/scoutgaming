import { oppen, svar } from '@scout/grund-konton';
import { app, saknadeMedLogg } from '../../../miljo.ts';
import paket from '../../../package.json' with { type: 'json' };
import { lasLobbylage } from '../../lobby/katalog.ts';

// Svarar 200 när webben lever, också utan inställningar. Vad som saknas står bara i loggen, en gång per ändring och process.
// 503 när lobbyn inte går att läsa: felets kod står i loggen. Lobbyns egna sidor svarar då 500, se delar/felstatus.ts.
// En stängd lobby är avsiktlig, och inget fel.
// varjeVard: hälsan svarar på varje adress, också när webbens egen adress saknas eller är fel, till exempel på ett
// förhandsbygge. Svaret bär inget hemligt och rutten läser ingen kaka.
export const GET = oppen(app(), { slag: 'las', varjeVard: true }, async () => {
  const borta = saknadeMedLogg();
  const lobby = await lasLobbylage();
  return svar(lobby === 'fel' ? 503 : 200, {
    tjanst: 'webb',
    version: paket.version,
    commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
    klar: borta.length === 0,
    lobby,
  });
});
