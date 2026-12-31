// Mellan Nodes anrop och Request och Response, med avbrott när klienten går.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { SakertFel } from '@scout/grund-databas';
import { arBordsId } from '@scout/grund-ingress';
import type { Verk } from '@scout/grund-konton/kanal';
import type { Huvuden } from '../typer.ts';

/** Internt: bara somBegaran sätter det, och bara den som läser frågan ser det. */
const FRAGEHUVUD = 'x-scout-fraga';

/** På varje svar. Inget får sparas på vägen, varken i webbläsaren eller i nätet framför webben. */
const SKYDDSHUVUDEN = Object.entries({
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
});

/**
 * Adressen skrivs utan fråga, och frågan läggs i det interna huvudet x-scout-fraga: skyddad nekar varje sökfråga.
 * Huvudet skrivs alltid över, så ett inkommet värde når aldrig fram även om ingressen skulle missa det.
 */
export function somBegaran(fraga: IncomingMessage, val: { ursprung: string; huvuden: Huvuden; avbryt: AbortSignal }): Request {
  const rav = fraga.url ?? '';
  const delning = rav.includes('?') ? rav.indexOf('?') : rav.length;
  const vag = rav.slice(0, delning);
  // URL räknar om punkter och kan läsa en annan värd ur vägen. Skiljer den sig från det som kom är vägen inte en av våra.
  const adress = URL.parse(val.ursprung + vag);
  if (adress?.pathname !== vag) throw new SakertFel('saknas', 404);
  const huvuden = new Headers(val.huvuden);
  huvuden.set(FRAGEHUVUD, rav.slice(delning));

  const metod = fraga.method ?? 'GET';
  const begaran = { method: metod, headers: huvuden, signal: val.avbryt };
  if (metod === 'GET' || metod === 'HEAD') return new Request(adress, begaran);
  // Den som slutar läsa får inte förstöra anropet: då försvinner förbindelsen innan svaret på en för stor kropp är skickat.
  return new Request(adress, { ...begaran, duplex: 'half', body: ReadableStream.from(fraga.iterator({ destroyOnReturn: false })) });
}

/** Klar när svaret är skickat eller klienten har gått. */
export async function skrivSvar(ut: ServerResponse, svar: Response, metod: string): Promise<void> {
  const kropp = metod === 'HEAD' ? undefined : Buffer.from(await svar.arrayBuffer());
  // Klienten har gått, och ett svar till ingen skrivs inte.
  if (ut.destroyed) return;
  ut.statusCode = svar.status;
  ut.setHeaders(svar.headers);
  for (const [namn, varde] of SKYDDSHUVUDEN) ut.setHeader(namn, varde);
  await new Promise<void>((klar) => {
    ut.once('close', klar);
    ut.end(kropp);
  });
}

/** Hela vägen: begäran, verket och svaret. Kastar aldrig. Har klienten gått skrivs inget svar. */
export async function svara(
  fraga: IncomingMessage, ut: ServerResponse, verk: Verk, val: { ursprung: string; huvuden: Huvuden },
): Promise<void> {
  const avbrott = new AbortController();
  ut.once('close', () => {
    if (!ut.writableEnded) avbrott.abort();
  });
  try {
    const svar = await svarPa(fraga, verk, { ...val, avbryt: avbrott.signal });
    // Ett nej kan komma innan hela kroppen har gjort det. Resten läses undan, och förbindelsen används inte igen.
    if (!fraga.complete) ut.setHeader('Connection', 'close');
    fraga.resume();
    await skrivSvar(ut, svar, fraga.method ?? 'GET');
  } catch {
    // Svaret gick inte att skriva. Klienten får en bruten förbindelse, aldrig ett halvt svar.
    ut.destroy();
  }
}

/** Verket svarar alltid själv. Här fångas bara det som gör att begäran inte går att bygga. */
async function svarPa(fraga: IncomingMessage, verk: Verk, val: Parameters<typeof somBegaran>[1]): Promise<Response> {
  try {
    return await verk(somBegaran(fraga, val));
  } catch (fel) {
    const { kod, status } = fel instanceof SakertFel ? fel : { kod: 'bordet_otillgangligt', status: 503 };
    return Response.json({ kod, begaran: randomUUID() }, { status });
  }
}

const VAG = /^\/api\/shared-room\/([^/]+)\/[^/]+$/;

/** Andra ledet efter /api/shared-room/, prövat med arBordsId. */
export function bordUrBegaran(begaran: Request): string {
  const bordId = VAG.exec(new URL(begaran.url).pathname)?.[1];
  if (!arBordsId(bordId)) throw new SakertFel('saknas', 404);
  return bordId;
}

/** Sökfrågan som den kom, med sitt frågetecken. Tom när adressen inte hade någon. */
export function sokUrBegaran(begaran: Request): string {
  return begaran.headers.get(FRAGEHUVUD) ?? '';
}

/**
 * Samma fel med koden som klienten får. Raden i loggen ska ändå säga var det uppstod, så platsen följer med.
 * Texten gör det aldrig: den kan bära en spelare eller ett belopp.
 */
export function medKod(fel: unknown, kod: string, status: number): SakertFel {
  const nytt = new SakertFel(kod, status, { orsak: fel });
  if (fel instanceof Error && fel.stack?.includes(fel.message)) {
    nytt.stack = `${nytt.name}: ${kod}${fel.stack.slice(fel.stack.indexOf(fel.message) + fel.message.length)}`;
  }
  return nytt;
}
