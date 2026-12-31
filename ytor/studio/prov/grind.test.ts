// Grinden för filer med en verklig person: bara exakt ja öppnar, och den prövas innan databasen tillfrågas.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Tx } from '@scout/grund-databas';
import { kravPersonfil } from '../app/api/filregler.ts';
import { personfilerOppna } from '../grind.ts';
import { tomMiljo } from './miljohjalp.ts';

tomMiljo();
const PERSON = '00000000-0000-4000-8000-000000000001';
const NU = new Date('2027-01-02T12:00:00Z');

test('bara exakt ja öppnar', () => {
  assert.equal(personfilerOppna({}), false);
  assert.equal(personfilerOppna(), false);
  for (const varde of ['', ' ', 'nej', 'JA', 'Ja', ' ja', 'ja ', 'jaa', 'j', 'true', '1', 'yes', 'on']) assert.equal(personfilerOppna({ PERSONFILER_OPPNA: varde }), false, `"${varde}"`);
  assert.equal(personfilerOppna({ PERSONFILER_OPPNA: 'ja' }), true);
});

test('stängd nekar varje person, öppen kräver personens ja, och en fil utan person berörs inte', async (t) => {
  t.after(tomMiljo);
  const fragor: string[] = [];
  /** Personen är aktiv men har inte lämnat något ja. */
  const tx = {
    lage: 'skriv',
    query: async (sql: string) => {
      fragor.push(sql);
      return { rows: sql.includes('FROM studio.persons') ? [{ label: 'Prov', status: 'active' }] : [] };
    },
  } as unknown as Tx;

  await kravPersonfil(tx, null, NU);
  await assert.rejects(kravPersonfil(tx, PERSON, NU), { kod: 'nekad' });
  assert.deepEqual(fragor, []);

  process.env.PERSONFILER_OPPNA = 'ja';
  await kravPersonfil(tx, null, NU);
  assert.deepEqual(fragor, []);
  await assert.rejects(kravPersonfil(tx, PERSON, NU), { kod: 'samtycke_saknas' });
  assert.match(fragor[0]!, /pg_advisory_xact_lock_shared\(10/);

  // Tas värdet bort är den stängd igen, i samma process.
  delete process.env.PERSONFILER_OPPNA;
  await assert.rejects(kravPersonfil(tx, PERSON, NU), { kod: 'nekad' });
});

test('ingen fil i studion öppnar grinden, och bara grind.ts läser den', () => {
  const rot = join(import.meta.dirname, '..');
  const filer = readdirSync(rot, { recursive: true, encoding: 'utf8' })
    .filter((fil) => /\.(?:tsx?|json)$/.test(fil) && !/^(?:\.next|node_modules|prov)[\\/]/.test(fil) && !fil.endsWith('.tsbuildinfo'));
  assert.ok(filer.length > 40);
  assert.deepEqual(filer.filter((fil) => readFileSync(join(rot, fil), 'utf8').includes('PERSONFILER_OPPNA')), ['grind.ts']);
});
