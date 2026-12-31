// Ren kod: länken till registreringen, räknad ur lobbyns eller spelbordets egen adress. Den når webbläsaren.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { lasSpeladress } from '@scout/grund-publicering/adress';
import { hittaSida } from '../../../adress.ts';
import type { Sidvag } from '../../../sidor.ts';

const SIDAN = '/logga-in/registrera' satisfies Sidvag;
const SCOUTS_LOBBY: Sidvag = '/lobby';
const BOLAGETS_LOBBY: Sidvag = '/[bolag]';
const SPELBORDET: Sidvag = '/[bolag]/[spel]/[spelbord]';

/**
 * Bolagets egen lobby ger bolagets konto. /lobby ger Scouts, också när ett bolag är valt där: då skrivs inget bolag i länken.
 * Ett spelbord ger också bolagets, och återvägen går till bordet. Adressen säger inte om spelaren kom från Scouts lobby, och ett konto
 * hos bolaget gäller alltid vid bordet. null: adressen är inget av dem, och då visas ingen länk.
 */
export function registreringsvag(till: string | null): string | null {
  const sida = till === null ? null : hittaSida(till);
  if (!sida) return null;
  const { rad, adress } = sida;
  if (rad.vag === SCOUTS_LOBBY) return `${SIDAN}?${new URLSearchParams({ till: adress })}`;
  const bolag = rad.vag === SPELBORDET ? lasSpeladress(adress)?.bolag : rad.vag === BOLAGETS_LOBBY ? adress.split(/[/?]/)[1] : null;
  return arBolagsslug(bolag) ? `${SIDAN}?${new URLSearchParams({ bolag, till: adress })}` : null;
}
