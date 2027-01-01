// Två försök att spara samma egna rörelse samtidigt, mot en riktig PostgreSQL. Den ena väntar på den andra, och det blir en rörelse
// och en fil. Dealern och källan är fixturens.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { transaktion, type Tx } from '@scout/grund-databas';
import { skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { nyProvdatabas } from '@scout/prov-databas';
import { laggInFixtur, NU } from '@scout/prov-fixtur';
import type { Rorelse } from '../format.ts';
import { type Egenrorelse, laggEgenfil, sparaEgen } from '../lagring.ts';
import { NYCKEL, nyMapp } from './lagret-hjalp.ts';
import { helGiv, kallkort } from './provspar.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000b${nr}`;

async function varld(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  const studio = som('studio');
  const filer = nyMapp(t, 'filer');
  const lager = skapaPrivatLager({ klient: async () => skapaLokalKlient(filer), nyckel: () => NYCKEL, cacheMapp: nyMapp(t, 'cache') });
  const idt = async (tabell: string, slug: string): Promise<string> =>
    (await admin.query<{ id: string }>(`SELECT id FROM studio.${tabell} WHERE slug = $1`, [slug])).rows[0]!.id;
  const [dealerId, kallan] = [await idt('dealers', 'dealer-1'), await idt('motions', 'kort-1')];
  const rorelse: Rorelse = { ...helGiv(kallkort('P2H1C1')), gjordUr: { rorelse: kallan, version: 1, satt: 'flyttat kort' } };
  const antal = async (sql: string): Promise<number> => (await admin.query(sql)).rows.length;
  return {
    lagg: (nyckel: string): Promise<Egenrorelse> => laggEgenfil({ pool: studio, lager }, { nyckel, dealerId, personId: null, rorelse, nu: NU }),
    /** Med gott om tid, så att en lastad dator inte ger ett falskt fel. */
    gor: <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } }),
    sparade: async () => [
      await antal('SELECT FROM studio.motions WHERE dealer_id IS NOT NULL'),
      await antal('SELECT FROM studio.motion_versions WHERE derived_by IS NOT NULL'),
      await antal("SELECT FROM studio.assets WHERE path LIKE 'rorelser/%'"),
      readdirSync(filer, { recursive: true, encoding: 'utf8' }).filter((fil) => fil.endsWith('.json')).length,
    ],
    async iKo(): Promise<void> {
      for (const slut = Date.now() + 30_000; (await antal("SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")) === 0; await vanta(10)) {
        assert.ok(Date.now() < slut, 'den andra väntade aldrig på den första');
      }
    },
  };
}

test('två samtidiga försök med samma nyckel ger en rörelse och en fil', async (t) => {
  const v = await varld(t);
  const forsok = async (): Promise<readonly [string, string]> => {
    const egen = await v.lagg(nyttId(301));
    return [egen.id, await v.gor((tx) => sparaEgen(tx, egen, NU))];
  };
  const svar = await Promise.all([forsok(), forsok(), forsok()]);
  assert.equal(new Set(svar.map(([id]) => id)).size, 1);
  assert.deepEqual(svar.map(([, utfall]) => utfall).sort(), ['fanns', 'fanns', 'ny']);
  assert.deepEqual(await v.sparade(), [1, 1, 1, 1]);
});

test('den andra väntar på den första: sparas den finns rörelsen, och ångras den blir den andra ny', async (t) => {
  const v = await varld(t);
  for (const [nr, angras] of [false, true].entries()) {
    const egen = await v.lagg(nyttId(310 + nr));
    const [gjord, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const forsta = v.gor(async (tx) => {
      const utfall = await sparaEgen(tx, egen, NU);
      gjord.resolve();
      await grind.promise;
      if (angras) throw Error('beställningen gick inte');
      return utfall;
    });
    const utfallet = forsta.catch((fel: Error) => fel.message);
    await Promise.race([gjord.promise, forsta]);
    const andra = v.gor((tx) => sparaEgen(tx, egen, NU));
    await v.iKo().finally(grind.resolve);
    assert.deepEqual([await utfallet, await andra], angras ? ['beställningen gick inte', 'ny'] : ['ny', 'fanns']);
    assert.deepEqual(await v.sparade(), Array.from({ length: 4 }, () => nr + 1));
  }
});
