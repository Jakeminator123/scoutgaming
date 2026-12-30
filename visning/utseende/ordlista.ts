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
const I_BORJAN = ['slug', 'lane', 'glb', 'rigg', 'ankare', 'ledger'];

/** Ord som en användare aldrig ska behöva läsa. Varje del i etapp 5 lägger sina ord i en av listorna ovan. */
export const FORBJUDNA_ORD: readonly string[] = [...OVERALLT, ...I_BORJAN];

// \b räknar inte å, ä och ö som bokstäver, så ordets början söks med \p{L}.
const SOKNING = new RegExp(
  `\\p{L}*(?:${OVERALLT.join('|')})\\p{L}*|(?<![\\p{L}\\p{N}_])(?:${I_BORJAN.join('|')})\\p{L}*`,
  'giu',
);

/** Orden i texten som inte får synas, så som de står där. */
export function hittaForbjudnaOrd(text: string): string[] {
  return text.normalize('NFC').match(SOKNING) ?? [];
}
