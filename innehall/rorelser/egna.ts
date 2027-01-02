// En dealers egen rörelse som fil: id:n, formen och läsningen. Intern: ./lagring släpper ut det som andra får använda.
//
// Filen bär hela rörelsen, för databasen har ingen kolumn för landningen, spåret eller receptet. En sparad fil ändras aldrig. Ändras
// något i hur den skrivs höjs FORM, och läsningen ska fortfarande ta de gamla.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { type Fil, filsokvag } from '@scout/grund-filer';
import type { Rorelse } from './format.ts';
import { provaRorelse } from './kontroll.ts';
import { arRattKallhand, sparadKallhand } from './paket/delning.ts';
import { Paketfel } from './paket/las.ts';

const FORM = 1;
const EGENTYP = 'application/json';
/** 16 MiB. */
export const STORSTA_EGENFIL = 16 * 1024 * 1024;
/** Alltid samma ord, i raden och i filen. Direktivet och en persons namn står aldrig här. */
export const EGET_NAMN = 'Egen rörelse';

export type Egenrorelse = { readonly id: string; readonly version: 1; readonly dealerId: string; readonly filId: string; readonly rorelse: Rorelse };
/** Det som databasen vet om den senaste versionen. */
export type Egenrad = Pick<Rorelse, 'id' | 'version' | 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning' | 'fran' | 'till' | 'bilderPerSekund' | 'handbyte'>
  & { readonly rutor: number; readonly filId: string };

const avtryck = (innehall: string | Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

/** Ett uuid av version 8, som paketets filer har. Samma delar ger alltid samma id. */
function idUr(...delar: readonly string[]): string {
  const hash = avtryck(JSON.stringify(['scout/egen-rorelse', ...delar]));
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}

/**
 * Rörelsen med sitt eget id, som räknas bara ur nyckeln: då möter ett omförsök med annat innehåll samma rad och nekas. Källhanden
 * står bara kvar när den inte är handen närmast före, i filen som i raden.
 */
export function egenUr(nyckel: string, dealerId: string, rorelse: Rorelse): Egenrorelse {
  const id = idUr('rorelse', nyckel);
  const { franHand, ...resten } = rorelse;
  // En felaktig källhand följer med, så att kontrollen nekar den.
  const ur = arRattKallhand({ handling: rorelse.handling, mal: rorelse }) ? sparadKallhand(rorelse) : franHand;
  return { id, version: 1, dealerId, filId: idUr('fil', id), rorelse: { ...resten, ...(typeof ur === 'number' && { franHand: ur }), id, version: 1, namn: EGET_NAMN } };
}

/** Fälten i bokstavsordning, så att samma rörelse alltid ger samma fil. */
const sorterat = (_: string, v: unknown): unknown =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v;

/** Filens innehåll och rad. Personens märke gör att raderingen av personen hittar den. */
export function egenfil({ filId: id, rorelse }: Egenrorelse, personId: string | null): { innehall: Uint8Array; fil: Fil & { store: 'blob' } } {
  const innehall = Buffer.from(JSON.stringify({ form: FORM, rorelse }, sorterat));
  const sha256 = avtryck(innehall);
  return {
    innehall,
    fil: {
      id, slag: 'rorelser', store: 'blob', path: filsokvag('rorelser', id, sha256, EGENTYP), sha256, bytes: innehall.byteLength, contentType: EGENTYP, personId,
    },
  };
}

const arPost = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Det av rörelsen som också står i raden. Källhanden står sist, och bara när den finns. */
const radensDel = (r: Omit<Egenrad, 'rutor' | 'filId'>, rutor: number): unknown => [
  r.id, r.version, r.handling, r.plats, r.hand, r.kort, r.riktning, r.fran.namn, r.fran.version, r.till.namn, r.till.version, r.bilderPerSekund, r.handbyte, rutor,
  ...(r.franHand === undefined ? [] : [r.franHand]),
];

/**
 * Filens rörelse, prövad mot formen och mot raden som `lasEgna` gav. Ett nej är ett Paketfel och bär aldrig text ur filen, inte
 * heller kontrollens brister: de kan nämna ett fält som filen har hittat på.
 */
export function lasEgenfil(innehall: Uint8Array, rad: Egenrad): Rorelse {
  if (innehall.byteLength > STORSTA_EGENFIL) throw new Paketfel('Rörelsefilen är för stor.');
  let v: unknown;
  try {
    v = JSON.parse(Buffer.from(innehall.buffer, innehall.byteOffset, innehall.byteLength).toString('utf8'));
  } catch {
    throw new Paketfel('Rörelsefilen är inte giltig JSON.');
  }
  if (!arPost(v) || v['form'] !== FORM || Object.keys(v).length !== 2) throw new Paketfel('Rörelsefilen har en annan form.');
  if (provaRorelse(v['rorelse']).length > 0) throw new Paketfel('Rörelsen i filen håller inte kontrollen.');
  const rorelse = v['rorelse'] as Rorelse;
  if (!isDeepStrictEqual(radensDel(rorelse, rorelse.spar.frames.length), radensDel(rad, rad.rutor))) {
    throw new Paketfel('Rörelsefilen hör till en annan rörelse.');
  }
  return rorelse;
}
