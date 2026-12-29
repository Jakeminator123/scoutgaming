// Så blir databasens tal till tal i koden. Drivrutinens förval ger text för int8 och flyttal för listor av numeric.
import { types } from 'pg';

const INT8 = 20;
const INT8_LISTA = 1016;
const NUMERIC_LISTA = 1231;
const TEXT_LISTA = 1009;

type Tolk = (text: string) => unknown;

/** Går talet inte att återge exakt är det ett fel, aldrig en avrundning. */
function tolkaHeltal(text: string): number {
  const tal = Number(text);
  if (!Number.isSafeInteger(tal)) throw new RangeError('Ett heltal ur databasen går inte att återge exakt');
  return tal;
}

const tolkaLista = (del: unknown): unknown => {
  if (Array.isArray(del)) return del.map(tolkaLista);
  return del === null ? null : tolkaHeltal(String(del));
};

/** Pekar ut en tolk per typ, som drivrutinen vill ha det. numeric är text, också i en lista. */
export const RADTOLKAR = {
  getTypeParser(typ: number, format?: 'text' | 'binary'): Tolk {
    const forval = (nummer: number) => types.getTypeParser(nummer, format as 'text') as Tolk;
    if (format === 'binary') return forval(typ);
    if (typ === INT8) return tolkaHeltal;
    if (typ === INT8_LISTA) return (text) => tolkaLista(forval(INT8_LISTA)(text));
    return forval(typ === NUMERIC_LISTA ? TEXT_LISTA : typ);
  },
};
