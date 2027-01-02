// Sprites server: hälsofrågan, frågan från spelservern och de färdiga filerna. Gränserna står i LAS-MIG.md.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import http from 'node:http';
import { join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { skapaDealern, type Dealern } from './dealern.ts';
import { DISKVARIABEL, lasDisk, type Disk } from './disk.ts';
import { lasFilvag, provaFraga, provaSvar, STORSTA_KROPP, type Fraga } from './kontrakt.ts';

export const NYCKELVARIABEL = 'SPRITES_NYCKEL';
/** En kortare nyckel stänger frågans väg. */
export const KORTASTE_NYCKEL = 32;
/** Så länge väntar servern på dealerns svar. Sedan är dealern tyst. Spelservern har sin egen, kortare gräns. */
export const SVARSTID_MS = 8000;

/** Ett svar i JSON, eller ett utan innehåll. */
type Besked = [status: number, innehall?: object, huvuden?: http.OutgoingHttpHeaders];

const summa = (text: string): Buffer => createHash('sha256').update(text).digest();

/** Kroppen, eller null när den är större än kontraktet tillåter. */
async function lasKropp(fraga: http.IncomingMessage): Promise<string | null> {
  const bitar: Buffer[] = [];
  let byte = 0;
  // Anslutningen står kvar när kroppen är för stor, så att svaret 413 kommer fram.
  for await (const bit of fraga.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    byte += bit.length;
    if (byte > STORSTA_KROPP) return null;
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

/** Läser miljön en gång och lyssnar inte själv. `dealern` och `svarstidMs` byts bara av proven. */
export function skapaSprites(val: { miljo: Readonly<Record<string, string | undefined>>; dealern?: Dealern; svarstidMs?: number }): http.Server {
  const { miljo, svarstidMs = SVARSTID_MS } = val;
  const disk = lasDisk(miljo);
  const dealern = val.dealern ?? skapaDealern(disk);
  const nyckel = (miljo[NYCKELVARIABEL] ?? '').length >= KORTASTE_NYCKEL ? summa(`Bearer ${miljo[NYCKELVARIABEL]}`) : null;
  // Loggen säger variabelns namn, aldrig värdet.
  if (!nyckel) console.error(`Frågans väg är stängd: ${NYCKELVARIABEL} saknas eller är kortare än ${KORTASTE_NYCKEL} tecken.`);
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

  async function taFragan(fraga: http.IncomingMessage): Promise<Besked> {
    if (fraga.method !== 'POST') return [405, { fel: 'Frågan skickas med POST.' }, { Allow: 'POST' }];
    if (!nyckel) return [503, { fel: 'Frågans väg är stängd.' }];
    // Nyckeln prövas före allt som anroparen har skickat.
    if (!timingSafeEqual(summa(fraga.headers.authorization ?? ''), nyckel)) return [401, { fel: 'Nyckeln saknas eller är fel.' }];
    if (!/^application\/json\b/i.test(fraga.headers['content-type'] ?? '')) return [415, { fel: 'Frågan skickas som application/json.' }];
    const kropp = Number(fraga.headers['content-length'] ?? 0) > STORSTA_KROPP ? null : await lasKropp(fraga);
    if (kropp === null) return [413, { fel: `Frågan får vara högst ${STORSTA_KROPP} byte.` }, { Connection: 'close' }];
    let varde: unknown;
    try {
      varde = JSON.parse(kropp);
    } catch {
      return [400, { fel: 'Frågan är inte JSON.' }];
    }
    const provad = provaFraga(varde);
    return provad.ok ? fragaDealern(provad.varde) : [400, { fel: provad.fel }];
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
    if (vag.startsWith('/filer/')) return lamnaUt(fraga, svar, vag);
    skicka(svar, [404, { fel: 'Adressen finns inte.' }]);
  }

  return http.createServer((fraga, svar) => {
    // Ett fel får aldrig stoppa processen: anropet bryts, och nästa går som vanligt.
    ta(fraga, svar).catch(() => svar.destroy());
  });
}
