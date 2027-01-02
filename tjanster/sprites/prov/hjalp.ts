// Gemensamt för proven: en tillfällig disk, en server på en ledig port och anrop som skickas precis som de skrivs.
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { DISKVARIABEL, lasDisk, skapaMappar, type Disk } from '../disk.ts';
import type { Fraga } from '../kontrakt.ts';
import { NYCKELVARIABEL, skapaSprites } from '../server.ts';

export const NYCKEL = 'prov-nyckel-'.repeat(4);
export const FRAGA: Fraga = { bord: 'bord-1', dealer: 'provdealer', plats: 2, handelse: 'satt_sig' };

/** En tom mapp som tas bort efter provet. */
export function tomMapp(t: TestContext): string {
  const mapp = mkdtempSync(join(tmpdir(), 'sprites-prov-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  return mapp;
}

/** En disk med alla mappar, som tas bort efter provet. */
export function tomDisk(t: TestContext): Disk {
  const disk = lasDisk({ [DISKVARIABEL]: tomMapp(t) })!;
  skapaMappar(disk);
  return disk;
}

type Val = Omit<Parameters<typeof skapaSprites>[0], 'miljo'> & { disk?: Disk | null; nyckel?: string | null };

/** Startar servern på en ledig port. Utan annat val har den provets nyckel och ingen disk. */
export async function starta(t: TestContext, { disk = null, nyckel = NYCKEL, ...val }: Val = {}): Promise<number> {
  const miljo = { ...(nyckel === null ? {} : { [NYCKELVARIABEL]: nyckel }), ...(disk ? { [DISKVARIABEL]: disk.rot } : {}) };
  const server = skapaSprites({ miljo, ...val });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return (server.address() as AddressInfo).port;
}

export type Anrop = { metod?: string; huvuden?: Record<string, string>; kropp?: string | Buffer };

/** Ett anrop där vägen går som den är skriven: fetch hade räknat bort ../ före sändningen. */
export async function anropa(port: number, vag: string, { metod = 'GET', huvuden = {}, kropp }: Anrop = {}) {
  const anrop = http.request({ host: '127.0.0.1', port, path: vag, method: metod, headers: huvuden, agent: false });
  anrop.end(kropp);
  const [svar] = (await once(anrop, 'response')) as [http.IncomingMessage];
  const bitar: Buffer[] = [];
  for await (const bit of svar) bitar.push(bit as Buffer);
  const text = Buffer.concat(bitar).toString('utf8');
  return { status: svar.statusCode, huvuden: svar.headers, text, json: (): unknown => JSON.parse(text) };
}

/** Frågan som spelservern ställer den: med nyckeln och som JSON. */
export const fraga = (port: number, kropp: unknown, huvuden: Record<string, string> = {}) =>
  anropa(port, '/fraga', {
    metod: 'POST',
    huvuden: { authorization: `Bearer ${NYCKEL}`, 'content-type': 'application/json', ...huvuden },
    kropp: typeof kropp === 'string' || Buffer.isBuffer(kropp) ? kropp : JSON.stringify(kropp),
  });
