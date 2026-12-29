// Spelserverns sida: pröva att anropet kom genom webben eller realtidskanalen.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Ingress } from './installning.ts';
import { arInternt, HEMLIGHETSHUVUD, signeradeUppgifter } from './signera.ts';
import { hittaOppen, hittaSignerad, type Signerad } from './vagar.ts';

type Inkommet = Readonly<{ method?: string; url?: string; headers: IncomingHttpHeaders; rawHeaders: readonly string[] }>;

/** huvuden är tvättade och har den publika värden. */
export type Provning =
  | Readonly<{ ok: true; slag: 'halsa' | 'version' }>
  | Readonly<{ ok: true; slag: Signerad; huvuden: Readonly<Record<string, string>> }>
  | Readonly<{ ok: false; status: 405 | 421 }>;

const FEL_METOD: Provning = { ok: false, status: 405 };
const NEKAD: Provning = { ok: false, status: 421 };

const MAX_KAKA = 16_384;
const SKYDDADE = /^(?:host$|origin$|cookie$|content-length$|x-scout-|x-forwarded-)/;

/** Ordningen är en del av skyddet: ett osignerat anrop får aldrig veta vilka vägar som finns. */
export function provaIngress(fraga: Inkommet, ingress: Ingress): Provning {
  const { headers: huvuden, method: metod = '', url: rav = '' } = fraga;
  if (huvuden.host !== new URL(ingress.spelserverAdress).host) return NEKAD;

  const oppen = hittaOppen(rav);
  if (oppen) {
    if (!oppen.metoder.includes(metod)) return FEL_METOD;
    if (oppen.slag === 'version' && huvuden.upgrade !== undefined) return NEKAD;
    return { ok: true, slag: oppen.slag };
  }

  if (!arSignerad(huvuden, ingress)) return NEKAD;
  const vag = hittaSignerad(rav);
  if (!vag) return NEKAD;
  if (vag.metod !== metod) return FEL_METOD;

  const dubbla = dubbletter(fraga.rawHeaders);
  const godtas = vag.slag === 'anslutning'
    ? dubbla.length === 0 && arAnslutning(huvuden, ingress)
    : huvuden.upgrade === undefined && !dubbla.some((namn) => SKYDDADE.test(namn));
  return godtas ? { ok: true, slag: vag.slag, huvuden: tvatta(huvuden, ingress) } : NEKAD;
}

function arSignerad(huvuden: IncomingHttpHeaders, ingress: Ingress): boolean {
  const uppgiven = huvuden[HEMLIGHETSHUVUD];
  return typeof uppgiven === 'string' && arLika(Buffer.from(uppgiven), Buffer.from(ingress.hemlighet))
    && Object.entries(signeradeUppgifter(ingress)).every(([namn, varde]) => huvuden[namn] === varde);
}

/** I konstant tid. timingSafeEqual kastar när längderna skiljer sig, så den prövas först. */
const arLika = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);

/** Namnen som kom mer än en gång. I headers har Node redan slagit ihop eller strukit dem. */
function dubbletter(rawHeaders: readonly string[]): string[] {
  const namnen = rawHeaders.filter((_, plats) => plats % 2 === 0).map((namn) => namn.toLowerCase());
  return namnen.filter((namn, plats) => namnen.indexOf(namn) !== plats);
}

/** Bara en webbläsare på den publika adressen, med kaka. Sessionen i kakan prövas av skyddad i spelservern. */
function arAnslutning(huvuden: IncomingHttpHeaders, ingress: Ingress): boolean {
  const kaka = huvuden.cookie ?? '';
  return huvuden.upgrade?.toLowerCase() === 'websocket' && huvuden.origin === ingress.publikAdress
    && kaka.length >= 1 && kaka.length <= MAX_KAKA
    && ['authorization', 'x-worker-id', 'sec-websocket-protocol'].every((namn) => huvuden[namn] === undefined);
}

function tvatta(huvuden: IncomingHttpHeaders, ingress: Ingress): Record<string, string> {
  const tvattade: Record<string, string> = {};
  for (const [namn, varde] of Object.entries(huvuden)) {
    if (varde !== undefined && !arInternt(namn)) tvattade[namn] = Array.isArray(varde) ? varde.join(', ') : varde;
  }
  tvattade['host'] = new URL(ingress.publikAdress).host;
  return tvattade;
}

/** Värdet är v1.<process>.<anslutning> och kommer bara från spelserverns 101. */
export const ANSLUTNINGSHUVUD = 'x-scout-anslutning';

const UUID_4 = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ANSLUTNINGSVARDE = new RegExp(`^v1\\.${UUID_4}\\.${UUID_4}$`);

/** null när huvudet saknas. Kastar när det är dubbelt eller trasigt. */
export function lasAnslutningshuvud(rawHeaders: readonly string[]): string | null {
  const varden = rawHeaders.filter((_, plats) => plats % 2 === 1 && rawHeaders[plats - 1]?.toLowerCase() === ANSLUTNINGSHUVUD);
  const [varde] = varden;
  if (varde === undefined) return null;
  if (varden.length > 1 || !ANSLUTNINGSVARDE.test(varde)) throw new Error('Anslutningshuvudet är dubbelt eller trasigt.');
  return varde;
}
