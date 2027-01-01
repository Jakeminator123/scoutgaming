// Ett signerat anrop som spelservern får det, för de två proven.
import assert from 'node:assert/strict';
import type { IncomingHttpHeaders } from 'node:http';
import { lasIngress, signera, type Ingress, type Provning, type Signerad } from '../index.ts';

export const MILJO = {
  PUBLIK_ADRESS: 'https://spel.example.test',
  SPELSERVER_ADRESS: 'https://motor.example.test',
  INGRESS_HEMLIGHET: 'prov-ingress-'.repeat(4),
};
const last = lasIngress(MILJO);
assert.ok(last);
export const INGRESS: Ingress = last;

export const BORD = '0f8c2b1a-1111-7222-8333-abcdefabcdef';
export const SKO = '1a2b3c4d-4444-4555-9666-0123456789ab';
export const VAG = {
  kommando: `/api/shared-room/${BORD}/command`,
  skobevis: `/api/shared-room/${BORD}/skobevis?sko=${SKO}`,
  bolagsbevis: `/api/shared-room/${BORD}/bolagsbevis?sko=${SKO}`,
  bocker: '/api/drift/bocker',
  anslutning: `/shared-room/${BORD}`,
};
export const SLAGEN: readonly Signerad[] = ['kommando', 'skobevis', 'bolagsbevis', 'bocker', 'anslutning'];

export type Anrop = { method: string; url: string; headers: IncomingHttpHeaders; rawHeaders: string[] };
type Rad = readonly [namn: string, varde: string];

/** Vid en dubblett vinner första raden i headers, som för host i Node. Dubbletten syns då bara i rawHeaders. */
export function anrop(method: string, url: string, rader: readonly Rad[]): Anrop {
  const headers: IncomingHttpHeaders = {};
  for (const [namn, varde] of rader) headers[namn.toLowerCase()] ??= varde;
  return { method, url, headers, rawHeaders: rader.flat() };
}

const HANDSLAG: Record<string, string> = {
  connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': btoa('prov-handslag-12'),
};

/** Ett riktigt anrop genom signera. andra byter ett huvud efter signeringen, eller tar bort det med undefined. */
export function signerat(slag: Signerad, andra: Record<string, string | undefined> = {}, extra: readonly Rad[] = []): Anrop {
  const huvuden = signera(new Headers({
    origin: INGRESS.publikAdress, cookie: 'scout_session=prov', ...(slag === 'anslutning' ? HANDSLAG : {}),
  }), INGRESS);
  huvuden.set('host', 'motor.example.test');
  for (const [namn, varde] of Object.entries(andra)) {
    if (varde === undefined) huvuden.delete(namn);
    else huvuden.set(namn, varde);
  }
  return anrop(slag === 'kommando' ? 'POST' : 'GET', VAG[slag], [...huvuden, ...extra]);
}

export const NEKAD: Provning = { ok: false, status: 421 };
export const FEL_METOD: Provning = { ok: false, status: 405 };
