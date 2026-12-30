// En JSON-rad per fel, utan adresser, e-post och nycklar. Raden pekar ut stället, aldrig vem eller vad.
import { SakertFel } from '@scout/grund-databas';

const LANGSTA_TEXT = 300;
const STACKRADER = 8;
/** Felkoder som databasen, nätet och Node ger: 23505, ECONNREFUSED, ERR_INVALID_ARG_TYPE. */
const FELKOD = /^[A-Z0-9_]{3,64}$/;

/** Adresser med protokoll och e-post. Sökvägar till våra egna filer står kvar, så att stacken går att läsa. */
const utanAdresser = (text: string): string =>
  text
    .replace(/\b(?!file:|webpack-internal:)[a-z][a-z0-9+.-]*:\/\/[^\s)'"]+/gi, '[adress]')
    .replace(/[^\s@<>"'(),;:=]+@[^\s@<>"'(),;:=]+/g, '[epost]');

/** Allt som kan bära ett värde. Hellre för mycket än för litet: stacken säger ändå var felet är. */
const tvatta = (text: string): string =>
  utanAdresser(text)
    .replace(/\b(?:select\s[\s\S]*?\sfrom|insert\s+into|update\s+\S+\s+set|delete\s+from)\s[\s\S]*/i, '[sql]')
    .replace(/\b(password|passwd|pwd|token|secret|key|apikey|authorization|cookie|l[oö]senord|nyckel|kaka)(["']?\s*[=:]\s*["']?)(?:(?:bearer|basic)\s+)?\S+/gi, '$1$2[dolt]')
    .replace(/\b(bearer|basic)\s+\S+/gi, '$1 [dolt]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[dolt]')
    .replace(/\b(?:\d{1,3}(?:\.\d{1,3}){3}|(?:[\w-]+\.){2,}[a-z]{2,})(?::\d+)?/gi, '[adress]')
    .replace(/[^\s/]+:\d{2,5}\b/g, '[adress]')
    .slice(0, LANGSTA_TEXT);

type Beskrivning = { namn: string | null; kod: string | null; text: string | null; stack: string[] };

function beskriv(fel: unknown): Beskrivning {
  // SakertFel har redan bytt ut sin orsak mot en kod.
  if (typeof fel === 'string') return { namn: null, kod: FELKOD.test(fel) ? fel : null, text: null, stack: [] };
  if (typeof fel !== 'object' || fel === null) return { namn: null, kod: null, text: null, stack: [] };
  const { name, message, stack, code } = fel as Record<'name' | 'message' | 'stack' | 'code', unknown>;
  const text = typeof message === 'string' ? message : '';
  const kod = fel instanceof SakertFel ? fel.kod : typeof code === 'string' && FELKOD.test(code) ? code : null;
  // Texten står först i stacken och kan själv ha rader som börjar med "at".
  const rader = typeof stack === 'string' ? stack.slice(Math.max(0, stack.indexOf(text)) + text.length).split('\n') : [];
  return {
    namn: typeof name === 'string' ? tvatta(name).slice(0, 100) : null,
    kod,
    // Databasens och nätets fel har en kod och en text med värden eller en adress. Då räcker koden.
    text: kod !== null && !(fel instanceof SakertFel) ? null : tvatta(text),
    stack: rader.filter((rad) => /^\s+at /.test(rad)).slice(0, STACKRADER).map((rad) => utanAdresser(rad.trim()).slice(0, LANGSTA_TEXT)),
  };
}

/** vag är sökvägen. En fråga efter den tas bort. */
export function loggrad(fel: unknown, plats: { metod: string; vag: string; begaran: string }): string {
  const orsak = typeof fel === 'object' && fel !== null && 'cause' in fel ? fel.cause : undefined;
  return JSON.stringify({
    slag: 'fel',
    begaran: plats.begaran,
    metod: plats.metod.slice(0, 16),
    vag: utanAdresser(plats.vag.split(/[?#]/)[0] ?? '').slice(0, 200),
    ...beskriv(fel),
    orsak: orsak === undefined ? null : beskriv(orsak),
  });
}
