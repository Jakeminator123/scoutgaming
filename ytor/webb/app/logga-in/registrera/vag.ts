// Ren kod: länken till registreringen, räknad ur lobbyns egen adress. Den når webbläsaren.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { hittaSida } from '../../../adress.ts';
import type { Sidvag } from '../../../sidor.ts';

const SIDAN = '/logga-in/registrera' satisfies Sidvag;
const SCOUTS_LOBBY: Sidvag = '/lobby';
const BOLAGETS_LOBBY: Sidvag = '/[bolag]';

/**
 * Bolagets egen lobby ger bolagets konto. /lobby ger Scouts, också när ett bolag är valt där: då skrivs inget bolag i länken.
 * null: adressen är ingen lobby, och då visas ingen länk. Ett spelbord räknas inte, för det säger inte vilken lobby spelaren kom från.
 */
export function registreringsvag(till: string | null): string | null {
  const sida = till === null ? null : hittaSida(till);
  if (!sida) return null;
  const { rad, adress } = sida;
  if (rad.vag === SCOUTS_LOBBY) return `${SIDAN}?${new URLSearchParams({ till: adress })}`;
  const [, bolag] = adress.split(/[/?]/);
  return rad.vag === BOLAGETS_LOBBY && arBolagsslug(bolag) ? `${SIDAN}?${new URLSearchParams({ bolag, till: adress })}` : null;
}
