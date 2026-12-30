// Mejlet med länken, mot en påhittad leverantör. Inget prov når nätet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skapaMejl } from '../mejl.ts';
import type { Brev, Mejl, Mejlval } from '../typer.ts';

const URSPRUNG = 'https://prov.example';
const VAL: Mejlval = { nyckel: 'pahittad-nyckel', avsandare: 'post@prov.example', ursprung: URSPRUNG, lankvag: '/valj-losenord' };
const NYCKEL = 'a'.repeat(43);
const ADRESS = `${URSPRUNG}/valj-losenord?t=${NYCKEL}`;
const BREV: Brev = { till: 'egen+prov@mottagare.example', slag: 'invite', lank: NYCKEL, mottagare: 'scout' };

type Kropp = { from: string; to: string[]; subject: string; text: string; html: string };
function fanga(svara: () => Promise<Response> = async () => Response.json({ id: 'kvitto' })): {
  mejl: Mejl;
  anrop: { adress: string; init: RequestInit }[];
  kropp(nr?: number): Kropp;
} {
  const anrop: { adress: string; init: RequestInit }[] = [];
  const hamta = (async (adress: string, init: RequestInit) => {
    anrop.push({ adress, init });
    return svara();
  }) as typeof fetch;
  return { mejl: skapaMejl({ ...VAL, hamta }), anrop, kropp: (nr = 0) => JSON.parse(anrop[nr]!.init.body as string) as Kropp };
}

test('en halv eller trasig inställning stoppar starten, och felet visar aldrig nyckeln', () => {
  for (const andring of [
    { avsandare: '' },
    { avsandare: undefined },
    { avsandare: 'Namn <post@prov.example>' },
    { avsandare: 'post@127.0.0.1' },
    { avsandare: 'post@prov.example\r\nBcc: annan@prov.example' },
    { nyckel: '' },
    { nyckel: undefined },
    { nyckel: ' pahittad-nyckel ' },
    { ursprung: 'http://prov.example' },
    { ursprung: `${URSPRUNG}/logga-in` },
    { ursprung: 'prov' },
    { lankvag: '//annan.example/valj' },
    { lankvag: 'valj-losenord' },
    { lankvag: '/valj-losenord?t=1' },
    { lankvag: '/../valj' },
  ]) {
    assert.throws(
      () => skapaMejl({ ...VAL, ...andring } as Mejlval),
      (fel: Error) => fel.message.startsWith('Mejlets inställning') && !fel.message.includes('pahittad'),
      JSON.stringify(andring),
    );
  }
});

test('inbjudan och återställning går från den egna avsändaren med länken till det egna ursprunget', async () => {
  const { mejl, anrop, kropp } = fanga();
  for (const slag of ['invite', 'reset'] as const) assert.deepEqual(await mejl.skicka({ ...BREV, slag }), { skickat: true });
  assert.equal(anrop.length, 2);
  for (const [nr, { adress, init }] of anrop.entries()) {
    assert.equal(adress, 'https://api.resend.com/emails');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${VAL.nyckel}`);
    assert.equal(init.signal!.aborted, false);
    const brev = kropp(nr);
    assert.equal(brev.from, `Scout Gaming <${VAL.avsandare}>`);
    assert.deepEqual(brev.to, [BREV.till]);
    assert.ok(brev.html.includes(`href="${ADRESS}"`));
    for (const text of [brev.text, brev.html]) {
      assert.ok(text.includes(ADRESS) && text.includes(BREV.till));
      assert.match(text, /administratör hos Scout Gaming/);
      assert.match(text, /kan användas en gång/);
      assert.match(text, /Lösenord skickas aldrig via e-post/);
    }
    assert.equal(JSON.stringify(brev).includes(VAL.nyckel), false);
  }
  const [inbjudan, aterstall] = [kropp(0), kropp(1)];
  assert.match(inbjudan.subject, /Inbjudan/);
  assert.match(aterstall.subject, /Återställ lösenord/);
  assert.match(inbjudan.text, /72 timmar/);
  assert.match(inbjudan.html, /Aktivera kontot och välj lösenord/);
  assert.match(aterstall.text, / 2 timmar/);
  assert.match(aterstall.html, /Välj nytt lösenord/);
});

test('den som inte är administratör får aldrig ett brev som säger det', async () => {
  const { mejl, kropp } = fanga();
  let nr = 0;
  for (const mottagare of ['scout', 'operator'] as const) {
    for (const slag of ['invite', 'reset'] as const) {
      await mejl.skicka({ ...BREV, mottagare, slag });
      const { subject, text } = kropp(nr++);
      // Det sista stycket säger att en administratör kan skicka en ny länk.
      const [rubrik, inledning] = text.split('\n\n');
      assert.equal(/administratör/.test(subject + rubrik + inledning), mottagare === 'scout');
      assert.equal(/bolagspersonal/.test(subject + rubrik + inledning), mottagare === 'operator');
    }
  }
});

test('mottagarens tecken kodas i HTML men inte i kuvertet och texten', async () => {
  const { mejl, kropp } = fanga();
  const till = "a&'b@mottagare.example";
  assert.deepEqual(await mejl.skicka({ ...BREV, till }), { skickat: true });
  const brev = kropp();
  assert.deepEqual(brev.to, [till]);
  assert.ok(brev.text.includes(till));
  assert.ok(brev.html.includes('a&amp;&#39;b@mottagare.example'));
  assert.equal(brev.html.includes(till), false);
});

test('trasiga mottagare, länkar och slag når aldrig leverantören', async () => {
  const { mejl, anrop } = fanga();
  for (const andring of [
    { slag: 'eget' },
    { mottagare: undefined },
    { mottagare: 'player' },
    { mottagare: 'admin' },
    { till: 'a@mottagare.example,b@mottagare.example' },
    { till: 'egen@mottagare.example\nBcc: annan@mottagare.example' },
    { till: undefined },
    { lank: 'kort' },
    { lank: `${NYCKEL}a` },
    { lank: `${'a'.repeat(42)}&` },
    { lank: `https://annan.example/valj-losenord?t=${NYCKEL}` },
    { lank: undefined },
  ]) assert.deepEqual(await mejl.skicka({ ...BREV, ...andring } as Brev), { skickat: false }, JSON.stringify(andring));
  assert.equal(anrop.length, 0);
});

test('bolagets brev bär bolagets namn och rollen, kodade i HTML och utelämnade när de är trasiga', async () => {
  const { mejl, kropp } = fanga();
  const operator: Brev = { ...BREV, mottagare: 'operator', bolag: 'Bolag A & Co', roll: 'Läsare "ett"' };
  assert.deepEqual(await mejl.skicka(operator), { skickat: true });
  const forsta = kropp(0);
  assert.match(forsta.subject, /Inbjudan – bolagspersonal/);
  assert.match(forsta.text, /bolagspersonal hos Bolag A & Co med rollen Läsare "ett"\./);
  assert.ok(forsta.text.includes(ADRESS));
  assert.ok(forsta.html.includes('Bolag A &amp; Co') && forsta.html.includes('Läsare &quot;ett&quot;'));
  assert.equal(forsta.html.includes('Bolag A & Co'), false);
  for (const [nr, trasig] of [{ bolag: '', roll: '' }, { bolag: 'Bolag\nA', roll: 'Läs\u0000are' }].entries()) {
    assert.deepEqual(await mejl.skicka({ ...operator, slag: 'reset', ...trasig }), { skickat: true });
    assert.match(kropp(nr + 1).text, /gäller ditt konto som bolagspersonal\.\n/);
  }
});

test('ett nej, en omdirigering och ett osäkert utskick är misslyckade och görs aldrig om', async () => {
  for (const svara of [
    async () => new Response(null, { status: 401 }),
    async () => new Response(null, { status: 307 }),
    async () => {
      throw new Error('leverantörens egen text');
    },
  ]) {
    const { mejl, anrop } = fanga(svara);
    assert.deepEqual(await mejl.skicka(BREV), { skickat: false });
    assert.equal(anrop.length, 1);
  }
});
