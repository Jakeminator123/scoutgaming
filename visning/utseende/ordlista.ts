// Fälls var de än står i ordet: "sessionen", "spelsession" och "scenpaketet".
const OVERALLT = [
  'paket',
  'tilldelning',
  'revision',
  'session',
  'kommando',
  'commit',
  'databas',
  'kanal',
  'åtagande',
  'moment',
  'täckning',
  'version',
];

// Fälls bara i ordets början, eftersom de ryms i vanliga ord: "planera", "tankar" och "triggar".
const I_BORJAN = ['slug', 'lane', 'glb', 'rigg', 'ledger'];

// Arbetsord i studion, fällda i ordets början för alla andra. "Mottagning" går alltså överallt. stadie tar stadiet och stadier.
const STUDIONS = ['ankare', 'stadium', 'stadie', 'överlapp', 'tagning'];

/** Ord som en användare aldrig ska behöva läsa. Studion får säga dem i STUDIONS. Varje del i etapp 5 lägger sina ord i en av listorna ovan. */
export const FORBJUDNA_ORD: readonly string[] = [...OVERALLT, ...I_BORJAN, ...STUDIONS];

// \b räknar inte å, ä och ö som bokstäver, så ordets början söks med \p{L}.
const sokning = (iBorjan: readonly string[]) =>
  new RegExp(`\\p{L}*(?:${OVERALLT.join('|')})\\p{L}*|(?<![\\p{L}\\p{N}_])(?:${iBorjan.join('|')})\\p{L}*`, 'giu');
const FOR_ALLA = sokning([...I_BORJAN, ...STUDIONS]);
const FOR_STUDION = sokning(I_BORJAN);

/** Orden i texten som inte får synas, så som de står där. Med yta: 'studio' går studions egna arbetsord bra. */
export function hittaForbjudnaOrd(text: string, yta?: 'studio'): string[] {
  return text.normalize('NFC').match(yta === 'studio' ? FOR_STUDION : FOR_ALLA) ?? [];
}
