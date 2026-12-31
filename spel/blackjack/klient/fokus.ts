// Konsolens knappar i ordning, vart fokus går, och spärren mot ett dubbeltryck som träffar fel knapp. Ren kod: Konsol.tsx mäter och flyttar.
import type { Konsolbild, Tryck } from './tryck.ts';

/** Så länge tar en knapp som hamnade där en annan stod inget pektryck. */
export const SPARR_MS = 400;

/** Pektrycket som hör till knappen som stod här nyss stoppas. Tangentbordet hålls aldrig tillbaka: där bestämmer fokus. */
export const tarEmot = ({ pekare, bytt, nu }: { pekare: boolean; bytt: number; nu: number }): boolean => !pekare || nu - bytt >= SPARR_MS;

/** En knapps yta på sidan i pixlar. x och y är hörnet uppe till vänster. */
export type Knappyta = Readonly<{ nyckel: string; x: number; y: number; b: number; h: number }>;
/** Knapparna som nu ligger, helt eller delvis, där en annan knapp låg. */
export const byttaPlats = (fore: readonly Knappyta[], efter: readonly Knappyta[]): string[] =>
  efter.filter((ny) => fore.some((gammal) => gammal.nyckel !== ny.nyckel
    && ny.x < gammal.x + gammal.b && gammal.x < ny.x + ny.b && ny.y < gammal.y + gammal.h && gammal.y < ny.y + ny.h)).map(({ nyckel }) => nyckel);

/** Knappens namn i konsolen, samma så länge den gör samma sak. */
export const knappnyckel = (tryck: Tryck): string => (tryck.slag === 'mark' ? `mark-${tryck.mark}` : tryck.slag === 'drag' ? tryck.drag : tryck.slag);

const VALEN = ['angra', 'upprepa', 'redo', 'nasta', 'lamna'] as const;
/** De öppna knapparnas namn, i den ordning de ligger. En mark som inte går att välja är inte öppen. */
export const oppnaKnappar = (konsol: Konsolbild): string[] => [
  ...konsol.marker.filter(({ valbar }) => valbar).map(({ mark }) => knappnyckel({ slag: 'mark', mark })), ...konsol.drag, ...VALEN.filter((val) => konsol[val]),
];

/**
 * Knappen som tar över fokus när en annan försvann. Den som försvann går först om den är tillbaka: efter ett avbrott får
 * Stanna aldrig bli Ta kort. Sedan Ta kort, annars den första öppna. Lämna bordet får aldrig fokus av sig självt: efter Redo
 * och Stanna är den ofta ensam kvar, och ett andra Enter hade lämnat bordet. null: fokus väntar i konsolen.
 */
export const fokusEfter = (forsvann: string, finns: readonly string[]): string | null =>
  [forsvann, 'hit'].find((nyckel) => finns.includes(nyckel)) ?? finns.find((nyckel) => nyckel !== 'lamna') ?? null;
