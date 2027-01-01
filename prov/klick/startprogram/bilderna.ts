// Scenernas bilder på den egna datorn: studion lägger upp dem med fillagrets nyckel, och de lämnas ut bland det publika lagrets filer
// så länge servern går. Protokollet står i ytor/studio/lagg-ut/bildlager.ts:
//
//   PUT <PUBLIKT>/<sökväg>      201. Finns den redan: 409, och inget skrivs över
//   HEAD och DELETE             200 eller 404, och 204 också när bilden redan är borta
//
// Utan nyckeln är svaret 403, vad som än frågas efter. GET går vidare till filerna.ts.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, RequestListener } from 'node:http';
import { lasFilsokvag } from '@scout/grund-filer/format';
import { laggTillPublika, type LokalaFiler, PUBLIKT } from './filerna.ts';

const HUVUDEN = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } as const;
/** Byte. 20 mer än STILLBILD.storst i ytor/studio/scenrutter.ts, för servern lägger till en kommentar innan bilden kommer hit. */
const STORST = 1_000_000;

/** Jämför avtrycken, så att varken längden eller innehållet syns på tiden. */
const lika = (fick: string, vantat: string): boolean => {
  const [a, b] = [fick, vantat].map((text) => createHash('sha256').update(text).digest());
  return timingSafeEqual(a!, b!);
};

/** Kroppen, eller null när den är tom eller för stor. */
async function lasKroppen(fraga: IncomingMessage): Promise<Buffer | null> {
  const delar: Buffer[] = [];
  let antal = 0;
  // Utan destroyOnReturn bryts anslutningen innan svaret har gått iväg.
  for await (const bit of fraga.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    antal += bit.byteLength;
    if (antal > STORST) return null;
    delar.push(bit);
  }
  return antal === 0 ? null : Buffer.concat(delar);
}

export function medBilderna(vidare: RequestListener, filer: Pick<LokalaFiler, 'svar'>, nyckel: string): RequestListener {
  async function svara(fraga: IncomingMessage, adressen: string): Promise<[status: number, huvuden?: Record<string, string | number>]> {
    if (!lika(fraga.headers.authorization ?? '', `Bearer ${nyckel}`)) return [403];
    const sokvag = adressen.slice(PUBLIKT.length + 1);
    // Bara scenernas bilder. Dockan, rummen och bordet läggs in av startprogrammet självt.
    const delar = lasFilsokvag(sokvag);
    if (delar?.slag !== 'scener' || delar.filslut !== 'jpg') return [404];
    const finns = filer.svar.get(adressen);
    if (fraga.method === 'HEAD') return finns ? [200, { 'content-type': finns.typ, 'content-length': finns.innehall.byteLength }] : [404];
    if (fraga.method === 'DELETE') {
      filer.svar.delete(adressen);
      return [204];
    }
    if (fraga.method !== 'PUT') return [405];
    if (fraga.headers['content-type'] !== 'image/jpeg') return [415];
    const innehall = await lasKroppen(fraga);
    if (innehall === null) return [413];
    // Efter kroppen: en annan kan ha lagt upp samma bild under tiden.
    if (filer.svar.has(adressen)) return [409];
    laggTillPublika(filer, [[sokvag, innehall]]);
    return [201];
  }

  return (fraga, ut) => {
    const adressen = fraga.url ?? '';
    if (fraga.method === 'GET' || !adressen.startsWith(`${PUBLIKT}/`)) return vidare(fraga, ut);
    svara(fraga, adressen).then(
      ([status, huvuden]) => ut.writeHead(status, { ...HUVUDEN, ...huvuden }).end(),
      // Den som skickade lade på.
      () => ut.destroy(),
    );
  };
}
