// Svaren och deras huvuden. Gör om varje fel till en säker kod.
import { SakertFel, saktDatabasfel } from '@scout/grund-databas';
import { KontoFel } from './fel.ts';
import type { Svar } from './typer.ts';

const CACHE = 'private, no-store';
const SKYDDSHUVUDEN = {
  'Cache-Control': CACHE,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
} as const;

/** Innehållet i varje svar som är byggt här. Ett objekt med samma form saknas i listan och skickas aldrig. */
const INNEHALL = new WeakMap<Svar, () => Response>();

function nyttSvar(status: number, bygg: () => Response): Svar {
  const nytt: Svar = Object.freeze({ status });
  INNEHALL.set(nytt, bygg);
  return nytt;
}

/** data blir JSON direkt, så att något som inte går att skicka syns före commit. Utan data går bara 204. */
export function svar(status: number, data: unknown, val: { kakor?: readonly string[] } = {}): Svar {
  const tomt = status === 204;
  const kropp = tomt ? null : JSON.stringify(data);
  if (kropp === undefined || !Number.isInteger(status) || status < 200 || status > 599) throw new KontoFel('lagring');
  const huvuden = new Headers(SKYDDSHUVUDEN);
  if (!tomt) huvuden.set('Content-Type', 'application/json; charset=utf-8');
  for (const kaka of val.kakor ?? []) huvuden.append('Set-Cookie', kaka);
  return nyttSvar(status, () => new Response(kropp, { status, headers: huvuden }));
}

/**
 * Behåller kroppen och filens egna huvuden, lägger på skyddshuvudena och tar bort Set-Cookie.
 * En fil som redan är privat får behålla sin egen cacheregel. Annars laddas varje film om varje gång.
 */
export function filsvar(farligt: Response): Svar {
  if (farligt.bodyUsed || farligt.body?.locked) throw new KontoFel('lagring');
  const huvuden = new Headers(farligt.headers);
  huvuden.delete('Set-Cookie');
  const egen = (huvuden.get('Cache-Control') ?? '').toLowerCase().split(',').map((del) => del.trim());
  const privat = egen.includes('private') && !egen.some((del) => del === 'public' || del.startsWith('s-maxage'));
  for (const [namn, varde] of Object.entries(SKYDDSHUVUDEN)) {
    if (namn !== 'Cache-Control' || !privat) huvuden.set(namn, varde);
  }
  const { status, statusText } = farligt;
  return nyttSvar(status, () => new Response(farligt.body, { status, statusText, headers: huvuden }));
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Kastar för ett svar som svar() eller filsvar() inte har byggt. */
export function somResponse(fardigt: Svar): Response {
  const bygg = INNEHALL.get(fardigt);
  if (!bygg) throw new KontoFel('lagring');
  return bygg();
}

/** Ett SakertFel som det är, ett databasfel genom saktDatabasfel, allt annat lagring. */
export function sakert(fel: unknown): SakertFel {
  if (fel instanceof SakertFel) return fel;
  const kod = typeof fel === 'object' && fel !== null && 'code' in fel ? fel.code : undefined;
  // En felkod ur PostgreSQL har alltid fem tecken.
  return typeof kod === 'string' && /^[0-9A-Z]{5}$/.test(kod) ? saktDatabasfel(fel) : new KontoFel('lagring', { orsak: fel });
}

/** Bara koden och begärans id. Texten i felet lämnar aldrig servern. */
export function felsvar(fel: unknown, begaran: string): Response {
  const nej = sakert(fel);
  const ut = somResponse(svar(nej.status, { kod: nej.kod, begaran }));
  if (nej instanceof KontoFel && nej.vanta !== undefined) ut.headers.set('Retry-After', String(Math.max(1, Math.ceil(nej.vanta))));
  return ut;
}
