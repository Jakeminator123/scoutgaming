import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Andringslage, skapaAndring } from '../andring.ts';

const json = (kropp: unknown, status = 200) => () => Promise.resolve(Response.json(kropp, { status }));
const lasJa = (ra: unknown): true | null => (typeof ra === 'object' && ra !== null && 'ok' in ra && ra.ok === true ? true : null);
const VILA: Andringslage = { laddar: false, last: false, fel: null };
const LADDAR: Andringslage = { ...VILA, laddar: true };

/** Varje klick får nästa svar i listan. */
function riggad(...svaren: (() => Promise<Response>)[]) {
  const anrop: unknown[] = [];
  const handelser: unknown[] = [];
  const hamta: typeof fetch = (vag, val) => {
    anrop.push([vag, val?.method, JSON.parse(String(val?.body))]);
    return (svaren.shift() ?? assert.fail('ett anrop för mycket'))();
  };
  const { gor } = skapaAndring({ visa: (lage) => handelser.push(lage), klar: (data) => handelser.push(['klar', data]), las: lasJa, hamta });
  return { tryck: () => gor('/api/prov', { scen: 'x' }), anrop, handelser };
}

test('två klick i rad ger ett anrop, och ett nej går att rätta och skicka igen', async () => {
  const { tryck, anrop, handelser } = riggad(json({ kod: 'finns' }, 409), json({ ok: true }));
  await Promise.all([tryck(), tryck()]);
  assert.deepEqual(anrop, [['/api/prov', 'POST', { scen: 'x' }]]);
  assert.deepEqual(handelser, [LADDAR, { ...VILA, fel: { ok: false, kod: 'finns' } }]);
  await tryck();
  assert.equal(anrop.length, 2);
  // Felet försvinner vid nästa försök, och klar kommer sist, när knapparna redan är öppna.
  assert.deepEqual(handelser.slice(2), [LADDAR, VILA, ['klar', true]]);
});

test('efter ett oklart svar är knapparna låsta, och nästa klick skickar ingenting', async () => {
  const oklara = {
    avbrott: () => Promise.reject(new TypeError('nätet')),
    'en webbsida': () => Promise.resolve(new Response('<!doctype html>')),
    'ja i fel form': json({ ok: 'ja' }),
    'databasen svarade inte': json({ kod: 'lagring' }, 503),
  };
  for (const [namn, svar] of Object.entries(oklara)) {
    const { tryck, anrop, handelser } = riggad(svar);
    await tryck();
    const sist = handelser.at(-1) as Andringslage;
    assert.deepEqual([sist.laddar, sist.last, sist.fel?.ok], [false, true, false], namn);
    await tryck();
    assert.deepEqual([anrop.length, handelser.length], [1, 2], namn);
  }
});
