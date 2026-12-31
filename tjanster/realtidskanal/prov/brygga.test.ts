// Bryggan med låtsade anslutningar och låtsad klocka. Det första provet går över en riktig anslutning.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Socket } from 'node:net';
import { test, type TestContext } from 'node:test';
import { setImmediate as varv, setTimeout as vanta } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { skapaBrygga, TAK } from '../brygga.ts';
import { LatsadAnslutning, latsadSpelserver, taEmot } from './hjalp.ts';

/** En brygga med spelservern på ena sidan. Webbläsaren kopplas in av provet, om inte kopplad är sann. */
function brygga(t: TestContext, { kopplad = true, tak = {} }: { kopplad?: boolean; tak?: Parameters<typeof skapaBrygga>[1] } = {}) {
  const spelservern = new LatsadAnslutning();
  const webblasaren = new LatsadAnslutning();
  const bryggan = skapaBrygga(spelservern, tak);
  if (kopplad) void bryggan.koppla(webblasaren);
  let klara = 0;
  void bryggan.klar.then(() => klara++);
  t.after(() => bryggan.avbryt());
  return {
    bryggan,
    spelservern,
    webblasaren,
    /** Sant när bryggan har avslutats, exakt en gång. */
    klar: async () => {
      await varv();
      return klara === 1;
    },
  };
}
const klocka = (t: TestContext) => t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });

test('bryggan släpper inte en kork som någon annan har satt, och ramarna kommer fram hela och i ordning', { timeout: 5_000 }, async (t) => {
  // Bryggans webbläsarsida är en riktig anslutning, och klienten är andra änden av den.
  const oppnad = Promise.withResolvers<WebSocket>();
  const server = await latsadSpelserver(t, taEmot(oppnad.resolve));
  const klient = new server.WebSocket('wss://motor.example.test/', [], {
    headers: {}, followRedirects: false, perMessageDeflate: false, handshakeTimeout: 3_000, maxPayload: 1024,
  });
  t.after(() => klient.terminate());
  const ramar: { text: string; binar: boolean }[] = [];
  klient.on('message', (data, binar) => ramar.push({ text: data.toString('latin1'), binar }));
  const [webblasaren] = await Promise.all([oppnad.promise, once(klient, 'open')]);
  const uttag = (webblasaren as unknown as { _socket: Socket })._socket;

  const spelservern = new LatsadAnslutning();
  const bryggan = skapaBrygga(spelservern);
  void bryggan.koppla(webblasaren);
  spelservern.far('klar');
  await once(klient, 'message');
  assert.equal(uttag.writableCorked, 0);
  uttag.cork();
  spelservern.far('senare');
  spelservern.far('\x01\x02\x03', true);
  // En brygga som släpper korken i ett senare varv ska också synas, och en ram som smet förbi ska hinna fram.
  await vanta(25);
  assert.equal(uttag.writableCorked, 1);
  assert.ok(webblasaren.bufferedAmount > 0);
  assert.equal(ramar.length, 1);
  uttag.uncork();
  while (ramar.length < 3) await once(klient, 'message');
  assert.deepEqual(ramar, [{ text: 'klar', binar: false }, { text: 'senare', binar: false }, { text: '\x01\x02\x03', binar: true }]);

  const stangd = once(klient, 'close');
  spelservern.stangs(1000, '');
  assert.equal((await stangd)[0], 1000);
  await bryggan.klar;
});

test('ett skrivfel stänger båda sidor med 1011 och skickar inte om', async (t) => {
  for (const kastar of [false, true]) {
    for (const riktning of ['till webbläsaren', 'till spelservern']) {
      const { spelservern, webblasaren, klar } = brygga(t);
      const [fran, till] = riktning === 'till webbläsaren' ? [spelservern, webblasaren] : [webblasaren, spelservern];
      let forsok = 0;
      till.send = (_data, _val, svara) => {
        forsok++;
        const fel = Object.assign(new Error('innehållet'), { code: 'EPIPE' });
        if (kastar) throw fel;
        svara(fel);
      };
      fran.far('en');
      fran.far('två');
      assert.equal(forsok, 1, riktning);
      for (const sida of [spelservern, webblasaren]) assert.deepEqual([sida.koder, sida.skal], [[1011], ['Transport closed']], riktning);
      assert.ok(await klar());
    }
  }
  for (const sida of ['spelservern', 'webblasaren'] as const) {
    const allt = brygga(t);
    allt[sida].emit('error', new Error('read ECONNRESET'));
    assert.deepEqual([allt.spelservern.koder, allt.webblasaren.koder], [[1011], [1011]], sida);
  }
});

test('en spelserver som försvinner utan stängningsram blir 1012 hos webbläsaren, och andra koder går vidare som de är', async (t) => {
  for (const [kod, vidare] of [[1006, 1012], [1005, 1012], [1011, 1011], [1001, 1001], [1000, 1000], [4001, 4001], [1004, 1011]]) {
    const { spelservern, webblasaren, klar } = brygga(t);
    spelservern.stangs(kod);
    assert.deepEqual(webblasaren.koder, [vidare], `spelservern ${kod}`);
    assert.deepEqual(spelservern.koder, []);
    assert.ok(await klar());
  }
  // Före webbläsarens 101 hålls stängningen kvar tills den kopplas in.
  const { bryggan, spelservern, webblasaren } = brygga(t, { kopplad: false });
  spelservern.stangs(1006);
  await bryggan.koppla(webblasaren);
  assert.deepEqual(webblasaren.koder, [1012]);
});

test('bara koder som får skickas går vidare, med skäl på högst 123 byte giltig UTF-8', async (t) => {
  const langst = `${'å'.repeat(59)}😀!`;
  assert.equal(Buffer.byteLength(langst), 123);
  const giltiga = [1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 3000, 4001, 4999];
  const ogiltiga = [999, 1004, 1015, 2999, 5000, 1008.5, '1008', null, undefined, Number.NaN];
  const fall: [unknown, unknown, number, string][] = [
    ...giltiga.map((kod): [unknown, unknown, number, string] => [kod, Buffer.from('fel_bolag'), kod, 'fel_bolag']),
    ...ogiltiga.map((kod): [unknown, unknown, number, string] => [kod, 'från motparten', 1011, 'Transport closed']),
    [1005, 'från motparten', 1012, 'Transport closed'],
    [1006, 'från motparten', 1012, 'Transport closed'],
    [1008, langst, 1008, langst],
    [1012, Buffer.from(langst), 1012, langst],
    [1000, Buffer.alloc(0), 1000, ''],
    [1008, 'a'.repeat(124), 1008, 'Transport closed'],
    [1008, Buffer.alloc(124, 'a'), 1008, 'Transport closed'],
    [1008, '😀'.repeat(31), 1008, 'Transport closed'],
    [1008, '\ud800', 1008, 'Transport closed'],
    [1008, Buffer.from([0xc3, 0x28]), 1008, 'Transport closed'],
    [1008, {}, 1008, 'Transport closed'],
  ];
  for (const [kod, skal, vantadKod, vantatSkal] of fall) {
    const { spelservern, webblasaren, klar } = brygga(t);
    spelservern.stangs(kod, skal);
    assert.deepEqual([webblasaren.koder, webblasaren.skal], [[vantadKod], [vantatSkal]], `kod ${String(kod)}`);
    assert.ok(await klar());
  }
});

test('ramar till en sida som stänger släpps, utan att byta ut koden och skälet mot 1013', async (t) => {
  for (const [kod, skal] of [[1008, 'fel_bolag'], [1012, 'omstart']] as const) {
    for (const lage of [WebSocket.CLOSING, WebSocket.CLOSED]) {
      const { spelservern, webblasaren, klar } = brygga(t, { tak: { maxBuffrat: 1 } });
      spelservern.readyState = lage;
      for (let i = 0; i < 1_000; i++) webblasaren.far('{"t":"sync"}');
      assert.deepEqual([spelservern.skickat, webblasaren.koder], [[], []]);
      spelservern.stangs(kod, skal);
      assert.deepEqual([webblasaren.koder, webblasaren.skal], [[kod], [skal]]);
      assert.ok(await klar());
    }
  }
});

test('väntan på spelserverns stängning bryts av livstiden, och efter 2 sekunder bryts anslutningen', async (t) => {
  klocka(t);
  const { spelservern, webblasaren, klar } = brygga(t);
  spelservern.readyState = WebSocket.CLOSING;
  webblasaren.far('{"t":"sync"}');
  t.mock.timers.tick(TAK.livstidMs - 1);
  assert.deepEqual(webblasaren.koder, []);
  t.mock.timers.tick(1);
  assert.deepEqual([webblasaren.koder, spelservern.koder], [[1001], []]);
  t.mock.timers.tick(1_999);
  assert.equal(spelservern.brutna, 0);
  assert.equal(await klar(), false);
  t.mock.timers.tick(1);
  assert.deepEqual([spelservern.brutna, webblasaren.brutna], [1, 0]);
  assert.ok(await klar());
  assert.deepEqual(spelservern.skickat, []);
});

test('den första stängningen gäller, också när webbläsaren kopplas in efteråt, och inget skickas efter den', async (t) => {
  const { bryggan, spelservern, webblasaren, klar } = brygga(t, { kopplad: false });
  spelservern.far('klar');
  spelservern.stangs(1008, Buffer.from('bordet_saknas'));
  for (let i = 0; i < 1_000; i++) spelservern.stangs(1012, Buffer.from('senare'));
  spelservern.far('efter stängningen');
  await bryggan.koppla(webblasaren);
  for (let i = 0; i < 1_000; i++) {
    spelservern.stangs(1012, 'senare');
    webblasaren.stangs(1000, 'senare');
  }
  spelservern.far('efter slutet');
  webblasaren.far('efter slutet');
  assert.deepEqual([webblasaren.koder, webblasaren.skal], [[1008], ['bordet_saknas']]);
  assert.deepEqual([webblasaren.texter(), spelservern.texter()], [['klar'], []]);
  assert.ok(await klar());

  // Webbläsaren svarar på stängningen först senare.
  const sen = brygga(t);
  sen.webblasaren.tyst = true;
  sen.spelservern.stangs(1000, '');
  assert.equal(await sen.klar(), false);
  sen.webblasaren.stangs(1000, '');
  assert.ok(await sen.klar());

  // En sida som inte går att stänga bryts.
  const trasig = brygga(t);
  trasig.webblasaren.close = () => {
    throw new Error('går inte');
  };
  trasig.spelservern.stangs(1000, '');
  assert.equal(trasig.webblasaren.brutna, 1);
  assert.ok(await trasig.klar());

  const andra = brygga(t);
  andra.webblasaren.stangs(4001, 'spelaren_gick');
  assert.deepEqual([andra.spelservern.koder, andra.spelservern.skal], [[4001], ['spelaren_gick']]);
  assert.ok(await andra.klar());
  assert.throws(() => andra.bryggan.koppla(new LatsadAnslutning()), /redan/);
});

test('en stängning före inkopplingen behåller sin kod, och sidor som inte svarar bryts efter 2 sekunder', async (t) => {
  klocka(t);
  const { bryggan, spelservern, webblasaren, klar } = brygga(t, { kopplad: false });
  spelservern.tyst = true;
  webblasaren.tyst = true;
  for (let i = 0; i < TAK.maxMeddelanden; i++) spelservern.far('x');
  assert.deepEqual(spelservern.koder, [], '256 ramar får vänta');
  spelservern.far('x');
  assert.deepEqual(spelservern.koder, [1013]);
  void bryggan.koppla(webblasaren);
  t.mock.timers.tick(1_999);
  assert.deepEqual([spelservern.brutna, webblasaren.brutna], [0, 0]);
  t.mock.timers.tick(1);
  assert.deepEqual([spelservern.koder, webblasaren.koder], [[1013], [1013]]);
  assert.deepEqual([spelservern.brutna, webblasaren.brutna], [1, 1]);
  assert.deepEqual(webblasaren.skickat, []);
  assert.ok(await klar());
});

test('10 sekunder utan webbläsare ger 1011, 590 sekunder ger 1001, och en avslutad brygga vaknar inte', async (t) => {
  assert.deepEqual(TAK, { livstidMs: 590_000, pingMs: 25_000, maxPingar: 25, maxBuffrat: 262_144, maxMeddelanden: 256, kopplaMs: 10_000, stangMs: 2_000 });
  klocka(t);
  for (const kopplad of [false, true]) {
    const { bryggan, spelservern, webblasaren, klar } = brygga(t, { kopplad });
    const [ms, kod] = kopplad ? [590_000, 1001] : [10_000, 1011];
    t.mock.timers.tick(ms - 1);
    assert.deepEqual(spelservern.koder, []);
    t.mock.timers.tick(1);
    assert.deepEqual(spelservern.koder, [kod]);
    t.mock.timers.tick(TAK.stangMs);
    assert.ok(await klar());
    if (kopplad) assert.deepEqual(webblasaren.koder, [1001]);
    else {
      await bryggan.koppla(webblasaren);
      assert.deepEqual([webblasaren.koder, webblasaren.brutna], [[], 1]);
    }
    spelservern.far('sent');
    webblasaren.far('sent');
    // Klockan för ping är stoppad, inte bara utan mål.
    const pingar = spelservern.pingar;
    spelservern.readyState = WebSocket.OPEN;
    t.mock.timers.tick(TAK.pingMs);
    assert.deepEqual([webblasaren.skickat, spelservern.skickat, spelservern.pingar], [[], [], pingar]);
  }
});

test('de första ramarna väntar in webbläsaren, och mer än 256 kB åt något håll stänger båda med 1013', async (t) => {
  const tidig = brygga(t, { kopplad: false });
  tidig.spelservern.far('klar');
  tidig.spelservern.stangs(1000);
  await tidig.bryggan.koppla(tidig.webblasaren);
  assert.deepEqual([tidig.webblasaren.texter(), tidig.webblasaren.koder], [['klar'], [1000]]);

  // I kön före webbläsarens 101: på taket går bra, en byte till gör det inte.
  const kon = brygga(t, { kopplad: false });
  kon.spelservern.far('x'.repeat(262_143));
  kon.spelservern.far('y');
  assert.deepEqual(kon.spelservern.koder, []);
  kon.spelservern.far('z');
  assert.deepEqual(kon.spelservern.koder, [1013]);
  void kon.bryggan.koppla(kon.webblasaren);
  assert.deepEqual([kon.webblasaren.koder, kon.webblasaren.skickat], [[1013], []]);

  for (const riktning of ['till webbläsaren', 'till spelservern']) {
    const { spelservern, webblasaren, klar } = brygga(t);
    const [fran, till] = riktning === 'till webbläsaren' ? [spelservern, webblasaren] : [webblasaren, spelservern];
    till.bufferedAmount = 262_143;
    fran.far('x');
    assert.deepEqual([till.texter(), till.koder], [['x'], []], riktning);
    till.bufferedAmount = 262_144;
    fran.far('y');
    assert.deepEqual([till.texter(), till.koder, fran.koder], [['x'], [1013], [1013]], riktning);
    assert.ok(await klar());
  }
});

test('svaren på ping räknas in i taket, så att en motpart som inte läser inte kan fylla minnet', async (t) => {
  for (const sida of ['spelservern', 'webblasaren'] as const) {
    const allt = brygga(t);
    allt[sida].bufferedAmount = 262_144;
    allt[sida].emit('ping', Buffer.alloc(0));
    assert.deepEqual(allt[sida].koder, [], sida);
    allt[sida].bufferedAmount++;
    allt[sida].emit('ping', Buffer.alloc(0));
    assert.deepEqual([allt.spelservern.koder, allt.webblasaren.koder], [[1013], [1013]], sida);
    assert.ok(await allt.klar());
  }
});

test('webbläsaren får svar på 25 pingar på 25 sekunder, och nästa stänger båda med 1008', async (t) => {
  klocka(t);
  const { spelservern, webblasaren, klar } = brygga(t);
  const pinga = (sida: LatsadAnslutning, antal: number) => {
    for (let i = 0; i < antal; i++) sida.emit('ping', Buffer.alloc(0));
  };
  pinga(webblasaren, 25);
  t.mock.timers.tick(TAK.pingMs);
  pinga(webblasaren, 25);
  assert.deepEqual([webblasaren.pongar, webblasaren.koder], [50, []], 'antalet börjar om var 25:e sekund');
  // Spelserverns ping svarar ws själv på, och de räknas inte.
  pinga(spelservern, 1_000);
  assert.deepEqual([spelservern.pongar, spelservern.koder], [0, []]);

  webblasaren.tyst = true;
  pinga(webblasaren, 1_000);
  assert.deepEqual([webblasaren.koder, spelservern.koder], [[1008], [1008]]);
  assert.equal(webblasaren.pongar, 50, 'inget svar över taket eller efter stängningen');
  t.mock.timers.tick(TAK.stangMs);
  assert.equal(webblasaren.brutna, 1);
  assert.ok(await klar());
});

test('en sida som inte har svarat på bryggans ping när nästa ska gå stänger båda med 1011, hur ofta den andra än svarar', async (t) => {
  klocka(t);
  for (const [tyst, svarar] of [['webblasaren', 'spelservern'], ['spelservern', 'webblasaren']] as const) {
    for (const perioderMedSvar of [0, 3]) {
      const allt = brygga(t);
      const fall = `${tyst} tystnar efter ${perioderMedSvar} svar`;
      t.mock.timers.tick(perioderMedSvar * TAK.pingMs);
      // Borta utan att ha stängt: den svarar varken på ping eller på stängningen.
      Object.assign(allt[tyst], { svararPing: false, tyst: true });
      t.mock.timers.tick(TAK.pingMs);
      // Den andra sidans svar räknas aldrig hit.
      for (let i = 0; i < 100; i++) allt[svarar].emit('pong', Buffer.alloc(0));
      t.mock.timers.tick(TAK.pingMs - 1);
      assert.deepEqual([allt.spelservern.koder, allt.webblasaren.koder], [[], []], fall);
      t.mock.timers.tick(1);
      for (const sida of [allt.spelservern, allt.webblasaren]) assert.deepEqual([sida.koder, sida.skal], [[1011], ['Transport closed']], fall);
      assert.equal(allt[svarar].readyState, WebSocket.CLOSED, fall);

      // Ett svar som kommer nu är för sent.
      allt[tyst].emit('pong', Buffer.alloc(0));
      t.mock.timers.tick(TAK.stangMs);
      assert.deepEqual([allt[tyst].brutna, allt[svarar].brutna], [1, 0], fall);
      assert.ok(await allt.klar(), fall);
    }
  }
});

test('två sidor som svarar på ping står kvar tills livstiden är slut', (t) => {
  klocka(t);
  const { spelservern, webblasaren } = brygga(t);
  t.mock.timers.tick(10 * TAK.pingMs);
  assert.deepEqual([spelservern.pingar, webblasaren.pingar], [10, 10]);
  t.mock.timers.tick(TAK.livstidMs - 10 * TAK.pingMs - 1);
  assert.deepEqual([spelservern.koder, webblasaren.koder], [[], []]);
  t.mock.timers.tick(1);
  assert.deepEqual([spelservern.koder, webblasaren.koder], [[1001], [1001]]);
});

test('en riktig anslutning svarar själv på bryggans ping, och när den slutar läsa stängs spelserverns sida', { timeout: 5_000 }, async (t) => {
  const oppnad = Promise.withResolvers<WebSocket>();
  const server = await latsadSpelserver(t, taEmot(oppnad.resolve));
  const klient = new server.WebSocket('wss://motor.example.test/', [], {
    headers: {}, followRedirects: false, perMessageDeflate: false, handshakeTimeout: 3_000, maxPayload: 1024,
  });
  t.after(() => klient.terminate());
  const [webblasaren] = await Promise.all([oppnad.promise, once(klient, 'open')]);
  klocka(t);
  const { bryggan, spelservern } = brygga(t, { kopplad: false });
  void bryggan.koppla(webblasaren);
  for (let i = 0; i < 3; i++) {
    const svar = once(webblasaren, 'pong');
    t.mock.timers.tick(TAK.pingMs);
    await svar;
  }
  (klient as unknown as { _socket: Socket })._socket.pause();
  t.mock.timers.tick(TAK.pingMs);
  assert.deepEqual(spelservern.koder, []);
  t.mock.timers.tick(TAK.pingMs);
  assert.deepEqual(spelservern.koder, [1011]);
  t.mock.timers.tick(TAK.stangMs);
  await bryggan.klar;
});

test('avbryt stänger båda med 1011, och utan webbläsare är bryggan klar när spelservern är stängd', async (t) => {
  const { bryggan, spelservern, webblasaren, klar } = brygga(t);
  bryggan.avbryt();
  bryggan.avbryt();
  for (const sida of [spelservern, webblasaren]) assert.deepEqual([sida.koder, sida.skal], [[1011], ['Transport closed']]);
  assert.ok(await klar());

  const ensam = brygga(t, { kopplad: false });
  ensam.bryggan.avbryt();
  assert.deepEqual(ensam.spelservern.koder, [1011]);
  assert.ok(await ensam.klar());

  // Spelservern svarar på stängningen först senare.
  const senare = brygga(t, { kopplad: false });
  senare.spelservern.tyst = true;
  senare.bryggan.avbryt();
  assert.equal(await senare.klar(), false);
  senare.spelservern.stangs(1011);
  assert.ok(await senare.klar());

  // Spelservern stängde först. Då väntar bryggan på att få säga koden, tills den avbryts.
  const redan = brygga(t, { kopplad: false });
  redan.spelservern.stangs(1008, 'fel_bolag');
  assert.equal(await redan.klar(), false);
  redan.bryggan.avbryt();
  assert.ok(await redan.klar());
});
