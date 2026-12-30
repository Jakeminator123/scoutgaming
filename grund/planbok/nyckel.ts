// Nyckeln som gör en rörelse i ledgern unik, och fingeravtrycket av rörelsens innehåll. Ren kod.
import { createHash } from 'node:crypto';
import type { Namnrymd } from './typer.ts';

/** Databasens gräns för source_key och reservation_id. */
export const LANGSTA_NYCKEL = 1024;

/** Samma text tecken för tecken varje gång. Kommandot eller klockhändelsen (identity) och effekten skiljer rörelserna åt. */
export function ledgerKey(d: {
  namespace: Namnrymd;
  roomId: string;
  actorId: string;
  identity: string;
  playerId: string;
  effect: string;
}): string {
  return JSON.stringify([d.namespace, d.roomId, d.actorId, d.identity, d.playerId, d.effect]);
}

function lasDelar(nyckel: unknown): unknown {
  if (typeof nyckel !== 'string' || nyckel.length > LANGSTA_NYCKEL) return undefined;
  try {
    return JSON.parse(nyckel);
  } catch {
    return undefined;
  }
}

/**
 * Bordet i nyckeln. TypeError om den inte är exakt en text ur ledgerKey, hör till den andra namnrymden eller gäller
 * en annan spelare. Anroparen prövar själv att bordet är låst.
 */
export function tolkaNyckel(nyckel: unknown, krav: { spelarId: string; namnrymd: Namnrymd }): { bordId: string } {
  const delar = lasDelar(nyckel);
  if (
    !Array.isArray(delar) ||
    delar.length !== 6 ||
    !delar.every((del) => typeof del === 'string' && del !== '') ||
    JSON.stringify(delar) !== nyckel ||
    delar[0] !== krav.namnrymd ||
    delar[4] !== krav.spelarId
  ) {
    throw new TypeError('Nyckeln till ledgern är ogiltig.');
  }
  return { bordId: delar[1] as string };
}

/** Samma nyckel med ett annat fingeravtryck är en annan rörelse, och den nekas. */
export const fingeravtryck = (varde: readonly (string | number | null)[]): string =>
  createHash('sha256').update(JSON.stringify(varde)).digest('hex');
