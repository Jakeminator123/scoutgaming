// Vad kedjan säger om hur skon stängdes, oberoende av beviset självt. Ren kod.
// Ett avtryck av beviset räcker inte: antalet boxar i stängningen måste stämma med den betalda starten som utlöste bytet.
import { GENESIS, type Kedjerad, verifyChain } from '@scout/grund-spelbord/portar';
import { SHOE_RESERVE_POLICY } from '../karna/sko.ts';
import type { Stangningsbevis } from '../karna/skobevis.ts';

/** Ett id i kedjans payload. */
export const arId = (varde: unknown): varde is string => typeof varde === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(varde);
/** Ett nummer på en rad i kedjan, eller på en spelversion. */
export const arNummer = (varde: unknown): varde is number => Number.isSafeInteger(varde) && (varde as number) > 0;

/** Radens innehåll, eller null när texten inte är ett JSON-objekt. */
export function innehall(rad: Pick<Kedjerad, 'payload'>): Record<string, unknown> | null {
  try {
    const varde: unknown = JSON.parse(rad.payload);
    return typeof varde === 'object' && varde !== null && !Array.isArray(varde) ? (varde as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Raderna som säger att just den skon stängdes. */
export const stangningar = (rader: readonly Kedjerad[], skoId: string): readonly Kedjerad[] =>
  rader.filter((rad) => rad.type === 'shoe.closed' && innehall(rad)?.shoeId === skoId);

/**
 * Håller hasharna genom stycket? Det räknas om från hashen som första raden säger ligger före. Bara kedjans rad 1 börjar från
 * GENESIS, och ingen annan rad får säga att den gör det.
 */
export function stycketHaller(rader: readonly Kedjerad[]): boolean {
  const [forsta] = rader;
  return verifyChain(rader, !forsta || forsta.seq === 1 ? GENESIS : forsta.previousHash).ok;
}

/**
 * Bär stycket hela skons liv? Börjar det vid kedjans rad 1 saknas inget före det. Annars ska det ha raderna som öppnade och
 * stängde skon, och orsaken till var och en av skons rader. Skons id läses ur texten som hashas, aldrig ur en kolumn.
 */
export function tackerLivet(rader: readonly Kedjerad[], bordId: string, skoId: string): boolean {
  const [forsta] = rader;
  if (!forsta) return false;
  if (forsta.seq === 1) return true;
  const egna = rader.filter((rad) => rad.room === bordId && innehall(rad)?.shoeId === skoId);
  return ['shoe.opened', 'shoe.closed'].every((type) => egna.some((rad) => rad.type === type))
    && egna.every((rad) => rad.parent === null || rad.parent >= forsta.seq);
}

/** Startar raden en runda: den sista klar-tryckningen, eller klockan som stänger fönstret. */
export const arUtlosare = (rad: Kedjerad): boolean =>
  rad.type === 'player.ready' || (rad.type === 'table.tick' && innehall(rad)?.kind === 'window.close');

type Insatsrad = { main: number; pp: number; tp: number };
const arInsatser = (varde: unknown): varde is Insatsrad[] =>
  Array.isArray(varde) && varde.length === 7
  && varde.every((insats: Partial<Insatsrad> | null) =>
    insats && [insats.main, insats.pp, insats.tp].every((belopp) => Number.isSafeInteger(belopp) && belopp! >= 0)
    && (insats.main! > 0 || (insats.pp === 0 && insats.tp === 0)));
const belopp = (insatser: readonly Insatsrad[]): string => JSON.stringify(insatser.map(({ main, pp, tp }) => [main, pp, tp]));
const arLedgerId = (varde: unknown): boolean => (typeof varde === 'string' && varde.length > 0) || arNummer(varde);

/**
 * complete: raderna är hela stycket där skon levde. Annars blir svaret incomplete, liksom när en rad saknas. Rader som säger
 * emot varandra ger failed. Läser rundan efter stängningen, så svaret finns först när hela skobytet är skrivet.
 */
export function shoeClosingEvidence(
  rader: readonly Kedjerad[], bordId: string, skoId: string, { complete }: { complete: boolean },
): Stangningsbevis {
  const saknas: Stangningsbevis = { status: 'incomplete' };
  const ogiltig: Stangningsbevis = { status: 'failed' };
  if (!stycketHaller(rader)) return ogiltig;
  if (!complete) return saknas;

  const stangda = stangningar(rader, skoId);
  const [stangd] = stangda;
  if (!stangd) return saknas;
  if (stangda.length !== 1) return ogiltig;
  const avslut = innehall(stangd)?.closure as Record<string, unknown> | null | undefined;
  if (avslut == null) return saknas;
  const { proofDigest, reason, policy, boxes, nextShoeId, nextRoundId, triggerEvent } = avslut;
  if (stangd.room !== bordId || typeof proofDigest !== 'string' || !/^[a-f0-9]{64}$/.test(proofDigest)
    || (reason !== 'cut-card' && reason !== 'round-reserve') || policy !== SHOE_RESERVE_POLICY
    || !arId(nextShoeId) || nextShoeId === skoId || !arId(nextRoundId) || !arNummer(triggerEvent)
    || stangd.parent !== triggerEvent || stangd.roundId !== null) return ogiltig;

  const utlosare = rader.find((rad) => rad.seq === triggerEvent);
  if (!utlosare) return saknas;
  if (utlosare.room !== bordId || utlosare.seq >= stangd.seq || !arUtlosare(utlosare)) return ogiltig;

  const starter = rader.filter((rad) => rad.type === 'engine.start' && rad.roundId === nextRoundId);
  const [start] = starter;
  if (!start) {
    // Har rundan andra rader, eller startade något annat ur den nya skon, är starten inte bara borta.
    const motsagd = rader.some((rad) => (rad.type.startsWith('engine.') && rad.roundId === nextRoundId)
      || (rad.type === 'engine.start' && rad.parent === utlosare.seq && innehall(rad)?.shoeId === nextShoeId));
    return motsagd ? ogiltig : saknas;
  }
  const dragning = innehall(start);
  const orsak = (dragning?.cause as { eventId?: unknown } | null | undefined)?.eventId;
  if (starter.length !== 1 || start.room !== bordId || !dragning || dragning.shoeId !== nextShoeId
    || start.parent !== utlosare.seq || start.seq <= stangd.seq || (orsak !== undefined && orsak !== utlosare.seq)) return ogiltig;

  const rundor = rader.filter((rad) => rad.room === bordId && rad.type === 'round.started' && innehall(rad)?.triggerEvent === utlosare.seq);
  const oppningar = rader.filter((rad) => rad.type === 'shoe.opened' && innehall(rad)?.shoeId === nextShoeId);
  const [runda] = rundor;
  const [oppning] = oppningar;
  if (!runda || !oppning) return saknas;
  if (rundor.length !== 1 || oppningar.length !== 1
    || runda.seq <= utlosare.seq || runda.seq >= stangd.seq || (runda.roundId !== null && runda.roundId !== start.roundId)
    || oppning.room !== bordId || oppning.seq <= stangd.seq || oppning.seq >= start.seq || innehall(oppning)?.policy !== policy) return ogiltig;

  // Boxarna räknas ur den betalda starten och ska vara desamma som när rundan låstes. En dragning per spelare, var och en en gång.
  const { bets: planerade, owners } = innehall(runda) ?? {};
  const { bets, ledgerIds } = dragning;
  if (!arInsatser(bets) || !arInsatser(planerade) || belopp(bets) !== belopp(planerade)
    || !Array.isArray(owners) || owners.length !== 7 || !Array.isArray(ledgerIds)) return ogiltig;
  const satsade = bets.flatMap((insats, box) => (insats.main > 0 ? [box] : []));
  const agare = satsade.map((box): unknown => owners[box]);
  if (satsade.length < 1 || satsade.length !== boxes || agare.some((vem) => typeof vem !== 'string' || vem === '')
    || ledgerIds.length !== new Set(agare).size || !ledgerIds.every(arLedgerId)
    || new Set(ledgerIds.map(String)).size !== ledgerIds.length) return ogiltig;
  return { status: 'verified', proofDigest, reason, policy, boxes };
}
