// Webbens egna frågor till spelservern, ställda från servern: svarar den, stämmer bokföringen, och vilka kortlekar har bordet?
// Anropas i rita, när sidans transaktion är stängd. Inget här kastar: sidan ritas också när spelservern är borta eller äldre.
import { type Ingress, signera } from '@scout/grund-ingress';
import { type Bokkontroll, tolkaBokkontroll } from '@scout/grund-planbok/bokkontroll';
import { type Skobevissvar, tolkaSkobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { lasKoppling } from '../ingress.ts';
import { egnaKakor } from '../kakor.ts';

/** Bara för prov. ms är den längsta tiden för hela svaret, också kroppen. */
export type Anropsdelar = { hamta: typeof fetch; koppling: () => Ingress | null; ms: number };

/** saknas: bordet eller kortleken finns inte för den som frågar. olast: det gick inte att få veta. */
export type Kortlekssvar = { slag: 'last'; svar: Skobevissvar } | { slag: 'saknas' } | { slag: 'olast' };

/** Ytorna som får läsa kortlekarna. En rutt hos spelservern läser bara sin egen ytas kaka. */
export type Kortleksyta = 'scout' | 'operator';
const VAGAR: Readonly<Record<Kortleksyta, string>> = { scout: 'skobevis', operator: 'bolagsbevis' };

/** Samma väg från servern och från webbläsaren. skoId null: bara listan. */
export const kortleksvag = (yta: Kortleksyta, bordId: string, skoId: string | null): string =>
  `/api/shared-room/${bordId}/${VAGAR[yta]}${skoId === null ? '' : `?sko=${skoId}`}`;

/** Sant bara när spelservern själv säger att den lever och tar emot insatser. Anropet är osignerat. */
export async function spelservernSvarar(delar: Partial<Anropsdelar> = {}): Promise<boolean> {
  const svar = await fraga('Hälsan', { vag: '/halsa', huvuden: () => new Headers() }, { ms: 1500, ...delar });
  if (!svar) return false;
  const { lever, klar } = falten(svar.kropp);
  if (svar.status === 200 && lever === true && klar === true) return true;
  return nej('Hälsan', 'inte_klar', svar.status, false);
}

/** Den senaste kontrollen av bokföringen, för chefen. null: det gick inte att få veta, till exempel för att spelservern är äldre. */
export async function hamtaBokkontroll(huvuden: Headers, delar: Partial<Anropsdelar> = {}): Promise<Bokkontroll | null> {
  const svar = await fraga(
    'Bokföringen', { vag: '/api/drift/bocker', huvuden: (ingress) => signera(baraKakan(huvuden, 'scout'), ingress) }, { ms: 1500, ...delar },
  );
  if (!svar) return null;
  if (svar.status !== 200) return nej('Bokföringen', 'fel_status', svar.status, null);
  return tolkaBokkontroll(svar.kropp) ?? nej('Bokföringen', 'trasigt_svar', svar.status, null);
}

/** Listan över bordets kortlekar, och redovisningen av den valda. huvuden är sidans, och bara ytans egen kaka går vidare. */
export async function hamtaKortlekar(
  { yta, huvuden, bordId, skoId }: { yta: Kortleksyta; huvuden: Headers; bordId: string; skoId: string | null },
  delar: Partial<Anropsdelar> = {},
): Promise<Kortlekssvar> {
  const olast = (kod: string, status: number): Kortlekssvar => nej('Kortlekarna', kod, status, { slag: 'olast' });
  const svar = await fraga(
    'Kortlekarna',
    { vag: kortleksvag(yta, bordId, skoId), huvuden: (ingress) => signera(baraKakan(huvuden, yta), ingress) },
    { ms: 5000, ...delar },
  );
  if (!svar) return { slag: 'olast' };
  // Ett 404 utan koden kommer från värden framför spelservern, och säger inget om bordet.
  if (svar.status === 404 && falten(svar.kropp).kod === 'saknas') return { slag: 'saknas' };
  if (svar.status !== 200) return olast('fel_status', svar.status);
  const last = tolka(svar.kropp);
  if (!last) return olast('trasigt_svar', svar.status);
  // Ett svar om en annan kortlek får aldrig visas som svaret på den här.
  return (last.vald?.skoId ?? null) === skoId ? { slag: 'last', svar: last } : olast('fel_kortlek', svar.status);
}

// Inre -----------------------------------------------------------------------------------------------------------

type Svar = { status: number; kropp: unknown };

/** Allt annat i begäran stannar här: spelservern behöver bara veta vem som frågar. */
function baraKakan(huvuden: Headers, yta: Kortleksyta): Headers {
  const kaka = egnaKakor(huvuden, [yta]).get('cookie');
  return new Headers(kaka === null ? {} : { cookie: kaka });
}

/** null: ingen koppling, eller inget helt svar i tid. En omdirigering är ett fel, så hemligheten når aldrig en annan adress. */
async function fraga(
  vad: string,
  { vag, huvuden }: { vag: string; huvuden: (ingress: Ingress) => Headers },
  { hamta = fetch, koppling = lasKoppling, ms }: Partial<Anropsdelar> & Pick<Anropsdelar, 'ms'>,
): Promise<Svar | null> {
  try {
    const ingress = koppling();
    if (!ingress) return null;
    const svar = await hamta(new URL(vag, ingress.spelserverAdress), {
      headers: huvuden(ingress), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(ms),
    });
    return { status: svar.status, kropp: lasJson(await svar.text()) };
  } catch (fel) {
    return nej(vad, fel instanceof DOMException && fel.name === 'TimeoutError' ? 'for_sent' : 'inget_svar', null, null);
  }
}

/** Loggen får bara en fast kod och statusen. Felets egen text kan bära adressen eller ett huvud. */
function nej<T>(vad: string, kod: string, status: number | null, svar: T): T {
  console.error(`${vad} hos spelservern: ${kod}${status === null ? '' : ` ${status}`}`);
  return svar;
}

/** undefined för en tom eller trasig text. */
function lasJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const falten = (kropp: unknown): Readonly<Record<string, unknown>> =>
  (typeof kropp === 'object' && kropp !== null ? kropp as Record<string, unknown> : {});

function tolka(kropp: unknown): Skobevissvar | null {
  try {
    return tolkaSkobevissvar(kropp);
  } catch {
    return null;
  }
}
