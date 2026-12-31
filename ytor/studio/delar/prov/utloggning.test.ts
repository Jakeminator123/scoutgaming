import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { studio } from '../../texter/studio.ts';
import { skapaUtloggning } from '../utloggning.ts';

const json = (kropp: unknown, status = 200) => () => Promise.resolve(Response.json(kropp, { status }));

/** Varje klick får nästa svar i listan. */
function riggad(...svaren: (() => Promise<Response>)[]) {
  const anrop: { vag: unknown; metod: unknown; kropp: unknown }[] = [];
  const lagen: string[] = [];
  const adresser: string[] = [];
  const hamta: typeof fetch = (vag, val) => {
    anrop.push({ vag, metod: val?.method, kropp: JSON.parse(String(val?.body)) });
    return (svaren.shift() ?? assert.fail('ett anrop för mycket'))();
  };
  return { loggaUt: skapaUtloggning({ visa: (lage) => lagen.push(lage), gaTill: (adress) => adresser.push(adress), hamta }), anrop, lagen, adresser };
}

test('ett klick stänger Scouts konto på webben, och sidan byts efter ett säkert ja', async () => {
  const { loggaUt, anrop, lagen, adresser } = riggad(json({ ok: true }));
  await loggaUt();
  assert.deepEqual(anrop, [{ vag: '/api/konto/logga-ut', metod: 'POST', kropp: { yta: 'scout' } }]);
  assert.deepEqual(adresser, ['/']);
  assert.deepEqual(lagen, ['arbetar'], 'knappen ska vara upptagen tills den nya sidan är framme');
});

test('ett nej, ett okänt svar eller ett avbrott byter aldrig sida och görs aldrig om av sig självt', async () => {
  const svaren = {
    'nej från servern': json({ kod: 'lagring' }, 503),
    'ja med fel status': json({ ok: true }, 401),
    'ok falskt': json({ ok: false }),
    'ok med mer': json({ ok: true, fel: 'halvt' }),
    'ok som text': json({ ok: 'true' }),
    tomt: json(null),
    'en webbsida': () => Promise.resolve(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })),
    avbrott: () => Promise.reject(new TypeError('nätet')),
  };
  for (const [namn, svar] of Object.entries(svaren)) {
    const { loggaUt, anrop, lagen, adresser } = riggad(svar);
    await loggaUt();
    assert.deepEqual(adresser, [], namn);
    assert.deepEqual(lagen, ['arbetar', 'fel'], namn);
    assert.equal(anrop.length, 1, namn);
  }
});

test('ett dubbelklick ger ett anrop, och efter ett fel går det att försöka igen', async () => {
  const { loggaUt, anrop, lagen, adresser } = riggad(json({ kod: 'lagring' }, 503), json({ ok: true }));
  await Promise.all([loggaUt(), loggaUt()]);
  assert.equal(anrop.length, 1);
  assert.deepEqual(adresser, []);
  await loggaUt();
  assert.deepEqual(adresser, ['/']);
  assert.deepEqual(lagen, ['arbetar', 'fel', 'arbetar'], 'felet ska försvinna vid nästa försök');
});

test('utan AbortSignal.timeout skickas anropet ändå: äldre webbläsare saknar den', async () => {
  const riktig = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')!;
  // @ts-expect-error Funktionen tas bort som i en äldre webbläsare.
  delete AbortSignal.timeout;
  try {
    const { loggaUt, anrop, lagen, adresser } = riggad(json({ ok: true }));
    await loggaUt();
    assert.equal(anrop.length, 1, 'anropet ska ha skickats');
    assert.deepEqual(adresser, ['/']);
    assert.deepEqual(lagen, ['arbetar']);
  } finally {
    Object.defineProperty(AbortSignal, 'timeout', riktig);
  }
});

test('ett anrop som hänger avbryts efter 20 sekunder, och klockan släpps när svaret kom i tid', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signaler: AbortSignal[] = [];
  const lagen: string[] = [];
  const adresser: string[] = [];
  const svaren: (typeof fetch)[] = [
    // Svarar aldrig. Bara avbrottet avslutar det, som i en webbläsare.
    (_vag, val) => new Promise((_klar, nej) => val!.signal!.addEventListener('abort', () => nej(val!.signal!.reason))),
    () => Promise.resolve(Response.json({ ok: true })),
  ];
  const loggaUt = skapaUtloggning({
    visa: (lage) => lagen.push(lage),
    gaTill: (adress) => adresser.push(adress),
    hamta: (vag, val) => {
      signaler.push(val!.signal!);
      return svaren.shift()!(vag, val);
    },
  });

  const hanger = loggaUt();
  t.mock.timers.tick(19_999);
  assert.equal(signaler[0]!.aborted, false, 'för tidigt');
  t.mock.timers.tick(1);
  await hanger;
  assert.equal(signaler[0]!.aborted, true);
  assert.deepEqual(lagen, ['arbetar', 'fel']);
  assert.deepEqual(adresser, [], 'ett avbrott byter aldrig sida');

  await loggaUt();
  assert.deepEqual(adresser, ['/']);
  t.mock.timers.tick(60_000);
  assert.equal(signaler[1]!.aborted, false, 'klockan ska vara släppt när svaret är läst');
});

test('Något gick fel och Du har inte tillgång har alltid Logga ut: inloggningen skickar tillbaka till studion', () => {
  for (const fil of ['error.tsx', 'forbidden.tsx']) {
    // På en egen rad: varken i en kommentar eller bakom ett villkor.
    assert.match(readFileSync(join(import.meta.dirname, '../../app', fil), 'utf8'), /^\s*<Utloggning stor \/>$/m, fil);
  }
});

test('felet säger att utfallet är okänt, och påstår aldrig att man är inloggad', () => {
  assert.match(studio.gickInte, /vet inte om du är utloggad/);
  assert.doesNotMatch(studio.gickInte, /fortfarande/);
});
