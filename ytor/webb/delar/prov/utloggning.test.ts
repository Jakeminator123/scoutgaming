import assert from 'node:assert/strict';
import { test } from 'node:test';
import { utloggning } from '../../texter/spelare/utloggning.ts';
import { skapaUtloggning } from '../utloggning.ts';

const json = (kropp: unknown, status = 200) => () => Promise.resolve(Response.json(kropp, { status }));

/** Varje klick får nästa svar i listan. */
function riggad(yta: 'scout' | 'operator' | 'player', ...svaren: (() => Promise<Response>)[]) {
  const anrop: { vag: unknown; metod: unknown; kropp: unknown }[] = [];
  const lagen: string[] = [];
  const adresser: string[] = [];
  const hamta: typeof fetch = (vag, val) => {
    anrop.push({ vag, metod: val?.method, kropp: JSON.parse(String(val?.body)) });
    return (svaren.shift() ?? assert.fail('ett anrop för mycket'))();
  };
  const loggaUt = skapaUtloggning({ yta, visa: (lage) => lagen.push(lage), gaTill: (adress) => adresser.push(adress), hamta });
  return { loggaUt, anrop, lagen, adresser };
}

test('ett klick loggar ut från den egna ytan, och sidan byts efter ett säkert ja', async () => {
  for (const yta of ['scout', 'operator', 'player'] as const) {
    const { loggaUt, anrop, lagen, adresser } = riggad(yta, json({ ok: true }));
    await loggaUt();
    assert.deepEqual(anrop, [{ vag: '/api/konto/logga-ut', metod: 'POST', kropp: { yta } }]);
    assert.deepEqual(adresser, ['/']);
    assert.deepEqual(lagen, ['arbetar'], 'knappen ska vara upptagen tills den nya sidan är framme');
  }
});

test('med ett eget mål går ett säkert ja dit, och aldrig till startsidan', async () => {
  const adresser: string[] = [];
  await skapaUtloggning({ yta: 'player', till: '/provbolaget', visa: () => {}, gaTill: (adress) => adresser.push(adress), hamta: json({ ok: true }) })();
  assert.deepEqual(adresser, ['/provbolaget']);
});

test('ett nej, ett okänt svar eller ett avbrott byter aldrig sida och görs aldrig om av sig självt', async () => {
  const svaren = {
    'nej från servern': json({ kod: 'lagring' }, 503),
    'okänt fel': json({ message: 'inre text' }, 500),
    'ja med fel status': json({ ok: true }, 401),
    'ok falskt': json({ ok: false }),
    'ok med mer': json({ ok: true, fel: 'halvt' }),
    'ok som text': json({ ok: 'true' }),
    tomt: json(null),
    'en webbsida': () => Promise.resolve(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })),
    avbrott: () => Promise.reject(new TypeError('nätet')),
  };
  for (const [namn, svar] of Object.entries(svaren)) {
    const { loggaUt, anrop, lagen, adresser } = riggad('scout', svar);
    await loggaUt();
    assert.deepEqual(adresser, [], namn);
    assert.deepEqual(lagen, ['arbetar', 'fel'], namn);
    assert.equal(anrop.length, 1, namn);
  }
});

test('ett dubbelklick ger ett anrop, och efter ett fel går det att försöka igen', async () => {
  const { loggaUt, anrop, lagen, adresser } = riggad('operator', json({ kod: 'lagring' }, 503), json({ ok: true }));
  await Promise.all([loggaUt(), loggaUt()]);
  assert.equal(anrop.length, 1);
  assert.deepEqual(adresser, []);
  await loggaUt();
  assert.equal(anrop.length, 2);
  assert.deepEqual(adresser, ['/']);
  assert.deepEqual(lagen, ['arbetar', 'fel', 'arbetar'], 'felet ska försvinna vid nästa försök');
});

test('felet säger på båda språken att utfallet är okänt, och påstår aldrig att man är inloggad', () => {
  assert.match(utloggning.sv.gickInte, /vet inte om du är utloggad/);
  assert.match(utloggning.en.gickInte, /do not know if you are logged out/);
  assert.doesNotMatch(Object.values(utloggning).map(({ gickInte }) => gickInte).join(), /fortfarande|still/);
});
