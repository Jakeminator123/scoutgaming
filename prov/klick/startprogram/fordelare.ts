// Fördelaren: en adress framför flera tjänster på den egna datorn, med samma regler som vercel.json ger på Vercel.
import { request, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';

const EGEN_DATOR = '127.0.0.1';

export type Regel = { tjanst: string; passar(vag: string): boolean };

const arObjekt = (varde: unknown): varde is Record<string, unknown> =>
  typeof varde === 'object' && varde !== null && !Array.isArray(varde);
const harBara = (objekt: Record<string, unknown>, ...namn: string[]): boolean =>
  Object.keys(objekt).sort().join() === namn.sort().join();

/** Vercel prövar strikt: stora och små bokstäver skiljs åt, och /namn/ med avslutande snedstreck passar inte. */
function lasForm(form: unknown): RegExp {
  if (form === '/(.*)') return /^\/.*$/;
  const namn = typeof form === 'string' ? /^\/([\w-]+)\/:path\*$/.exec(form)?.[1] : undefined;
  if (namn === undefined) {
    throw new Error(`Fördelaren kan inte regeln ${JSON.stringify(form)} i vercel.json. Den kan /namn/:path* och /(.*).`);
  }
  return new RegExp(`^/${namn}(?:/[^/]+)*$`);
}

/** Reglerna i filens ordning. Allt fördelaren inte kan kastar, så att den som ändrar vercel.json får veta det. */
export function lasRegler(vercelJson: unknown): readonly Regel[] {
  const { services: tjanster, rewrites: regler } = arObjekt(vercelJson) ? vercelJson : {};
  if (!arObjekt(tjanster) || !Array.isArray(regler) || regler.length === 0) {
    throw new Error('vercel.json saknar services eller rewrites.');
  }
  return regler.map((regel: unknown): Regel => {
    // Ett villkor, som has eller missing, hade annars tappats utan ett ord.
    if (!arObjekt(regel) || !harBara(regel, 'source', 'destination')) {
      throw new Error(`Fördelaren kan bara regler med source och destination: ${JSON.stringify(regel)}`);
    }
    const { source, destination: mal } = regel;
    const form = lasForm(source);
    if (!arObjekt(mal) || !harBara(mal, 'service') || typeof mal.service !== 'string' || !Object.hasOwn(tjanster, mal.service)) {
      throw new Error(`Regeln ${String(source)} i vercel.json går inte till någon av tjänsterna i services.`);
    }
    return { tjanst: mal.service, passar: (vag) => form.test(vag) };
  });
}

/** Huvuden som bara gäller en anslutning. Node skriver egna på nästa. */
const EN_ANSLUTNING = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/** Det här skriver bara plattformen. Från en besökare är det påhittat. */
const PLATTFORMENS = /^(?:forwarded$|x-real-ip$|x-forwarded-|x-vercel-)/;

/** Varje huvud med alla sina värden, så att två kakor förblir två. */
function vidare(fran: IncomingMessage): Record<string, string[]> {
  const namngivna = new Set((fran.headers.connection ?? '').split(',').map((namn) => namn.trim().toLowerCase()));
  return Object.fromEntries(
    Object.entries(fran.headersDistinct).filter(
      (par): par is [string, string[]] => par[1] !== undefined && !EN_ANSLUTNING.has(par[0]) && !namngivna.has(par[0]),
    ),
  );
}

function tillTjansten(fraga: IncomingMessage): Record<string, string | string[]> {
  const huvuden: Record<string, string | string[]> = Object.fromEntries(
    Object.entries(vidare(fraga)).filter(([namn]) => !PLATTFORMENS.test(namn)),
  );
  huvuden['x-forwarded-for'] = fraga.socket.remoteAddress ?? '';
  huvuden['x-forwarded-proto'] = 'http';
  const { host } = fraga.headers;
  // Node tar bara host som en text, inte som en lista.
  if (host !== undefined) Object.assign(huvuden, { host, 'x-forwarded-host': host });
  // En kropp utan längd behöver delas upp på nytt. Annars vet tjänsten inte var den slutar.
  if (fraga.headers['transfer-encoding'] !== undefined) huvuden['transfer-encoding'] = 'chunked';
  return huvuden;
}

const NAMN: Readonly<Record<string, string>> = { realtidskanal: 'Bordets anslutning', webb: 'Webben' };
const kalla = (tjanst: string): string => (Object.hasOwn(NAMN, tjanst) ? NAMN[tjanst] : undefined) ?? `Tjänsten ${tjanst}`;

const svaraText = (svar: ServerResponse, status: number, text: string): void =>
  void svar.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(text);

/**
 * Skickar varje anrop till tjänsten i den första regeln som passar. portar läses vid varje anrop, eftersom den fylls på
 * efter hand. En tjänst som tar emot men aldrig svarar väntar fördelaren på så länge besökaren gör det.
 */
export function skapaFordelare(regler: readonly Regel[], portar: ReadonlyMap<string, number>): RequestListener {
  return (fraga, svar) => {
    const path = fraga.url ?? '';
    const vag = path.split('?', 1)[0] ?? '';
    const regel = regler.find(({ passar }) => passar(vag));
    if (!regel) return svaraText(svar, 404, 'Ingen tjänst har den adressen.');
    const port = portar.get(regel.tjanst);
    if (port === undefined) return svaraText(svar, 503, `${kalla(regel.tjanst)} är inte startad.`);

    // agent: false ger en ny anslutning per anrop. En sparad kan tjänsten just ha stängt.
    const ut = request({ host: EGEN_DATOR, port, method: fraga.method, path, headers: tillTjansten(fraga), agent: false });
    // Utan flushHeaders väntar huvudena på den första biten av kroppen, åt båda hållen.
    ut.flushHeaders();
    ut.once('response', (fran) => {
      svar.writeHead(fran.statusCode ?? 502, fran.statusMessage, vidare(fran));
      svar.flushHeaders();
      fran.once('error', () => svar.destroy());
      fran.pipe(svar);
    });
    ut.on('error', () => {
      // Har tjänsten redan börjat svara sköter svaret sitt eget slut.
      if (!svar.headersSent && !svar.destroyed) svaraText(svar, 502, `${kalla(regel.tjanst)} svarar inte.`);
    });
    // Stänger besökaren innan svaret är klart ska tjänsten också få sluta.
    svar.once('close', () => {
      if (!svar.writableFinished) ut.destroy();
    });
    fraga.pipe(ut);
    // Läste tjänsten inte hela kroppen läses resten här, så att besökarens anslutning går att använda igen.
    ut.once('close', () => fraga.resume());
  };
}
