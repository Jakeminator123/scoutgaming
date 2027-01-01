// Prövar värd, ursprung, metod, väg och sökfrågor före databasen. Varje nej är ett KontoFel.
import { KontoFel } from './fel.ts';
import type { Begaranskrav, Sida } from './typer.ts';

const METODER: Readonly<Record<Begaranskrav['slag'], readonly string[]>> = {
  las: ['GET', 'HEAD'],
  skriv: ['POST', 'PUT', 'PATCH', 'DELETE'],
};

/** Värd och protokoll som en proxy skickar vidare ska vara appens egna. next-action är en öppen adress som ingen ser. */
function provaVard(huvuden: Headers, ursprung: string): void {
  const { host, protocol } = new URL(ursprung);
  const stammer = (namn: string, vantat: string): boolean => (huvuden.get(namn) ?? vantat) === vantat;
  if (
    !stammer('host', host) ||
    !stammer('x-forwarded-host', host) ||
    !stammer('x-forwarded-proto', protocol.slice(0, -1)) ||
    huvuden.has('next-action')
  ) {
    throw new KontoFel('nekad');
  }
}

/** En kodad eller tvetydig väg kan läsas olika av proxyn, rutten och prövningen. */
function provaVag(vag: string): void {
  if (!vag.startsWith('/') || /[%\\#]|\/\//.test(vag)) throw new KontoFel('saknas');
}

function provaSok(sok: URLSearchParams, tillatna: readonly string[]): void {
  const namn = [...sok.keys()];
  if (new Set(namn).size !== namn.length || namn.some((ett) => !tillatna.includes(ett))) throw new KontoFel('felformad');
}

/** null: webbläsaren sa inget, vilket äldre telefoner inte gör. */
const franAnnanSajt = (huvuden: Headers): boolean => ![null, 'same-origin', 'none'].includes(huvuden.get('sec-fetch-site'));

export function provaBegaran(begaran: Request, krav: Begaranskrav): { vag: string; sok: URLSearchParams } {
  const url = new URL(begaran.url);
  const { headers: huvuden } = begaran;
  // Med varjeVard prövas varken värd eller ursprung. Resten gäller som vanligt: metod, väg, sökfrågor och en annan sajt.
  const egen = krav.varjeVard !== true || krav.slag !== 'las';
  // Med annanVard prövas inte begärans egen värd. Allt under raderna gäller som vanligt, också ursprunget.
  if (egen && krav.annanVard !== true) {
    if (url.origin !== krav.ursprung) throw new KontoFel('nekad');
    provaVard(huvuden, krav.ursprung);
  } else if (huvuden.has('next-action')) {
    throw new KontoFel('nekad');
  }
  provaVag(url.pathname);
  if (url.username || url.password || url.hash) throw new KontoFel('saknas');
  if (!METODER[krav.slag].includes(begaran.method)) throw new KontoFel('fel_metod');

  const strangt = krav.slag === 'skriv' || krav.egetUrsprung === true;
  const ursprung = huvuden.get('origin');
  if (egen && (ursprung === null ? strangt : ursprung !== krav.ursprung)) throw new KontoFel('nekad');
  if (strangt ? franAnnanSajt(huvuden) : huvuden.get('sec-fetch-site') === 'cross-site') throw new KontoFel('nekad');
  provaSok(url.searchParams, krav.sok ?? []);
  return { vag: url.pathname, sok: url.searchParams };
}

/**
 * En länk från en annan sajt får öppna ett helt dokument, aldrig en ram eller en hämtning. En proxy kan skicka
 * läget cors i stället för navigate, och då får origin inte finnas.
 */
function oppnarDokument(huvuden: Headers): boolean {
  const lage = huvuden.get('sec-fetch-mode');
  return huvuden.get('sec-fetch-dest') === 'document' && (lage === 'navigate' || (lage === 'cors' && !huvuden.has('origin')));
}

const LED = /^(?!\.{1,2}$)[A-Za-z0-9._~-]+$/;
const arPlats = (led: string): boolean => led.startsWith('[');

/** Ett fast led går före en platshållare, räknat från vänster. En exakt sida går därför alltid först. */
function hittaSida(sidor: readonly Sida[], vag: string): Sida | null {
  const led = vag.split('/');
  const traffar = sidor.flatMap((sida) => {
    const monster = sida.vag.split('/');
    const passar = monster.length === led.length && monster.every((del, nr) => (arPlats(del) ? LED.test(led[nr] ?? '') : del === led[nr]));
    return passar ? [{ sida, rang: monster.map((del) => (arPlats(del) ? '1' : '0')).join('') }] : [];
  });
  return traffar.sort((a, b) => (a.rang < b.rang ? -1 : 1))[0]?.sida ?? null;
}

/** vag är sökvägen med frågan. Ger sidan ur listan. */
export function provaSidbegaran(huvuden: Headers, vag: string, krav: { ursprung: string; sidor: readonly Sida[] }): Sida {
  provaVard(huvuden, krav.ursprung);
  const ursprung = huvuden.get('origin');
  if (ursprung !== null && ursprung !== krav.ursprung) throw new KontoFel('nekad');
  if (franAnnanSajt(huvuden) && !oppnarDokument(huvuden)) throw new KontoFel('nekad');

  const delning = vag.indexOf('?');
  const stig = delning < 0 ? vag : vag.slice(0, delning);
  provaVag(stig);
  const sida = hittaSida(krav.sidor, stig);
  if (!sida || vag.includes('#')) throw new KontoFel('saknas');
  provaSok(new URLSearchParams(delning < 0 ? '' : vag.slice(delning + 1)), sida.sok);
  return sida;
}
