import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { sattSpelarstatus } from '@scout/grund-planbok/konto';
import { app } from '../../../../miljo.ts';
import { lasSpelarlage } from '../../bolagskroppar.ts';

// Spärra, öppna och stäng för gott. Samma läge en gång till ger 200 och ändrar inget. Rutten rör aldrig pengar: databasen byter
// läget, loggar ut spelaren och skriver orsaken i journalen.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'spelare.sparra', indata: lasSpelarlage },
  async ({ tx, aktor, indata }) => {
    // Kontots lås före spelarens. Efteråt hade spärren och en utloggning från samma konto kunnat låsa varandra.
    await lasOmAktor(tx, aktor);
    await sattSpelarstatus(tx, { spelarId: indata.spelare, status: indata.lage, aktorId: aktor.kontoId, skal: indata.skal });
    return svar(200, { ok: true });
  },
);
