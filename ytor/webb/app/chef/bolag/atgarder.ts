// Ren kod: vilka knappar chefen har för ett spel och för bolaget i varje läge. Servern prövar varje tryck igen.
import type { Bolag } from '@scout/grund-bolag';
import type { Spel } from '@scout/grund-publicering';

export type Spelknapp = 'pausa' | 'oppna' | 'ta-bort';
export type Bolagsknapp = 'stang' | 'oppna' | 'ta-bort';

/** I ett avstängt bolag har spelen inga knappar: där är allt redan stängt, och bolaget öppnas eller tas bort som helhet. */
export function spelknappar(bolag: Bolag['lage'], { lage, pausadAv }: Pick<Spel, 'lage' | 'pausadAv'>): readonly Spelknapp[] {
  if (bolag !== 'active' || lage === 'removed') return [];
  if (lage === 'live') return ['pausa', 'ta-bort'];
  // Ett spel som inte är öppnat öppnar bolaget själv. Tas dealern bort går spelet aldrig att öppna igen.
  return lage === 'paused' && pausadAv !== 'erasure' ? ['oppna', 'ta-bort'] : ['ta-bort'];
}

/** Bolaget stängs alltid först. Scouts eget går varken att stänga eller ta bort. */
export function bolagsknappar({ lage, hus }: Pick<Bolag, 'lage' | 'hus'>): readonly Bolagsknapp[] {
  if (hus || lage === 'removed') return [];
  return lage === 'active' ? ['stang'] : ['oppna', 'ta-bort'];
}
