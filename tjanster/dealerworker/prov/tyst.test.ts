// En anslutning som tystnar utan att stängas: svaren försvinner på vägen, och datorn märker inget. Riktig PostgreSQL bakom
// en mellanhand.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { skapaPool } from '@scout/grund-databas';
import type { PrivatLager } from '@scout/grund-filer';
import { nyProvdatabas } from '@scout/prov-databas';
import { inom } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { skapaSlinga } from '../slinga.ts';
import { INGET_OFFENTLIGT, jobbraden, koaJobb, laggInUnderlag, mapprader, PROVTYP } from './hjalp.ts';

/** Skickar allt vidare till databasen. tysta gör att de anslutningar som finns just då aldrig mer får ett svar. Nya går bra. */
async function mellanhand(t: TestContext, adress: string): Promise<{ adress: string; tysta(): number }> {
  const mal = new URL(adress);
  const oppna = new Map<Socket, Socket>();
  const server = createServer((klient) => {
    const databas = connect(Number(mal.port), mal.hostname);
    oppna.set(klient, databas);
    klient.on('error', () => {});
    databas.on('error', () => {});
    klient.on('close', () => {
      oppna.delete(klient);
      databas.destroy();
    });
    klient.pipe(databas).pipe(klient);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const klient of oppna.keys()) klient.destroy();
    server.close();
  });
  const ny = new URL(adress);
  ny.port = String((server.address() as AddressInfo).port);
  return {
    adress: ny.href,
    tysta() {
      for (const [klient, databas] of oppna) {
        databas.unpipe(klient);
        databas.resume();
      }
      return oppna.size;
    },
  };
}

test('tystnar databasen mitt i ett jobb eller i vilan töms mappen ändå, och slingan hämtar nästa jobb', { timeout: 120_000 }, async (t) => {
  const rot = await mkdtemp(join(tmpdir(), 'scout-tyst-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const databas = await nyProvdatabas(t);
  await laggInUnderlag(databas.admin);
  const studio = databas.som('studio');
  const emellan = await mellanhand(t, databas.adress('dealerworker'));
  const db = skapaPool({ adress: emellan.adress, ca: databas.ca, svarMs: 500 });
  t.after(() => db.end());
  const mappar = await oppnaMappar(rot);
  t.after(() => mappar.slapp());

  const rader: { handelse: string; jobb?: string; kod?: string }[] = [];
  const tills = async (handelse: string, jobb?: string): Promise<void> => {
    while (!rader.some((rad) => rad.handelse === handelse && rad.jobb === jobb)) await vanta(10);
  };
  let tystMittI = true;
  const slinga = skapaSlinga({
    db, mappar, offentligt: INGET_OFFENTLIGT, stada: null, logg: skapaLogg((rad) => void rader.push(JSON.parse(rad) as (typeof rader)[number])),
    privat: () => new Proxy({} as PrivatLager, { get: () => assert.fail('fillagret används inte här') }),
    jobbkoder: {
      [PROVTYP]: async () => {
        if (tystMittI) assert.ok(emellan.tysta() > 0);
        tystMittI = false;
        return { lage: 'klart' };
      },
    },
    tider: { vilaMs: 20, langstaVilaMs: 50, langstaFelMs: 50 },
  });
  t.after(() => inom(slinga.stoppa('stopp'), 5_000).catch(() => {}));
  const forst = await koaJobb(studio, 101);
  const kor = slinga.kor();

  await tills('mapp_tom', forst);
  const { lage, forsok, fel } = await jobbraden(databas.admin, forst);
  assert.deepEqual([lage, forsok, fel], ['queued', 1, 'databas'], 'avslutet fick inget svar, och jobbet får ett försök till');
  assert.equal(existsSync(join(rot, 'jobb', forst)), false);
  assert.ok((await mapprader(databas.admin))[0]?.tomd);

  // Nu vilar slingan. Nästa fråga till kön går på en anslutning som inte svarar.
  assert.ok(emellan.tysta() > 0);
  await tills('ko_fel');
  assert.equal(rader.find(({ handelse }) => handelse === 'ko_fel')?.kod, 'otillganglig');
  const nasta = await koaJobb(studio, 102);
  await tills('mapp_tom', nasta);
  assert.equal((await jobbraden(databas.admin, nasta)).lage, 'succeeded');
  await slinga.stoppa('stopp');
  await kor;
});
