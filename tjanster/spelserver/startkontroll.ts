// Prövningarna innan den publika porten öppnas: databasen, och den egna servern på 127.0.0.1.
import { once } from 'node:events';
import http from 'node:http';
import { type Databaspool, kravSchema, Lagringsfel, provaAdress } from '@scout/grund-databas';
import { type Ingress, signera } from '@scout/grund-ingress';
import { type Startmiljo, StartFel } from './miljo.ts';

/**
 * Databasfilerna som spelservern bygger på: konton, pengar, publicering, filer och spelbordet. 75 är indexet som
 * driftkontrollen av bokföringen läser bordets senaste insats ur. Utan det ger frågan samma svar, men läser hela ledgern
 * för varje runda utan avräkning, i samma databas som spelet.
 */
export const DATABASFILER: readonly number[] = [1, 10, 11, 30, 32, 33, 40, 75];
/** Glömskans kö. Den krävs bara när Sprites är på: annars rör servern den aldrig, och startar också innan filen är körd. */
export const SPRITESFILER: readonly number[] = [76];
const ROLL = 'spelserver';
const ADRESS = 'SPELSERVER_DATABAS_URL';

/** Molnets pooler har samma namn som databasens värd, med ett tillägg i det första ledet. */
const utanPooler = (vard: string): string => vard.toLowerCase().replace(/^([^.]+)-pooler(?=\.|$)/, '$1');

/** Adressen utan att öppna något: certifikatet, rollen, värden och databasens namn. Kastar StartFel. */
export function provaDatabasadressen({ databas }: Pick<Startmiljo, 'databas'>): void {
  let delar: ReturnType<typeof provaAdress>;
  try {
    delar = provaAdress(databas.adress);
  } catch {
    // Kravet på prövat certifikat ligger i provaAdress, och poolen sänker det aldrig.
    throw new StartFel('miljo_ogiltig', ADRESS);
  }
  if (delar.roll !== ROLL) throw new StartFel('databas_fel_roll', ADRESS);
  if (databas.vantadVard !== null && utanPooler(delar.vard) !== databas.vantadVard) {
    throw new StartFel('databas_fel_vard', 'SPELSERVER_DATABAS_VARD');
  }
  if (databas.vantatNamn !== null && delar.databas !== databas.vantatNamn) {
    throw new StartFel('databas_fel_namn', 'SPELSERVER_DATABAS_NAMN');
  }
}

/** Schemats version, rollen, certifikatet och databasens namn. Kastar StartFel. */
export async function provaDatabasen(pool: Databaspool, miljo: Startmiljo): Promise<void> {
  provaDatabasadressen(miljo);
  try {
    await kravSchema(pool, miljo.sprites ? [...DATABASFILER, ...SPRITESFILER] : DATABASFILER);
  } catch (fel) {
    // Texten till saknar_schema har bara filernas nummer. Alla andra fel säger bara sin kod.
    if (fel instanceof Lagringsfel && fel.kod === 'saknar_schema') throw new StartFel('databas_fel_schema', ADRESS, fel.message);
    throw new StartFel('databas_onadd', ADRESS, startorsak(fel));
  }
}

// Den egna servern ---------------------------------------------------------------------------------------------------

type Fraga = Readonly<{ vag: string; metod?: 'GET' | 'POST'; huvuden?: Readonly<Record<string, string>>; kropp?: string }>;

/** Statusen, och aldrig något ur svaret. Kastar när servern inte svarar inom tidMs. Inte fetch: den väljer själv värden. */
export async function fragaStatus(bas: string, { vag, metod = 'GET', huvuden = {}, kropp }: Fraga, tidMs = 5_000): Promise<number> {
  const { hostname, port } = new URL(bas);
  const begaran = http.request({
    host: hostname, port, path: vag, method: metod, headers: huvuden, agent: false, signal: AbortSignal.timeout(tidMs),
  });
  try {
    begaran.end(kropp);
    // Ett 101 kommer som upgrade. Det är aldrig rätt här, så det blir ett svar som inget prov väntar sig.
    const svar = await Promise.race([
      once(begaran, 'response').then(([ett]) => ett as http.IncomingMessage),
      once(begaran, 'upgrade').then(([ett]) => ett as http.IncomingMessage),
    ]);
    // Hela svaret ska komma inom tiden. Annars räknas en server som hänger som frisk.
    for await (const _ of svar) { /* kastas */ }
    return svar.statusCode ?? 0;
  } finally {
    begaran.on('error', () => {});
    begaran.destroy();
  }
}

/** Ett bord och en sko som inte finns. Ingen av frågorna har en session, så ingen av dem når databasen. */
const BORD = '00000000-0000-4000-8000-000000000000';
const JSON_TYP = { 'content-type': 'application/json' };

/** Namnet på provet, frågan och statusen den ska ge. */
function fragorna(ingress: Ingress): readonly (readonly [string, Fraga, number])[] {
  const host = new URL(ingress.spelserverAdress).host;
  const signerade = (huvuden: Record<string, string> = {}): Record<string, string> =>
    ({ ...Object.fromEntries(signera(new Headers({ origin: ingress.publikAdress, ...huvuden }), ingress)), host });
  const kommando = { vag: `/api/shared-room/${BORD}/command`, metod: 'POST', kropp: '{}' } as const;
  const uppgradering = {
    connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'c3RhcnRrb250cm9sbGVuLg==',
  };
  return [
    ['halsa', { vag: '/halsa', huvuden: { host } }, 200],
    ['okand_vard', { vag: '/halsa', huvuden: { host: 'okand.invalid' } }, 421],
    ['osignerat_kommando', { ...kommando, huvuden: { host, ...JSON_TYP } }, 421],
    ['osignerad_anslutning', { vag: `/shared-room/${BORD}`, huvuden: { host, ...uppgradering } }, 421],
    ['kommando_utan_session', { ...kommando, huvuden: signerade(JSON_TYP) }, 401],
    ['skobevis_utan_session', { vag: `/api/shared-room/${BORD}/skobevis?sko=${BORD}`, huvuden: signerade() }, 401],
    ['anslutning_utan_session', { vag: `/shared-room/${BORD}`, huvuden: { ...signerade({ cookie: 'prov=1' }), ...uppgradering } }, 401],
  ];
}

/** bas är adressen på 127.0.0.1. Kastar StartFel med namnet på den fråga som fick fel svar. */
export async function provaServern(bas: string, ingress: Ingress, tidMs?: number): Promise<void> {
  for (const [namn, fraga, vantad] of fragorna(ingress)) {
    const status = await fragaStatus(bas, fraga, tidMs).catch(() => 'inget svar');
    if (status !== vantad) throw new StartFel('egen_server', namn, String(status));
  }
}

// Orsaken i loggen ---------------------------------------------------------------------------------------------------

const KOD = /^[A-Za-z0-9_]{1,63}$/;

/**
 * En rad på högst 200 tecken: felets kod när den finns, annars dess text. Varje adress maskas före avkortningen, så att en
 * avkortad adress aldrig blir kvar.
 */
export function startorsak(fel: unknown): string {
  if (typeof fel !== 'object' || fel === null) return 'okant';
  const { code, message } = fel as { code?: unknown; message?: unknown };
  if (!(fel instanceof StartFel) && typeof code === 'string' && KOD.test(code)) return code;
  const text = typeof message === 'string' ? message : '';
  return text.replace(/[a-z][a-z\d+.-]*:\/\/\S*/gi, '[adress]').replace(/\s+/g, ' ').trim().slice(0, 200) || 'okant';
}
