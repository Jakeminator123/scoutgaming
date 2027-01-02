import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { ANSLUTNINGSHUVUD, IngressFel, lasAnslutningshuvud, lasIngress, provaIngress, signera } from '../index.ts';
import { anrop, BORD, INGRESS, MILJO, NEKAD, signerat, SLAGEN, VAG, type Anrop } from './hjalp.ts';

const prova = (fraga: Anrop) => provaIngress(fraga, INGRESS);
/** De godkända huvudena, eller ett rött prov. */
function godkand(fraga: Anrop): Readonly<Record<string, string>> {
  const svar = prova(fraga);
  assert.ok(svar.ok && 'huvuden' in svar, `${fraga.method} ${fraga.url} nekades`);
  return svar.huvuden;
}
const fel = (kod: string, variabel: string) => (e: unknown): boolean => e instanceof IngressFel && e.kod === kod && e.variabel === variabel;

// Fall ur den gamla koden

test('bara rätt hemlighet på exakt de två adresserna kommer in', () => {
  const huvuden = godkand(signerat('kommando', { 'x-scout-labb': 'påhittad' }));
  assert.equal(huvuden['host'], 'spel.example.test');
  assert.equal(huvuden['cookie'], 'scout_session=prov');
  assert.equal(huvuden['origin'], INGRESS.publikAdress);
  assert.equal(huvuden['x-scout-labb'], undefined);
  assert.equal(huvuden['x-scout-hemlighet'], undefined);

  for (const andra of [
    { host: 'spel.example.test' },
    { 'x-scout-hemlighet': 'fel' },
    { 'x-scout-publik-adress': 'https://annan.example.test' },
    { 'x-forwarded-host': 'annan.example.test' },
    { 'x-forwarded-proto': 'http' },
  ]) assert.deepEqual(prova(signerat('kommando', andra)), NEKAD, JSON.stringify(andra));
  for (const url of ['/api/auth/lab/check', '/__vercel/admin', '/__vercel/lab/session', '/api/okand', `/api/shared-room/${BORD}/%63ommand`, `/api/shared-room/${BORD}/x/../command`]) {
    assert.deepEqual(prova({ ...signerat('kommando'), url }), NEKAD, url);
  }
});

test('anslutningen går genom samma ingress utan att ursprung eller uppgradering skrivs om', () => {
  const huvuden = godkand(signerat('anslutning'));
  assert.equal(huvuden['origin'], INGRESS.publikAdress);
  assert.equal(huvuden['upgrade'], 'websocket');
  assert.equal(huvuden['cookie'], 'scout_session=prov');
  for (const url of ['/speech-stream', '/lipsync-worker', '/admin-app/api/inputs/events']) {
    assert.deepEqual(prova({ ...signerat('anslutning'), url }), NEKAD, url);
  }
  assert.deepEqual(prova(anrop('GET', '/halsa', [['host', 'motor.example.test']])), { ok: true, slag: 'halsa' });
});

test('bordets anrop kräver hela signaturen och bär vidare det som inte är vårt', () => {
  for (const slag of ['kommando', 'skobevis', 'bolagsbevis', 'bocker'] as const) {
    const huvuden = godkand(signerat(slag, { 'if-none-match': '"fryst"', 'content-type': 'application/json' }));
    assert.equal(huvuden['if-none-match'], '"fryst"', slag);
    assert.equal(huvuden['content-type'], 'application/json', slag);
    assert.equal(huvuden['cookie'], 'scout_session=prov', slag);
    const utanSignatur = anrop(signerat(slag).method, VAG[slag], [['host', 'motor.example.test'], ['cookie', 'scout_session=prov']]);
    assert.deepEqual(prova(utanSignatur), NEKAD, slag);
  }
  for (const url of [`${VAG.kommando}/extra`, `/api/shared-room/${BORD}/okand`, `${VAG.skobevis}&extra=1`, `/api/shared-room/${BORD}/skobevis?sko=inget-uuid`]) {
    for (const slag of ['kommando', 'skobevis', 'bolagsbevis', 'bocker'] as const) assert.deepEqual(prova({ ...signerat(slag), url }), NEKAD, url);
  }
});

test('gamla vägar nekas, signerade eller inte', () => {
  const gamla = [
    '/', '/game', '/game?launch=prov', '/blackjack?dealer=prov', '/play', '/play/roulette', '/casino.html', '/v2', '/lab', '/bo', '/bo/login.html',
    '/studio', '/studio/activity', '/studio/api/project', '/admin-app/api/project', '//annan.example.test',
    '/media/site/runtime/web/videos/prov.mp4', '/roulette/assets/roulette-bord.png', '/api/v1/events',
    '/api/presentation/capabilities', '/api/presentation/registered-idle/prov/bord/7/prov', `/api/presentation/shared-room/${BORD}/config`,
    '/api/studio-preview', '/api/studio-clip-fit', '/api/operators', '/api/operators/', '/api/table', '/api/player',
    '/__cloud/health', '/__cloud/version', `/api/shared-room/${BORD}/chat`, `/api/shared-room/${BORD}/film-error`, `${VAG.anslutning}?chat-reactions=1`,
  ];
  for (const url of gamla) {
    for (const method of ['GET', 'HEAD', 'POST']) {
      assert.deepEqual(prova(anrop(method, url, [['host', 'motor.example.test']])), NEKAD, `${method} ${url}`);
      for (const slag of SLAGEN) assert.deepEqual(prova({ ...signerat(slag), method, url }), NEKAD, `${method} ${url}, signerad`);
    }
  }
});

test('en webbläsare kan inte förfalska signaturen, och besökarens nätadress går inte vidare', () => {
  const urWebblasaren = new Headers({
    origin: INGRESS.publikAdress, 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'annan.example.test', forwarded: 'for=203.0.113.9',
    'x-scout-hemlighet': 'forfalskad',
  });
  const signerade = signera(urWebblasaren, INGRESS);
  assert.equal(signerade.get('x-forwarded-for'), null);
  assert.equal(signerade.get('forwarded'), null);
  signerade.set('host', 'motor.example.test');
  const huvuden = godkand(anrop('POST', VAG.kommando, [...signerade]));
  assert.deepEqual(huvuden, { host: 'spel.example.test', origin: INGRESS.publikAdress });

  // Utan serverns hemlighet kommer inget in, vilken adress det än uppger.
  signerade.set('x-scout-hemlighet', 'forfalskad');
  assert.deepEqual(prova(anrop('POST', VAG.kommando, [...signerade])), NEKAD);
});

// Nya fall

test('inställningen: osatt ger null, och varje fel säger kod och variabel', () => {
  assert.deepEqual(lasIngress(MILJO), { publikAdress: MILJO.PUBLIK_ADRESS, spelserverAdress: MILJO.SPELSERVER_ADRESS, hemlighet: MILJO.INGRESS_HEMLIGHET });
  assert.equal(lasIngress({}), null);
  assert.equal(lasIngress({ PUBLIK_ADRESS: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '' }), null);

  for (const variabel of Object.keys(MILJO)) {
    for (const varde of [undefined, '']) assert.throws(() => lasIngress({ ...MILJO, [variabel]: varde }), fel('ingress_saknas', variabel), variabel);
  }
  for (const variabel of ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS']) {
    for (const varde of [
      'inte en adress', 'http://bord.example.test', 'https://bord.example.test/', 'https://bord.example.test/vag', 'https://bord.example.test?x=1',
      'https://Bord.example.test', 'https://bord.example.test:443', 'https://nagon@bord.example.test', 'https://bord.example.test\n',
      'https://localhost', 'https://localhost:3000', 'https://127.0.0.1', 'https://[::1]:3000',
    ]) assert.throws(() => lasIngress({ ...MILJO, [variabel]: varde }), fel('ingress_ogiltig', variabel), `${variabel} ${varde}`);
  }
  assert.throws(() => lasIngress({ ...MILJO, SPELSERVER_ADRESS: MILJO.PUBLIK_ADRESS }), fel('ingress_ogiltig', 'SPELSERVER_ADRESS'));

  const lang = 'prov-'.repeat(10);
  for (const varde of ['a'.repeat(31), `${lang}\n`, `${lang}\r\nx-prov: 1`, `${lang} ${lang}`, `${lang}å`, `${lang}\u007f`, 'å'.repeat(32)]) {
    assert.throws(() => lasIngress({ ...MILJO, INGRESS_HEMLIGHET: varde }), fel('ingress_ogiltig', 'INGRESS_HEMLIGHET'), JSON.stringify(varde));
  }
  assert.equal(lasIngress({ ...MILJO, INGRESS_HEMLIGHET: 'a'.repeat(32) })?.hemlighet, 'a'.repeat(32));
});

test('felet från inställningen bär aldrig värdet', () => {
  for (const variabel of Object.keys(MILJO)) {
    for (const varde of ['hemligt-varde', 'https://hemligt-varde:1/x', 'https://[hemligt-varde']) {
      assert.throws(() => lasIngress({ ...MILJO, [variabel]: varde }), (e: unknown) => {
        assert.ok(e instanceof IngressFel);
        assert.equal(e.cause, undefined);
        // inspect visar text, stack, cause och alla egna fält, alltså det en logg skulle skriva.
        assert.doesNotMatch(inspect(e, { showHidden: true, depth: 5 }), /hemligt-varde/);
        assert.equal(e.message, `${variabel} är ogiltig.`);
        return true;
      });
    }
  }
});

test('det signera skapar godtas för alla slagen, och varje huvud i signaturen behövs', () => {
  const signaturen = ['x-scout-hemlighet', 'x-scout-publik-adress', 'x-forwarded-host', 'x-forwarded-proto'];
  const nya = [...signera(new Headers(), INGRESS)].map(([namn]) => namn);
  assert.deepEqual(nya.sort(), signaturen.toSorted());
  for (const slag of SLAGEN) {
    assert.equal(prova(signerat(slag)).ok, true, slag);
    for (const namn of signaturen) {
      const varde = String(signerat(slag).headers[namn]);
      // Samma längd med ett annat sista tecken, inget värde alls och ett tomt värde.
      for (const andrat of [`${varde.slice(0, -1)}#`, undefined, '']) {
        assert.deepEqual(prova(signerat(slag, { [namn]: andrat })), NEKAD, `${slag} ${namn}=${andrat}`);
      }
    }
  }
});

test('en hemlighet med annan längd nekas utan undantag', () => {
  for (const varde of ['x', INGRESS.hemlighet.slice(1), `${INGRESS.hemlighet}x`, `${INGRESS.hemlighet}, ${INGRESS.hemlighet}`]) {
    assert.deepEqual(prova(signerat('kommando', { 'x-scout-hemlighet': varde })), NEKAD);
  }
});

test('signera ändrar varken det som skickas in eller host', () => {
  const urWebblasaren = new Headers({ host: 'spel.example.test', 'x-forwarded-for': '203.0.113.9', accept: '*/*' });
  const signerade = signera(urWebblasaren, INGRESS);
  assert.deepEqual([...urWebblasaren], [['accept', '*/*'], ['host', 'spel.example.test'], ['x-forwarded-for', '203.0.113.9']]);
  assert.equal(signerade.get('host'), 'spel.example.test');
  assert.equal(signerade.get('accept'), '*/*');
});

test('ett dubbelt huvud nekas: alla på anslutningen, de skyddade på kommandot och skobevisen', () => {
  const skyddade = ['Host', 'Origin', 'Cookie', 'Content-Length', 'X-Scout-Hemlighet', 'X-Scout-Prov', 'X-Forwarded-Host', 'X-Forwarded-For'];
  const ovriga = ['Accept', 'Accept-Language', 'Sec-WebSocket-Key'];
  for (const slag of SLAGEN) {
    for (const namn of [...skyddade, ...ovriga]) {
      const varde = String(signerat(slag).headers[namn.toLowerCase()] ?? '1');
      const dubbelt = signerat(slag, { [namn]: varde }, [[namn, varde]]);
      const nekas = slag === 'anslutning' || skyddade.includes(namn);
      assert.equal(prova(dubbelt).ok, !nekas, `${slag} ${namn}`);
      if (nekas) assert.deepEqual(prova(dubbelt), NEKAD);
      assert.equal(prova(signerat(slag, { [namn]: varde })).ok, true, `${slag} ${namn} en gång`);
    }
  }
});

test('kommandot, skobevisen och bokföringen får inte vara en uppgradering', () => {
  for (const slag of ['kommando', 'skobevis', 'bolagsbevis', 'bocker'] as const) {
    for (const upgrade of ['websocket', 'h2c', '']) assert.deepEqual(prova(signerat(slag, { upgrade })), NEKAD, `${slag} ${upgrade}`);
  }
});

test('anslutningen kräver uppgradering, publikt ursprung och en rimlig kaka, och tar inga andra bevis', () => {
  for (const andra of [
    { upgrade: undefined }, { upgrade: 'h2c' },
    { origin: undefined }, { origin: 'https://annan.example.test' }, { origin: INGRESS.spelserverAdress }, { origin: 'null' },
    { cookie: undefined }, { cookie: '' }, { cookie: 'a'.repeat(16_385) },
    { authorization: 'prov' }, { 'x-worker-id': 'prov' }, { 'sec-websocket-protocol': 'prov' },
  ]) assert.deepEqual(prova(signerat('anslutning', andra)), NEKAD, inspect(andra).slice(0, 80));
  for (const andra of [{ upgrade: 'WebSocket' }, { cookie: 'a' }, { cookie: 'a'.repeat(16_384) }]) {
    assert.equal(prova(signerat('anslutning', andra)).ok, true, inspect(andra).slice(0, 80));
  }
});

test('våra egna huvuden från en webbläsare tvättas bort på båda sidor', () => {
  const pahittade = { [ANSLUTNINGSHUVUD]: 'pahittad', 'x-scout-prov': '1', 'x-forwarded-port': '1', 'x-forwarded-for': '203.0.113.9', forwarded: 'for=203.0.113.9' };
  const signerade = signera(new Headers({ ...pahittade, 'x-prov': 'kvar' }), INGRESS);
  for (const namn of Object.keys(pahittade)) assert.equal(signerade.has(namn), false, `signera ${namn}`);
  assert.equal(signerade.get('x-prov'), 'kvar');

  for (const slag of SLAGEN) {
    const huvuden = godkand(signerat(slag, { ...pahittade, 'x-prov': 'kvar' }));
    assert.deepEqual(Object.keys(huvuden).filter((namn) => /^(?:x-scout-|x-forwarded-|forwarded)/.test(namn)), [], slag);
    assert.equal(huvuden['x-prov'], 'kvar', slag);
    assert.equal(huvuden['host'], 'spel.example.test', slag);
  }
});

test('molnets egna huvuden följer inte med på någon av sidorna, för där kan en inloggning ligga', () => {
  const molnets = {
    'x-vercel-oidc-token': 'prov', 'x-vercel-protection-bypass': 'prov', 'x-vercel-proxy-signature': 'prov', 'x-vercel-forwarded-for': '203.0.113.9',
  };
  const signerade = signera(new Headers({ ...molnets, 'x-prov': 'kvar' }), INGRESS);
  assert.deepEqual([...signerade.keys()].filter((namn) => namn.startsWith('x-vercel-')), []);
  assert.equal(signerade.get('x-prov'), 'kvar');

  for (const slag of SLAGEN) {
    const huvuden = godkand(signerat(slag, { ...molnets, 'x-prov': 'kvar' }));
    assert.deepEqual(Object.keys(huvuden).filter((namn) => namn.startsWith('x-vercel-')), [], slag);
    assert.equal(huvuden['x-prov'], 'kvar', slag);
  }
});

test('anslutningshuvudet: saknas, ett, två och trasigt', () => {
  const process = '3f0b7c1e-1111-4222-8333-abcdefabcdef';
  const varde = `v1.${process}.9e0b7c1e-1111-4222-b333-abcdefabcdef`;
  assert.equal(lasAnslutningshuvud([]), null);
  // Ett värde som råkar heta som huvudet är inget huvud.
  assert.equal(lasAnslutningshuvud(['Upgrade', 'websocket', 'X-Prov', ANSLUTNINGSHUVUD, 'Connection', 'Upgrade']), null);
  assert.equal(lasAnslutningshuvud(['Upgrade', 'websocket', 'X-Scout-Anslutning', varde]), varde);

  const trasigt = { message: 'Anslutningshuvudet är dubbelt eller trasigt.' };
  assert.throws(() => lasAnslutningshuvud([ANSLUTNINGSHUVUD, varde, 'X-Scout-Anslutning', varde]), trasigt);
  for (const fel of ['', 'v1', `v2${varde.slice(2)}`, `v1.${process}`, `${varde}.x`, ` ${varde}`, `${varde}, ${varde}`, varde.toUpperCase(),
    varde.replace('-4222-8', '-7222-8'), varde.replace('-b333-', '-c333-')]) {
    assert.throws(() => lasAnslutningshuvud([ANSLUTNINGSHUVUD, fel]), trasigt, fel);
  }
});

test('prövningen håller för huvuden som Node själv har läst', { timeout: 10_000 }, async (t) => {
  const server = http.createServer((fraga, svar) => svar.end(JSON.stringify(provaIngress(fraga, INGRESS))));
  server.on('upgrade', (fraga, uttag) => uttag.end(`HTTP/1.1 200 OK\r\n\r\n${JSON.stringify(provaIngress(fraga, INGRESS))}`));
  t.after(() => server.close());
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const adress = server.address();
  assert.ok(adress && typeof adress === 'object');

  const skicka = async ({ method, url, rawHeaders }: Anrop): Promise<unknown> => {
    const uttag = net.connect(adress.port, '127.0.0.1');
    // Annars håller ett obesvarat anrop processen vid liv när provet är rött.
    t.after(() => uttag.destroy());
    const rader = rawHeaders.flatMap((namn, plats) => (plats % 2 === 0 ? [`${namn}: ${rawHeaders[plats + 1]}`] : []));
    if (!rawHeaders.includes('connection')) rader.push('Connection: close');
    if (method === 'POST' && !rawHeaders.includes('content-length')) rader.push('Content-Length: 0');
    uttag.write(`${method} ${url} HTTP/1.1\r\n${rader.join('\r\n')}\r\n\r\n`);
    let svar = '';
    for await (const bit of uttag.setEncoding('utf8')) svar += String(bit);
    return JSON.parse(svar.slice(svar.indexOf('{'), svar.lastIndexOf('}') + 1));
  };

  for (const slag of SLAGEN) {
    const svar = await skicka(signerat(slag, {}, [['X-Scout-Anslutning', 'pahittad'], ['X-Prov', 'kvar']]));
    assert.partialDeepStrictEqual(svar, { ok: true, slag, huvuden: { host: 'spel.example.test', cookie: 'scout_session=prov', 'x-prov': 'kvar' } });
    assert.doesNotMatch(JSON.stringify(svar), /x-scout|x-forwarded/);
    for (const dubblett of [
      ['Origin', INGRESS.publikAdress], ['Cookie', 'annan=1'], ['X-Scout-Hemlighet', INGRESS.hemlighet], ['X-Forwarded-Proto', 'https'],
    ] as const) assert.deepEqual(await skicka(signerat(slag, {}, [dubblett])), NEKAD, `${slag} ${dubblett[0]}`);
  }
});
