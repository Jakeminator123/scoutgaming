import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lankfel } from '../../../../texter/fel/konto.ts';
import { type Begaranslage, skapaLankbegaran } from '../skicka.ts';

type Svara = () => Response | Promise<Response>;

const json = (data: unknown, status = 200, huvuden: Record<string, string> = {}) => Response.json(data, { status, headers: huvuden });
const ja = () => json({ ok: true });
const LADDAR: Begaranslage = { laddar: true, skickat: false, fel: null };
const SKICKAT: Begaranslage = { laddar: false, skickat: true, fel: null };

/** Formuläret utan webbläsare: det som ritades, och anropen. */
function formular(svara: Svara, { oppen = true } = {}) {
  const lagen: Begaranslage[] = [];
  const anrop: { vag: string; kropp: unknown }[] = [];
  const begaran = skapaLankbegaran({
    visa: (lage) => void lagen.push(lage),
    hamta: async (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)) });
      return svara();
    },
  });
  return { lagen, anrop, begaran, lamna: oppen ? begaran.oppna() : () => {} };
}

/** Ett svar som väntar tills provet släpper det. */
function vantande(svar: Svara) {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { slapp: resolve, svara: async () => promise.then(svar) };
}

// studio-login rad 69: ett ja säger aldrig om kontot finns, och mer än ett ja är inget ja.
test('varje namn ger samma besked, och ett svar som säger mer räknas inte som ett ja', async () => {
  for (const namn of ['prov', 'någon@exempel.test', 'finns.inte']) {
    const { lagen, anrop, begaran } = formular(ja);
    await begaran.begar(namn);
    assert.deepEqual(anrop, [{ vag: '/api/konto/nytt-losenord', kropp: { namn } }]);
    assert.deepEqual(lagen, [LADDAR, SKICKAT]);
  }
  const { lagen, begaran } = formular(() => json({ ok: true, finns: true, lank: 'PRIVAT' }));
  await begaran.begar('prov');
  assert.deepEqual(lagen, [LADDAR, { laddar: false, skickat: false, fel: { ok: false, kod: 'okant' } }]);
});

test('två snabba tryck ger ett anrop, och efter ett ja går inget mer iväg', async () => {
  const { slapp, svara } = vantande(ja);
  const { lagen, anrop, begaran } = formular(svara);
  const tryck = [begaran.begar('prov'), begaran.begar('prov')];
  slapp();
  await Promise.all(tryck);
  await begaran.begar('prov');
  assert.equal(anrop.length, 1);
  assert.deepEqual(lagen, [LADDAR, SKICKAT]);
});

// studio-login-client rad 51.
test('ett nej eller ett oklart svar ger ett anrop, utan serverns text, och sedan går det att försöka igen', async () => {
  const svaren: readonly (readonly [Svara, object])[] = [
    [() => json({ kod: 'for_manga', text: 'PRIVAT' }, 429, { 'Retry-After': '840' }), { kod: 'for_manga', vanta: 840 }],
    [() => json({ kod: 'lagring', text: 'PRIVAT' }, 503), { kod: 'lagring' }],
    [() => json({ kod: 'nekad' }, 403), { kod: 'nekad' }],
    [() => new Response('PRIVAT', { status: 502 }), { kod: 'okant' }],
    [() => Promise.reject(new Error('PRIVAT')), { kod: 'okant' }],
  ];
  for (const [svar, nej] of svaren) {
    const tur = [svar, ja];
    const { lagen, anrop, begaran } = formular(() => tur.shift()!());
    await begaran.begar('prov');
    const fel = lagen.at(-1)?.fel;
    assert.ok(fel);
    assert.deepEqual([anrop.length, fel], [1, { ok: false, ...nej }]);
    assert.doesNotMatch(lankfel(fel, 'sv'), /PRIVAT|kontot|finns/);
    await begaran.begar('prov');
    // Felet försvinner medan nästa försök pågår.
    assert.deepEqual(lagen.slice(2), [LADDAR, SKICKAT]);
  }
});

// studio-login rad 100.
test('innan sidan är levande skickas ingenting', async () => {
  const { lagen, anrop, begaran } = formular(ja, { oppen: false });
  await begaran.begar('prov');
  assert.deepEqual([anrop, lagen], [[], []]);
  begaran.oppna();
  await begaran.begar('prov');
  assert.equal(anrop.length, 1);
});

test('ett sent svar efter att sidan lämnats ändrar ingenting', async () => {
  for (const svar of [ja, () => json({ kod: 'lagring' }, 503)]) {
    const { slapp, svara } = vantande(svar);
    const { lagen, begaran, lamna } = formular(svara);
    const forsok = begaran.begar('prov');
    lamna();
    slapp();
    await forsok;
    assert.deepEqual(lagen, [LADDAR]);
  }
});
