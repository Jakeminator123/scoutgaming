// Öppna och pausa ett spel. Ett nytt spel kan också öppnas av publiceringen, som då skriver läget med sparaLage.
import type { Aktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import type { Spel } from '../typer.ts';
import { kravNyckel, kravRevision, kravSpel, oppnaBolag, sparaSpel } from './gemensamt.ts';

/**
 * Bolaget häver aldrig Scouts paus, och ingen häver pausen erasure här: den byts mot pausen före raderingen först när
 * publiceraVersion ger spelet en annan dealer. Scout tar över bolagets paus, men bolaget aldrig Scouts. Samma läge igen ändrar
 * inget. En gammal revision är inaktuell också när läget redan stämmer.
 */
export async function sattLage(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; gameId: string; lage: 'live' | 'paused'; expectedRevision: number; requestId: string },
): Promise<Spel> {
  const { lage } = begaran;
  // Värdet kan komma ur en kropp. removed sätts bara av borttagningen.
  if (lage !== 'live' && lage !== 'paused') throw new PubliceringsFel('ogiltigt');
  const requestId = kravNyckel(begaran.requestId);
  await oppnaBolag(tx, aktor, begaran.operatorId, 'spel.lage');
  const spel = await kravSpel(tx, begaran);
  kravRevision(spel, begaran.expectedRevision);

  if (spel.version === null) throw new PubliceringsFel('opublicerat');
  if (spel.pausadAv === 'erasure') throw new PubliceringsFel('radering_paus');
  const vem = aktor.slag === 'scout' ? 'scout' : 'operator';
  const scoutsPaus = spel.pausadAv === 'scout';
  if (lage === 'live' && scoutsPaus && vem !== 'scout') throw new PubliceringsFel('scout_paus');
  if (lage === spel.lage && (lage === 'live' || scoutsPaus || spel.pausadAv === vem)) return spel;

  return sparaLage(tx, aktor, spel, lage, lage === 'paused' ? vem : null, requestId);
}

/** Skriver läget och raden i journalen. Prövar inget: anroparen har redan avgjort att läget får bytas. */
export function sparaLage(
  tx: Tx, aktor: Aktor, spel: Spel, lage: 'live' | 'paused', pausadAv: Spel['pausadAv'], requestId: string,
): Promise<Spel> {
  return sparaSpel(tx, aktor, spel, { lage, pausadAv }, {
    handling: lage === 'live' ? 'game.opened' : 'game.paused',
    detalj: { lage: { fran: spel.lage, till: lage }, pausadAv: { fran: spel.pausadAv, till: pausadAv } },
    requestId,
  });
}
