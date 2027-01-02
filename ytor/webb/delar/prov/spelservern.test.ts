// Anropen till spelservern med ett påhittat svar: vad som skickas, vart, och vad varje svar blir. Inget nät.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Ingress } from '@scout/grund-ingress';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { type Anropsdelar, hamtaBokkontroll, hamtaKortlekar, spelservernSvarar } from '../spelservern.ts';

const BORD = '0b7f3c1e-5d2a-4f6b-8c9d-1e2f3a4b5c6d';
const SKO = '9a0e7c14-2b3d-4e5f-8a6b-7c8d9e0f1a2b';
const ANNAN = '9a0e7c14-2b3d-4e5f-8a6b-7c8d9e0f1a2c';
const KOPPLING: Ingress = { publikAdress: 'https://webb.example.test', spelserverAdress: 'https://spel.example.test', hemlighet: 'prov-'.repeat(8) };
const KAKOR = { scout: '__Host-scout=scoutnyckel', operator: '__Host-bolag=bolagsnyckel' } as const;
const sidans = () => new Headers({
  cookie: `annan=1; ${KAKOR.scout}; __Host-spelare=spelarnyckel; ${KAKOR.operator}`,
  'x-scout-hemlighet': 'egen', 'x-real-ip': '192.0.2.1', authorization: 'egen', host: 'webb.example.test',
});

const sko = { skoId: SKO, commitment: 'a'.repeat(64), oppnad: 1_000, stangd: 2_000 };
const LISTAN: Skobevissvar = { skor: [sko], vald: null };
const VALD: Skobevissvar = { skor: [sko], vald: { status: 'incomplete', ...sko, sparning: { status: 'unavailable', reason: 'audit_incomplete' } } };

type Anrop = { adress: string; init: RequestInit };
/** svarar ger svaret, eller kastar. Anropen och loggen sparas. */
function prov(t: TestContext, svarar: (init: RequestInit) => Response | Promise<Response>, mer: Partial<Anropsdelar> = {}) {
  const anrop: Anrop[] = [];
  const { mock } = t.mock.method(console, 'error', () => {});
  const hamta = (async (adress: URL, init: RequestInit) => {
    anrop.push({ adress: adress.href, init });
    return svarar(init);
  }) as unknown as typeof fetch;
  const delar: Partial<Anropsdelar> = { hamta, koppling: () => KOPPLING, ...mer };
  return {
    anrop,
    logg: () => mock.calls.map(({ arguments: rad }) => rad.join(' ')),
    lever: () => spelservernSvarar(delar),
    bokforingen: () => hamtaBokkontroll(sidans(), delar),
    lekar: (skoId: string | null = null, yta: 'scout' | 'operator' = 'scout') => hamtaKortlekar({ yta, huvuden: sidans(), bordId: BORD, skoId }, delar),
  };
}
/** Börjar ett svar som aldrig tar slut. Strömmen faller när anropet avbryts, som i den riktiga fetch. */
const utanSlut = ({ signal }: RequestInit): Response => new Response(new ReadableStream({
  start(strom) {
    strom.enqueue(new TextEncoder().encode('{"lever":true,'));
    signal?.addEventListener('abort', () => strom.error(signal.reason));
  },
}));
test('varje yta frågar sin egen väg, signerat och med bara sin egen kaka', async (t) => {
  for (const [yta, vag] of [['scout', 'skobevis'], ['operator', 'bolagsbevis']] as const) {
    for (const [skoId, fraga, svaret] of [[null, '', LISTAN], [SKO, `?sko=${SKO}`, VALD]] as const) {
      const { anrop, lekar, logg } = prov(t, () => Response.json(svaret));
      assert.deepEqual(await lekar(skoId, yta), { slag: 'last', svar: svaret });
      assert.deepEqual(anrop.map(({ adress }) => adress), [`https://spel.example.test/api/shared-room/${BORD}/${vag}${fraga}`]);
      const { headers, cache, redirect, method = 'GET' } = anrop[0]!.init;
      assert.deepEqual([method, cache, redirect], ['GET', 'no-store', 'error']);
      assert.deepEqual(Object.fromEntries(headers as Headers), {
        cookie: KAKOR[yta],
        'x-scout-hemlighet': KOPPLING.hemlighet,
        'x-scout-publik-adress': KOPPLING.publikAdress,
        'x-forwarded-host': 'webb.example.test',
        'x-forwarded-proto': 'https',
      });
      assert.deepEqual(logg(), []);
    }
  }
});

test('hälsan frågas osignerat, och bara lever och klar på riktigt är ja', async (t) => {
  const ja = prov(t, () => Response.json({ lever: true, klar: true, commit: null, coreSha: null }));
  assert.equal(await ja.lever(), true);
  assert.equal(ja.anrop[0]!.adress, 'https://spel.example.test/halsa');
  assert.deepEqual([...(ja.anrop[0]!.init.headers as Headers)], []);
  assert.equal(ja.anrop[0]!.init.redirect, 'error');

  const nej: [string, () => Response][] = [
    ['inte klar', () => Response.json({ lever: true, klar: false })],
    ['lever inte', () => Response.json({ lever: false, klar: true })],
    ['bara nästan sant', () => Response.json({ lever: 1, klar: 'true' })],
    ['fel status', () => Response.json({ lever: true, klar: true }, { status: 503 })],
    ['inget objekt', () => Response.json(null)],
    ['en annan sida', () => new Response('<html>')],
  ];
  for (const [namn, svaret] of nej) assert.equal(await prov(t, svaret).lever(), false, namn);
});

test('bokföringen frågas signerat med bara chefens kaka, och bara ett helt svar är ett utfall', async (t) => {
  const SVARET = { senast: { vid: 1_000, avvikelser: 2 }, misslyckad: null };
  const ja = prov(t, () => Response.json(SVARET));
  assert.deepEqual(await ja.bokforingen(), SVARET);
  const { headers, cache, redirect, method = 'GET' } = ja.anrop[0]!.init;
  assert.deepEqual([ja.anrop[0]!.adress, method, cache, redirect], ['https://spel.example.test/api/drift/bocker', 'GET', 'no-store', 'error']);
  assert.deepEqual([(headers as Headers).get('cookie'), (headers as Headers).get('x-scout-hemlighet')], [KAKOR.scout, KOPPLING.hemlighet]);
  assert.ok(!(headers as Headers).has('authorization') && !(headers as Headers).has('x-real-ip'));

  for (const [namn, svaret, kod] of [
    ['äldre', () => new Response(null, { status: 421 }), 'fel_status 421'], ['utan rätt', () => Response.json({ kod: 'nekad' }, { status: 403 }), 'fel_status 403'],
    ['fel status', () => Response.json(SVARET, { status: 503 }), 'fel_status 503'], ['fel form', () => Response.json({ senast: {} }), 'trasigt_svar 200'],
    ['en annan sida', () => new Response('<html>'), 'trasigt_svar 200'],
  ] as const) {
    const { bokforingen, logg } = prov(t, svaret);
    assert.equal(await bokforingen(), null, namn);
    assert.deepEqual(logg(), [`Bokföringen hos spelservern: ${kod}`], namn);
  }
  const utan = prov(t, () => Response.json(SVARET), { koppling: () => null });
  assert.deepEqual([await utan.bokforingen(), utan.anrop], [null, []]);
});

test('utan koppling går inget anrop, och inget kastas när kopplingen faller', async (t) => {
  for (const koppling of [() => null, () => { throw new Error(KOPPLING.hemlighet); }]) {
    const { anrop, lever, lekar, logg } = prov(t, () => Response.json(LISTAN), { koppling });
    assert.equal(await lever(), false);
    assert.deepEqual(await lekar(), { slag: 'olast' });
    assert.deepEqual(anrop, []);
    assert.ok(!logg().join().includes(KOPPLING.hemlighet));
  }
});

test('404 är saknas bara när spelservern själv säger det', async (t) => {
  const med = (kropp: string) => prov(t, () => new Response(kropp, { status: 404 })).lekar(SKO);
  assert.deepEqual(await med('{"kod":"saknas","begaran":"1"}'), { slag: 'saknas' });
  for (const kropp of ['', 'Not Found', '{"kod":"annat"}', 'null']) assert.deepEqual(await med(kropp), { slag: 'olast' }, kropp);
});

test('en äldre spelserver, ett fel och ett trasigt svar är olast, aldrig ett utfall', async (t) => {
  const svaren: [string, () => Response, string][] = [
    ['äldre', () => new Response(null, { status: 421 }), 'fel_status 421'],
    ['fel', () => Response.json({ kod: 'bordet_otillgangligt' }, { status: 503 }), 'fel_status 503'],
    ['saknas med fel status', () => Response.json({ kod: 'saknas' }, { status: 500 }), 'fel_status 500'],
    ['trasig text', () => new Response('{"skor":['), 'trasigt_svar 200'],
    ['fel form', () => Response.json({ skor: [{ skoId: SKO }], vald: null }), 'trasigt_svar 200'],
  ];
  for (const [namn, svaret, kod] of svaren) {
    const { lekar, logg } = prov(t, svaret);
    assert.deepEqual(await lekar(), { slag: 'olast' }, namn);
    assert.deepEqual(logg(), [`Kortlekarna hos spelservern: ${kod}`], namn);
  }
});

test('ett svar om en annan kortlek än den valda visas aldrig', async (t) => {
  for (const [skoId, svaret] of [[ANNAN, VALD], [SKO, LISTAN], [null, VALD]] as const) {
    assert.deepEqual(await prov(t, () => Response.json(svaret)).lekar(skoId), { slag: 'olast' }, String(skoId));
  }
});

test('tidsgränsen gäller också ett svar som har börjat men aldrig tar slut', { timeout: 10_000 }, async (t) => {
  // Tidsgränsen håller inte processen vid liv, så provet gör det. after körs också när provet faller på sin egen tid.
  const klocka = setInterval(() => {}, 1_000);
  t.after(() => clearInterval(klocka));
  const { lever, lekar, logg } = prov(t, utanSlut, { ms: 5 });
  assert.equal(await lever(), false);
  assert.deepEqual(await lekar(), { slag: 'olast' });
  assert.deepEqual(logg(), ['Hälsan hos spelservern: for_sent', 'Kortlekarna hos spelservern: for_sent']);
});

test('loggen får en fast kod, aldrig adressen, kakan, hemligheten eller svaret', async (t) => {
  const { lever, lekar, logg } = prov(t, ({ headers }) => {
    throw new TypeError(`${KOPPLING.spelserverAdress} ${JSON.stringify([...(headers as Headers)])}`);
  });
  assert.equal(await lever(), false);
  assert.deepEqual(await lekar(SKO), { slag: 'olast' });
  assert.deepEqual(logg(), ['Hälsan hos spelservern: inget_svar', 'Kortlekarna hos spelservern: inget_svar']);

  const trasigt = prov(t, () => new Response('hemligt svar', { status: 500 }));
  await trasigt.lekar();
  assert.deepEqual(trasigt.logg(), ['Kortlekarna hos spelservern: fel_status 500']);
});
