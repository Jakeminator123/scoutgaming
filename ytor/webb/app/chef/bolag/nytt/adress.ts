// Ren kod: adressen för ett nytt bolag, ur namnet, och om den duger. Formuläret och rutten läser samma.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { SIDOR } from '../../../../sidor.ts';

const LANGST = 63;
/** Bokstäver som inte går att dela i en bokstav och en accent. */
const EGNA: Readonly<Record<string, string>> = { æ: 'ae', ø: 'o', ß: 'ss', đ: 'd', ł: 'l' };
/** Namnen som en sida under /chef/bolag har. Next väljer den före bolagets sida, och då hade bolaget inte gått att öppna. */
const SIDNAMN: ReadonlySet<string | undefined> = new Set(
  SIDOR.map(({ vag }) => vag).filter((vag) => vag.startsWith('/chef/bolag/')).map((vag) => vag.split('/')[3]),
);

/** Ett förslag. Tomt när namnet inte har någon bokstav, och det kan vara upptaget: pröva med arNyAdress. */
export function adressUr(namn: string): string {
  return namn.toLowerCase().replace(/[æøßđł]/g, (tecken) => EGNA[tecken]!).normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, LANGST).replace(/-$/, '');
}

export function arNyAdress(varde: unknown): varde is string {
  return arBolagsslug(varde) && !SIDNAMN.has(varde);
}
