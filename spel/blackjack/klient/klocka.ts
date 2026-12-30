// Serverns tid i webbläsaren, och när ett kort, en tur och ett utfall får synas.
// Ren kod: den lokala tiden skickas in. Tiderna är millisekunder på serverns klocka.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { RORELSETIDER } from '@scout/spel-blackjack/kontrakt/tider';

export type Klocka = { stall(serverNow: number, mottaget: number): void; borjaOm(): void; nu(): number };

/**
 * lokalt ger webbläsarens tid. Den får inte gå bakåt, så den som anropar väljer en klocka som bara räknar uppåt.
 * Skillnaden är serverNow minus tiden då svaret kom. Svaret har alltid varit på väg en stund, så den största skillnaden
 * är den närmaste. Därför får den bara växa, och då går nu() aldrig bakåt.
 * borjaOm() hör till en ny anslutning: nästa svar ersätter skillnaden, också bakåt. Tills det har kommit gäller den gamla,
 * för läget från den förra anslutningen ligger kvar på skärmen.
 */
export function skapaKlocka(lokalt: () => number): Klocka {
  let skillnad = 0;
  let ersatts = true;
  return {
    stall(serverNow, mottaget) {
      const ny = serverNow - mottaget;
      if (!Number.isFinite(ny) || !(ersatts || ny > skillnad)) return;
      skillnad = ny;
      ersatts = false;
    },
    borjaOm() { ersatts = true; },
    nu: () => lokalt() + skillnad,
  };
}

/** vand är sant när dealerns dolda kort vänds. */
export type Korttid = { shoeDraw: number; vand: boolean; syns: number };

/**
 * När planens kort får synas, i planens ordning. Bordets egna tal följer inte med i läget, så planens längd delas i samma
 * förhållande som RORELSETIDER. Det sista kortet ligger på endAt. En vändning får samma tid som kortet före den, så den
 * kommer aldrig efter dealerns extrakort.
 */
export function korttider({ startAt, endAt, events }: Presentation): readonly Korttid[] {
  const { leadMs, cardMs } = RORELSETIDER;
  const antal = events.filter(({ type }) => type === 'deal').length;
  const efter = (kort: number): number => startAt + Math.ceil(((leadMs + kort * cardMs) * (endAt - startAt)) / (leadMs + antal * cardMs));
  const tider: Korttid[] = [];
  let givna = 0;
  for (const h of events) {
    if (h.type === 'deal') tider.push({ shoeDraw: h.shoeDraw, vand: false, syns: efter(++givna) });
    else if (h.type === 'reveal') tider.push({ shoeDraw: h.shoeDraw, vand: true, syns: efter(givna) });
  }
  return tider;
}

/** Någon vid bordet får välja nu: ett drag eller försäkringen. Vems tur det är står i läget. */
export function turOppen({ phase, round, plan, actionDeadline }: Bordslage, nu: number): boolean {
  return phase === 'round' && (round?.phase === 'decisions' || round?.phase === 'insurance')
    && plan !== null && nu >= plan.turnAt && actionDeadline !== null && nu < actionDeadline;
}

/** Läget bär händernas resultat redan medan dealerns sista kort delas. Före den här tiden får inget av det synas. */
export function utfallSyns({ phase, plan }: Bordslage, nu: number): boolean {
  return phase === 'settled' && plan !== null && nu >= plan.endAt;
}

/** Den närmaste tiden efter nu då något på skärmen kan ändras utan att servern säger något. null när inget väntar. */
export function nastaTid({ deadline, actionDeadline, plan: bordsplan, me }: Bordslage, plan: Presentation | null, nu: number): number | null {
  const tider = [
    deadline, actionDeadline, bordsplan?.turnAt, bordsplan?.endAt, me.pausedUntil, ...(plan ? korttider(plan).map(({ syns }) => syns) : []),
  ].filter((tid): tid is number => typeof tid === 'number' && tid > nu);
  return tider.length > 0 ? Math.min(...tider) : null;
}
