// Dealerworkerns logg: en rad JSON per händelse, utan radslut. Varje fält prövas när den kör, för ett fel kan bära ett namn
// eller en adress förbi typen. Det som inte står i listan blir okant, och ett fält som inte finns här skrivs inte alls.
import { JOBBLAGEN, JOBBTYPER } from '@scout/grund-jobb/typer';
import { HANDELSER, type Logg, LOGGKODER } from './typer.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const iLista = (lista: readonly string[]) => (varde: unknown): boolean => typeof varde === 'string' && lista.includes(varde);
const arTal = (varde: unknown): boolean => Number.isSafeInteger(varde) && (varde as number) >= 0;

const FALT: Readonly<Record<keyof NonNullable<Parameters<Logg>[1]>, (varde: unknown) => boolean>> = {
  jobb: (varde) => typeof varde === 'string' && UUID.test(varde),
  typ: iLista(JOBBTYPER),
  forsok: arTal,
  lage: iLista(JOBBLAGEN),
  kod: iLista(LOGGKODER),
  antal: arTal,
};

export function skapaLogg(skriv: (rad: string) => void, nu: () => Date = () => new Date()): Logg {
  return (handelse, falt) => {
    const rad: Record<string, unknown> = { tid: nu().toISOString(), handelse: iLista(HANDELSER)(handelse) ? handelse : 'okant' };
    for (const [namn, duger] of Object.entries(FALT)) {
      const varde: unknown = falt?.[namn as keyof typeof FALT];
      if (varde !== undefined) rad[namn] = duger(varde) ? varde : 'okant';
    }
    skriv(JSON.stringify(rad));
  };
}
