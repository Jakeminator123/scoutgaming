// Sprites server: hälsofrågan, vägarna som bara spelservern får använda och de färdiga filerna. Gränserna står i LAS-MIG.md.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import http from 'node:http';
import { join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { lokalaSvar } from './chatt/lokala-svar.ts';
import { skapaSamtalet, type Samtalsdealer } from './chatt/samtalet.ts';
import { skapaDealern, type Dealern } from './dealern.ts';
import { DISKVARIABEL, lasDisk, type Disk } from './disk.ts';
import {
  lasFilvag, lasJson, provaAvslag, provaBordsbild, provaFraga, provaGlomHosDealer, provaGlomSpelaren, provaKlart, provaSamtalsfraga, provaSamtalssvar, provaSvar,
  provaTystnad, STORSTA_BILD, STORSTA_KROPP, type Avslag, type Fraga, type Klart, type Provat, type Samtalssvar, type Tystnad,
} from './kontrakt.ts';
import { felkod, logga } from './minne/fil.ts';

export const NYCKELVARIABEL = 'SPRITES_NYCKEL';
/** En kortare nyckel stänger spelserverns vägar. */
export const KORTASTE_NYCKEL = 32;
/** Så länge väntar servern på dealerns svar. Sedan är dealern tyst. Spelservern har sin egen, kortare gräns. */
export const SVARSTID_MS = 8000;
/** Så länge får en kropp vara på väg in på de nya vägarna. Sedan bryts anslutningen. */
export const KROPPENS_TID_MS = 5000;
/** Så ofta går tjänsten igenom minnet och tar bort det som är för gammalt, utöver vid start. */
export const STADAS_VAR_MS = 3_600_000;

/** Ett svar i JSON, eller ett utan innehåll. */
type Besked = [status: number, innehall?: object, huvuden?: http.OutgoingHttpHeaders];

/** Allt som samtalets, bordsbildens och glömskans vägar kan svara. */
type Form = Klart | Samtalssvar | Tystnad | Avslag;

/** Svaret genom kontraktets egen prövare, med statusen som hör till formen. Det som inte följer kontraktet lämnar aldrig tjänsten. */
export function provaUt(form: Form): Besked {
  const [status, prova]: [number, (varde: unknown) => Provat<Form>] =
    'orsak' in form ? [409, provaAvslag] : 'tyst' in form ? [200, provaTystnad] : 'klart' in form ? [200, provaKlart] : [200, provaSamtalssvar];
  const provat = prova(form);
  if (provat.ok) return [status, provat.varde];
  logga({ handelse: 'svaret_foljer_inte_kontraktet', skal: provat.fel });
  return [500, { fel: 'Det gick inte.' }];
}

/** En väg där spelservern skickar en form. `sak` är formens namn i felen, och `stangd` säger till när den som frågade har lagt på. */
type Vag = { readonly sak: string; readonly storst: number; readonly ta: (kropp: string, stangd: AbortSignal) => Promise<Besked> };

const BILDEN = 'Bordsbilden';

const summa = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Kroppen, eller null när den är större än `storst` byte. */
async function lasKropp(fraga: http.IncomingMessage, storst: number): Promise<string | null> {
  const bitar: Buffer[] = [];
  let byte = 0;
  // Anslutningen står kvar när kroppen är för stor, så att svaret 413 kommer fram.
  for await (const bit of fraga.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    byte += bit.length;
    if (byte > storst) return null;
    bitar.push(bit);
  }
  return Buffer.concat(bitar).toString('utf8');
}

/** Filen på disken som vägen leder till, och dess typ. Null när den saknas, är en mapp eller ligger utanför sin mapp. */
async function hittaFil(disk: Disk | null, vag: string): Promise<{ plats: string; typ: string; byte: number } | null> {
  const fil = lasFilvag(vag);
  if (!disk || !fil) return null;
  try {
    // De riktiga sökvägarna jämförs, så en länk som pekar ut ur mappen leder ingenstans.
    const rot = await realpath(disk.mapp(fil.mapp));
    const plats = await realpath(join(rot, ...fil.delar));
    const post = await stat(plats);
    return plats.startsWith(rot + sep) && post.isFile() ? { plats, typ: fil.typ, byte: post.size } : null;
  } catch {
    return null;
  }
}

type Val = {
  miljo: Readonly<Record<string, string | undefined>>;
  dealern?: Dealern;
  svarstidMs?: number;
  samtalsdealer?: Samtalsdealer;
  nu?: () => number;
  kroppensTidMs?: number;
  stadasVarMs?: number;
};

/** Läser miljön en gång och lyssnar inte själv. Allt utom miljön byts bara av proven. */
export function skapaSprites(val: Val): http.Server {
  const { miljo, svarstidMs = SVARSTID_MS, kroppensTidMs = KROPPENS_TID_MS, stadasVarMs = STADAS_VAR_MS, samtalsdealer = lokalaSvar, nu = Date.now } = val;
  const disk = lasDisk(miljo);
  const dealern = val.dealern ?? skapaDealern(disk);
  const samtalet = skapaSamtalet({ disk, svara: samtalsdealer, nu });
  const nyckel = (miljo[NYCKELVARIABEL] ?? '').length >= KORTASTE_NYCKEL ? summa(`Bearer ${miljo[NYCKELVARIABEL]}`) : null;
  // Loggen säger variabelns namn, aldrig värdet.
  if (!nyckel) console.error(`Spelserverns vägar är stängda: ${NYCKELVARIABEL} saknas eller är kortare än ${KORTASTE_NYCKEL} tecken.`);
  if (!disk) console.error(`Disken är stängd: ${DISKVARIABEL} saknas eller är inte en hel sökväg.`);

  /** Dealerns svar inom tiden, prövat mot kontraktet. Allt annat är tystnad: 204. */
  async function fragaDealern(fraga: Fraga): Promise<Besked> {
    let klocka: NodeJS.Timeout | undefined;
    const forSent = new Promise<null>((klar) => (klocka = setTimeout(klar, svarstidMs, null)));
    try {
      const svar = await Promise.race([dealern(fraga), forSent]);
      const provat = svar === null ? null : provaSvar(svar);
      if (provat?.ok) return [200, provat.varde];
      if (provat) console.error(`Dealern är tyst: svaret följer inte kontraktet. ${provat.fel}`);
    } catch {
      console.error('Dealern är tyst: svaret gick sönder.');
    } finally {
      clearTimeout(klocka);
    }
    return [204];
  }

  /** Kroppen i ett anrop från spelservern, eller varför det nekas. Samma krav på varje väg som bara den får använda. */
  async function lasAnrop(fraga: http.IncomingMessage, sak: string, storst: number): Promise<string | Besked> {
    if (fraga.method !== 'POST') return [405, { fel: `${sak} skickas med POST.` }, { Allow: 'POST' }];
    if (!nyckel) return [503, { fel: `${sak}s väg är stängd.` }];
    // Nyckeln prövas före allt som anroparen har skickat.
    if (!timingSafeEqual(summa(fraga.headers.authorization ?? ''), nyckel)) return [401, { fel: 'Nyckeln saknas eller är fel.' }];
    if (!/^application\/json\b/i.test(fraga.headers['content-type'] ?? '')) return [415, { fel: `${sak} skickas som application/json.` }];
    const kropp = Number(fraga.headers['content-length'] ?? 0) > storst ? null : await lasKropp(fraga, storst);
    return kropp ?? [413, { fel: `${sak} får vara högst ${storst} byte.` }, { Connection: 'close' }];
  }

  async function taFragan(fraga: http.IncomingMessage): Promise<Besked> {
    const kropp = await lasAnrop(fraga, 'Frågan', STORSTA_KROPP);
    if (typeof kropp !== 'string') return kropp;
    let varde: unknown;
    try {
      varde = JSON.parse(kropp);
    } catch {
      return [400, { fel: 'Frågan är inte JSON.' }];
    }
    const provad = provaFraga(varde);
    return provad.ok ? fragaDealern(provad.varde) : [400, { fel: provad.fel }];
  }

  /** En väg som prövar formen, gör det den ber om och prövar svaret. Loggen får id:n för bolag, bord och dealer, aldrig spelarens referens. */
  function vagen<T extends object>(sak: string, storst: number, prova: (varde: unknown) => Provat<T>, gor: (form: T, stangd: AbortSignal) => Form | Promise<Form>): Vag {
    return {
      sak,
      storst,
      async ta(kropp, stangd) {
        const start = performance.now();
        const form = lasJson(kropp, storst, prova);
        if (!form.ok) return [400, { fel: form.fel }];
        const plats = Object.fromEntries(['bolag', 'bord', 'dealer'].filter((falt) => falt in form.varde).map((falt) => [falt, String(form.varde[falt as keyof T])]));
        const rad = (utfall: string, mer: Record<string, string> = {}): void =>
          logga({ handelse: 'anrop', sak, ...plats, utfall, ms: Math.round(performance.now() - start), ...mer });
        try {
          const ut = await gor(form.varde, stangd);
          const utfall = 'orsak' in ut ? ut.orsak : 'tyst' in ut ? ut.tyst : 'klart' in ut ? 'klart' : 'svar';
          // En mottagen bild är det vanliga, flera gånger per runda, och loggas inte.
          if (sak !== BILDEN || utfall !== 'klart') rad(utfall);
          return provaUt(ut);
        } catch (fel) {
          rad('fel', { kod: felkod(fel) });
          return [500, { fel: 'Det gick inte. Skicka samma sak igen.' }];
        }
      },
    };
  }

  const vagar: ReadonlyMap<string, Vag> = new Map([
    ['/bordsbild', vagen(BILDEN, STORSTA_BILD, provaBordsbild, samtalet.taBild)],
    ['/samtal', vagen('Samtalsfrågan', STORSTA_KROPP, provaSamtalsfraga, samtalet.fraga)],
    ['/glom/hos-dealer', vagen('Glömskan', STORSTA_KROPP, provaGlomHosDealer, samtalet.glom)],
    ['/glom/spelaren', vagen('Glömskan', STORSTA_KROPP, provaGlomSpelaren, samtalet.glom)],
  ]);

  async function taVagen(fraga: http.IncomingMessage, svar: http.ServerResponse, { sak, storst, ta: gor }: Vag): Promise<Besked> {
    const stangd = new AbortController();
    svar.once('close', () => stangd.abort());
    const klocka = setTimeout(() => fraga.destroy(), kroppensTidMs);
    const kropp = await lasAnrop(fraga, sak, storst).finally(() => clearTimeout(klocka));
    return typeof kropp === 'string' ? gor(kropp, stangd.signal) : kropp;
  }

  async function lamnaUt(fraga: http.IncomingMessage, svar: http.ServerResponse, vag: string): Promise<void> {
    const fil = fraga.method === 'GET' || fraga.method === 'HEAD' ? await hittaFil(disk, vag) : null;
    if (!fil) return skicka(svar, [404, { fel: 'Filen finns inte.' }]);
    svar.writeHead(200, { 'Content-Type': fil.typ, 'Content-Length': fil.byte, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    if (fraga.method === 'HEAD') return void svar.end();
    await pipeline(createReadStream(fil.plats), svar);
  }

  function skicka(svar: http.ServerResponse, [status, innehall, huvuden]: Besked): void {
    svar.writeHead(status, { ...(innehall ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), 'Cache-Control': 'no-store', ...huvuden });
    svar.end(innehall ? JSON.stringify(innehall) : undefined);
  }

  async function ta(fraga: http.IncomingMessage, svar: http.ServerResponse): Promise<void> {
    const vag = fraga.url?.split('?')[0] ?? '';
    if (vag === '/halsa' && (fraga.method === 'GET' || fraga.method === 'HEAD')) return skicka(svar, [200, { lever: true }]);
    if (vag === '/fraga') return skicka(svar, await taFragan(fraga));
    const vagenIn = vagar.get(vag);
    if (vagenIn) return skicka(svar, await taVagen(fraga, svar, vagenIn));
    if (vag.startsWith('/filer/')) return lamnaUt(fraga, svar, vag);
    skicka(svar, [404, { fel: 'Adressen finns inte.' }]);
  }

  const server = http.createServer((fraga, svar) => {
    // Ett fel får aldrig stoppa processen: anropet bryts, och nästa går som vanligt.
    ta(fraga, svar).catch(() => svar.destroy());
  });
  let stadningen: NodeJS.Timeout | undefined;
  server.once('listening', () => {
    void samtalet.stada();
    stadningen = setInterval(() => void samtalet.stada(), stadasVarMs).unref();
  });
  server.once('close', () => clearInterval(stadningen));
  return server;
}
