// Vad personens kort visar i varje läge. Ren kod. Läget räknas av servern, i innehall/personer.
import type { Kortlage, Personkort } from '@scout/innehall-personer/format';
import { SAMTYCKESTEXT, UTKAST } from '@scout/innehall-personer/samtyckestext';
import type { Ton } from '@scout/visning-utseende';
import { personer as ord } from '../../../texter/personer.ts';

/** Ett ja till ett utkast sparas, men räknas aldrig. Regeln står i innehall/personer. */
export const arUtkast = SAMTYCKESTEXT.version.startsWith(UTKAST);

export type Kortvisning = {
  ton: Ton;
  ord: string;
  /** Texten går bara att läsa och säga ja till medan samtycket saknas. */
  lasTexten: boolean;
  /** Filen som visar att personen har sagt ja går att lämna. */
  lamnaBevis: boolean;
  /** En dealer som redan finns går att knyta till personen. */
  knytDealer: boolean;
  /** Varför Ta emot är låst. null: personen är klar, eller på väg bort, och då finns ingen låst knapp. */
  last: string | null;
  /** Raden överst på kortet, tills något är sparat. */
  rad: string | null;
  /** Ta tillbaka samtycket. Ett ja till ett utkast syns inte i läget, så då finns knappen också när samtycket saknas. */
  taTillbaka: boolean;
};

const { lagen, taEmot, raderas, raderad } = ord;
const inget = { lasTexten: false, lamnaBevis: false, knytDealer: false, last: null, rad: null, taTillbaka: false } as const;

const VISNING: Readonly<Record<Kortlage, Kortvisning>> = {
  'samtycke-saknas': {
    ...inget, ton: 'varning', ord: lagen['samtycke-saknas'], lasTexten: true, last: taEmot.utanSamtycke,
    rad: arUtkast ? taEmot.utkast : null, taTillbaka: arUtkast,
  },
  'bevis-saknas': { ...inget, ton: 'varning', ord: lagen['bevis-saknas'], lamnaBevis: true, last: taEmot.utanBevis, taTillbaka: true },
  klar: { ...inget, ton: 'godkant', ord: lagen.klar, knytDealer: true, rad: taEmot.klar, taTillbaka: true },
  raderas: { ...inget, ton: 'neutral', ord: lagen.raderas, rad: raderas },
  raderad: { ...inget, ton: 'neutral', ord: lagen.raderad, rad: raderad },
};

/** okand: ingen vet om raderingen började. Då går det bara att öppna raderingen igen, tills servern har svarat. */
export function kortvisning(lage: Kortlage, okand = false): Kortvisning {
  const visning = VISNING[lage];
  if (!okand || lage === 'raderas' || lage === 'raderad') return visning;
  return { ...inget, ton: 'varning', ord: ord.okand.laget, rad: ord.okand.rad, taTillbaka: visning.taTillbaka };
}

/** Två personer får heta lika. Det här skiljer dem åt, och går att läsa och jämföra: slutet av personens id. */
export const beteckning = (personId: string): string => personId.slice(-6).toUpperCase();

/** De som går att välja till en docka. Heter någon annan i listan likadant står beteckningen efter namnet, också när den är vald. */
export function valbaraPersoner(personer: readonly Personkort[]): { id: string; namn: string }[] {
  const antal = new Map<string | null, number>();
  for (const { namn } of personer) antal.set(namn, (antal.get(namn) ?? 0) + 1);
  return personer.flatMap(({ id, namn, lage }) =>
    (lage === 'klar' && namn !== null ? [{ id, namn: antal.get(namn)! > 1 ? ord.medBeteckning(namn, beteckning(id)) : namn }] : []));
}
