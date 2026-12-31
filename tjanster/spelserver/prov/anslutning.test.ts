// Handslaget, taken in och stängningen. Först mot ett låtsat uttag, där varje steg går att hålla kvar, och sist över riktiga
// lokala anslutningar genom ingressen. ws och kontonas skyddad är alltid de riktiga.
// Siffran före ett fall är raden i det gamla provet, test/rooms/shared-room-upgrade.mjs.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import http, { type IncomingMessage } from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { Duplex } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { SakertFel } from '@scout/grund-databas';
import { ANSLUTNINGSHUVUD, lasAnslutningshuvud, provaIngress } from '@scout/grund-ingress';
import { KontoFel } from '@scout/grund-konton';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import { WebSocket } from 'ws';
import { type Anslutningstak, avbrott, nej, serverns, skapaAnslutning, stangMed } from '../kanal/anslutning.ts';
import { skapaBordskanal } from '../kanal/bordskanal.ts';
import { TilltradeFel } from '../kanal/tilltrade.ts';
import { skapaLogg } from '../logg.ts';
import type { Bindning, Huvuden } from '../typer.ts';
import {
  ANSLUTNINGSVAG, bindningen, BORD, INGRESS, KOMMANDOVAG, LatsadAnslutning, latsadKanal, latsadTid, NYCKEL, sessionspool, signeradFraga, spelaren, tills, tvattade, varv,
} from './hjalp.ts';

const TID = { timeout: 15_000 };
const KAKA = `__Host-spelare=${NYCKEL}`;
const SPELARE = spelaren().kontoId;
/** Samma nummer ger samma konto. */
const kontot = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const FALSK = 'v1.aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HANDSLAG: Huvuden = {
  connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': Buffer.from('prov-handslaget!').toString('base64'),
};
const ALLA_SKAL: Readonly<Record<Stangningsskal, true>> = { utloggad: true, spelet_stangt: true, spelaren_stangd: true, nekad: true };

type Portar = Parameters<typeof skapaAnslutning>[0];
type Provat = { kontoId: string; bordId: string; avbryt: AbortSignal };
type Kopplat = { ws: WebSocket; bindning: Bindning; anslutning: string };

/** Portarna, och allt som gick genom dem. Bara den som har rätt kaka är inloggad. */
function portarna(val: Partial<Portar> = {}) {
  const [provade, kopplade, rader]: [Provat[], Kopplat[], Record<string, unknown>[]] = [[], [], []];
  const klocka = val.klocka ?? { nu: Date.now };
  const pool = sessionspool({ nu: klocka.nu });
  const { prova = async (aktor, bordId) => bindningen({ aktor, bordId }), koppla, ...resten } = val;
  const portar: Portar = {
    kanal: latsadKanal({ pool }),
    klocka,
    logga: skapaLogg({ skriv: (rad) => rader.push(JSON.parse(rad) as Record<string, unknown>), nu: klocka.nu }),
    prova: (aktor, bordId, avbryt) => {
      provade.push({ kontoId: aktor.kontoId, bordId, avbryt });
      return prova(aktor, bordId, avbryt);
    },
    koppla: (ws, bindning, anslutning) => {
      kopplade.push({ ws, bindning, anslutning });
      koppla?.(ws, bindning, anslutning);
    },
    ...resten,
  };
  return { portar, sokta: pool.sokta, provade, kopplade, rader };
}

// Ramarna ------------------------------------------------------------------------------------------------------------

/** En ram från webbläsaren, maskad med nollor så att innehållet står som det är. */
function ram(slag: number, text = ''): Buffer {
  const inne = Buffer.from(text);
  const langd = inne.length < 126 ? [0x80 | inne.length] : [0x80 | 126, inne.length >> 8, inne.length & 0xff];
  return Buffer.concat([Buffer.from([0x80 | slag, ...langd, 0, 0, 0, 0]), inne]);
}
const [TEXT, PING, PONG] = [0x1, 0x9, 0xa];
const pingar = (antal: number): Buffer => Buffer.concat(Array.from({ length: antal }, () => ram(PING)));

type Svar = { status: number; rawHeaders: string[]; ramar: (readonly [slag: string, ...unknown[]])[] };
/** Det som servern skrev: svaret på handslaget och ramarna efter det. Bara korta ramar. */
function tolka(data: Buffer): Svar {
  const slut = data.indexOf('\r\n\r\n');
  if (slut < 0) return { status: 0, rawHeaders: [], ramar: [] };
  const [forsta, ...rader] = data.subarray(0, slut).toString().split('\r\n');
  const ramar: Svar['ramar'] = [];
  for (let vid = slut + 4; vid < data.length;) {
    const [slag, langd] = [data[vid]! & 0x0f, data[vid + 1]!];
    assert.ok(langd < 126);
    const inne = data.subarray(vid + 2, vid + 2 + langd);
    ramar.push(slag === 0x8 ? ['stängd', inne.readUInt16BE(0), String(inne.subarray(2))] : [{ 0x1: 'text', 0x9: 'ping', 0xa: 'pong' }[slag]!, String(inne)]);
    vid += 2 + langd;
  }
  return { status: Number(forsta?.split(' ')[1]), rawHeaders: rader.flatMap((rad) => rad.split(/: (.*)/).slice(0, 2)), ramar };
}

/** Webbläsarens uttag utan nät. */
class Uttag extends Duplex {
  #skrivet: Buffer = Buffer.alloc(0);
  override _read(): void {}
  override _write(bit: Buffer, _kodning: BufferEncoding, klar: () => void): void {
    this.#skrivet = Buffer.concat([this.#skrivet, bit]);
    klar();
  }
  get text(): string {
    return String(this.#skrivet);
  }
  get svar(): Svar {
    return tolka(this.#skrivet);
  }
}

type Forsok = { metod?: string; vag?: string; huvuden?: Readonly<Record<string, string | undefined>>; borjan?: Buffer; uttag?: Uttag };
/** Anslutningen mot låtsade uttag, med huvudena som ingressen har tvättat. */
function rigg(t: TestContext, val: Partial<Portar> = {}, tak: Partial<Anslutningstak> = {}) {
  const p = portarna(val);
  const { uppgradera, stang } = skapaAnslutning(p.portar, { nadMs: 5, ...tak });
  const uttagen: Uttag[] = [];
  t.after(() => {
    for (const uttag of uttagen) uttag.destroy();
    return stang();
  });
  return {
    ...p, stang,
    forsok({ metod = 'GET', vag = ANSLUTNINGSVAG, huvuden = {}, borjan = Buffer.alloc(0), uttag = new Uttag() }: Forsok = {}) {
      uttagen.push(uttag);
      const alla = Object.entries({ ...tvattade({ ...HANDSLAG, cookie: KAKA }), ...huvuden });
      const kvar = Object.fromEntries(alla.filter((ett): ett is [string, string] => ett[1] !== undefined));
      uppgradera({ method: metod, url: vag, headers: kvar, rawHeaders: [] } as unknown as IncomingMessage, uttag, borjan, kvar);
      return uttag;
    },
    /** En anslutning som är inne. */
    async inne(borjan?: Buffer) {
      const uttag = this.forsok(borjan ? { borjan } : {});
      await tills(() => uttag.svar.status !== 0, 'svaret');
      assert.equal(uttag.svar.status, 101);
      return uttag;
    },
  };
}

// Handslaget ---------------------------------------------------------------------------------------------------------

test('46: fel väg, metod, uppgradering, värd eller ursprung nekas innan sessionen läses', async (t) => {
  const h = rigg(t);
  const fel: Forsok[] = [
    ...['/shared-room', '/shared-room/', `${ANSLUTNINGSVAG}/`, `${ANSLUTNINGSVAG}?actorId=annan`, `${ANSLUTNINGSVAG}?chat-reactions=1`, `${ANSLUTNINGSVAG}#x`,
      ANSLUTNINGSVAG.replace('room/3', 'room/%33'), `/shared-room/a/../${BORD}`, '/speech-stream', KOMMANDOVAG].map((vag) => ({ vag })),
    { metod: 'POST' },
    ...[{ upgrade: 'h2c' }, { upgrade: undefined }, { 'sec-websocket-protocol': 'spelare.annan' }, { origin: 'https://annan.example.test' }, { origin: undefined },
      { host: 'annan.example.test', 'x-forwarded-host': 'spel.example.test' }].map((huvuden) => ({ huvuden })),
    { borjan: Buffer.alloc(1_024 + 14 + 1) },
  ];
  for (const val of fel) {
    const uttag = h.forsok(val);
    await tills(() => uttag.destroyed);
    assert.deepEqual([uttag.svar.status, uttag.svar.ramar], [403, []], JSON.stringify(val).slice(0, 200));
  }
  assert.deepEqual([h.sokta, h.provade, h.kopplade, h.rader], [[], [], [], []]);
});

test('84: sessionen och bordet prövas före 101 medan uttaget står still, och ramen som kom med handslaget finns kvar', async (t) => {
  const vakt = Promise.withResolvers<void>();
  const h = rigg(t, {
    prova: async (aktor, bordId) => {
      await vakt.promise;
      return bindningen({ aktor, bordId });
    },
  });
  const borjan = ram(PING, 'hej');
  const uttag = h.forsok({ borjan });
  await tills(() => h.provade.length === 1);
  await varv();
  const [{ kontoId, bordId, avbryt }] = h.provade as [Provat];
  assert.deepEqual([uttag.isPaused(), uttag.text, kontoId, bordId, avbryt.aborted], [true, '', SPELARE, BORD, false]);
  // Node använder samma minne till nästa läsning.
  borjan.fill(0xff);
  vakt.resolve();
  await tills(() => uttag.svar.ramar.length > 0);
  assert.deepEqual([uttag.svar.status, uttag.svar.ramar, h.kopplade.length], [101, [['pong', 'hej']], 1]);
  assert.deepEqual([h.kopplade[0]!.bindning.aktor.kontoId, h.kopplade[0]!.bindning.bordId, avbryt.aborted], [SPELARE, BORD, false]);
  // Ett uttag tas över en gång.
  h.forsok({ uttag });
  await varv();
  assert.deepEqual([h.provade.length, h.kopplade.length], [1, 1]);
});

test('98: ett nej före 101 är en status utan text, och bara 401, 403, 409 och 429 släpps igenom', async (t) => {
  const fall: [vad: string, fel: Error | null, status: number][] = [
    ['ingen session', null, 401],
    ...(['ej_inloggad', 'nekad', 'inaktuell', 'for_manga'] as const).map((kod, nr): (typeof fall)[number] => [kod, new KontoFel(kod), [401, 403, 409, 429][nr]!]),
    ['saknas', new KontoFel('saknas'), 503],
    ['upptaget', new SakertFel('upptaget', 423), 503],
    ['okänt', new Error('databasens lösenord'), 503],
  ];
  for (const [vad, fel, status] of fall) {
    const h = rigg(t, { prova: async () => Promise.reject(fel) });
    const uttag = h.forsok(fel ? {} : { huvuden: { cookie: `__Host-spelare=${'d'.repeat(64)}` } });
    await tills(() => uttag.destroyed);
    assert.deepEqual([uttag.svar.status, uttag.svar.ramar, h.kopplade, h.rader, h.provade.length], [status, [], [], [], fel ? 1 : 0], vad);
    assert.doesNotMatch(uttag.text, /lösenord|kod|upptaget|saknas/);
    assert.match(uttag.text, /\r\nCache-Control: private, no-store\r\n/);
  }
  // Databasen svarar inte: 503, aldrig utloggad.
  const h = rigg(t, { kanal: latsadKanal() });
  const uttag = h.forsok();
  await tills(() => uttag.destroyed);
  assert.equal(uttag.svar.status, 503);
});

test('107: ett avbrott, tidsgränsen och ett stopp ger aldrig ett sent 101, och de avbryter prövningen', async (t) => {
  for (const slag of ['bruten', 'slut', 'fel', 'tiden', 'stopp']) {
    const vakt = Promise.withResolvers<void>();
    const h = rigg(t, {
      prova: async () => {
        await vakt.promise;
        return bindningen();
      },
    }, slag === 'tiden' ? { handslagMs: 10 } : {});
    const uttag = h.forsok();
    await tills(() => h.provade.length === 1);
    const { avbryt } = h.provade[0]!;
    assert.equal(avbryt.aborted, false);
    if (slag === 'bruten') uttag.destroy();
    if (slag === 'slut') {
      uttag.push(null);
      uttag.read(0);
    }
    if (slag === 'fel') uttag.destroy(new Error('okänt fel'));
    if (slag === 'stopp') await h.stang();
    if (slag === 'tiden') await once(avbryt, 'abort');
    await tills(() => avbryt.aborted && uttag.destroyed, slag);
    vakt.resolve();
    await varv();
    assert.deepEqual([uttag.svar.status, h.kopplade, uttag.listenerCount('end'), uttag.listenerCount('close')], [slag === 'tiden' ? 504 : 0, [], 0, 0], slag);
  }
});

test('123: en full kö och ett stopp nekar, ett fel efter 101 stänger, och stoppet släpper allt en gång', async (t) => {
  const vakt = Promise.withResolvers<void>();
  const h = rigg(t, {
    prova: async (aktor, bordId) => {
      await vakt.promise;
      return bindningen({ aktor, bordId });
    },
  }, { iKo: 1 });
  const forsta = h.forsok();
  await tills(() => h.provade.length === 1);
  const andra = h.forsok();
  await tills(() => andra.destroyed);
  assert.deepEqual([andra.svar.status, forsta.destroyed, h.provade.length], [503, false, 1]);
  await h.stang();
  vakt.resolve();
  await varv();
  assert.deepEqual([forsta.destroyed, forsta.text, h.kopplade], [true, '', []]);
  const sen = h.forsok();
  await tills(() => sen.destroyed);
  assert.deepEqual([sen.svar.status, h.provade.length], [503, 1]);

  // Platsen i kön lämnas tillbaka när handslaget är klart, och vid tidsgränsen också när prövningen hänger.
  const ko = rigg(t, {}, { iKo: 1 });
  await ko.inne();
  await ko.inne();
  const hanger = rigg(t, { prova: () => new Promise(() => {}) }, { iKo: 1, handslagMs: 5 });
  for (let nr = 0; nr < 2; nr++) {
    const uttag = hanger.forsok();
    await once(uttag, 'close');
    assert.equal(uttag.svar.status, 504);
  }

  const trasig = rigg(t, {
    koppla: () => {
      throw new Error('hemlig feltext');
    },
  });
  const ett = await trasig.inne();
  await tills(() => ett.svar.ramar.length > 0);
  assert.deepEqual([ett.svar.ramar, trasig.rader], [[['stängd', 1011, 'otillganglig']], []]);

  const oppna = rigg(t);
  const alla = [await oppna.inne(), await oppna.inne()];
  await Promise.all([oppna.stang(), oppna.stang()]);
  for (const uttag of alla) assert.deepEqual([uttag.svar.ramar, uttag.destroyed], [[['stängd', 1012, 'omstart']], true]);
});

// Anslutningens namn -------------------------------------------------------------------------------------------------

test('142: x-scout-anslutning är serverns eget värde, samma som i loggen, och bara den som släpptes in får det', async (t) => {
  const [ena, andra] = [rigg(t), rigg(t)];
  const namn: string[] = [];
  for (const h of [ena, ena, andra]) {
    const uttag = h.forsok({ huvuden: { [ANSLUTNINGSHUVUD]: FALSK } });
    await tills(() => h.kopplade.some(({ anslutning }) => !namn.includes(anslutning)));
    const ett = lasAnslutningshuvud(uttag.svar.rawHeaders)!;
    assert.equal(h.kopplade.at(-1)!.anslutning, ett);
    const { tidMs, ...rad } = h.rader.at(-1)!;
    assert.deepEqual(rad, { slag: 'bord_ansluten', anslutning: ett });
    assert.ok(Number.isInteger(tidMs));
    namn.push(ett);
  }
  assert.deepEqual([new Set(namn).size, new Set(namn.map((ett) => ett.split('.')[1])).size], [3, 1], 'en process, tre anslutningar');
  const text = JSON.stringify([ena.rader, andra.rader]);
  for (const hemligt of [NYCKEL, FALSK, SPELARE, BORD]) assert.ok(!text.includes(hemligt), hemligt);

  for (const fel of [new TilltradeFel('spelet_stangt'), new KontoFel('nekad')]) {
    const h = rigg(t, { prova: async () => Promise.reject(fel) });
    const uttag = h.forsok({ huvuden: { [ANSLUTNINGSHUVUD]: FALSK } });
    await tills(() => uttag.svar.status !== 0);
    assert.deepEqual([lasAnslutningshuvud(uttag.svar.rawHeaders), h.kopplade, h.rader], [null, [], []]);
  }
});

test('171: en ny process har ett annat namn i x-scout-anslutning', TID, async () => {
  const hjalp = new URL('./hjalp.ts', import.meta.url).href;
  const kod = `
    import { Duplex } from 'node:stream';
    import { skapaAnslutning } from ${JSON.stringify(new URL('../kanal/anslutning.ts', import.meta.url).href)};
    import { ANSLUTNINGSVAG, bindningen, latsadKanal, spelaren, tvattade } from ${JSON.stringify(hjalp)};
    const rad = { account_id: spelaren().kontoId, epoch: 1, kontots_epok: 1, expires_at: new Date('2031-01-01'), role: 'player', status: 'active', display_name: 'P' };
    const kanal = latsadKanal({ pool: { query: async () => ({ rows: [rad] }) } });
    const headers = tvattade(${JSON.stringify({ ...HANDSLAG, cookie: KAKA })});
    const uttag = new Duplex({ read() {}, write(bit, _kodning, klar) { klar(); } });
    const { uppgradera, stang } = skapaAnslutning({
      kanal, klocka: { nu: Date.now }, logga: () => {}, prova: async () => bindningen(),
      koppla: (_ws, _bindning, namn) => { console.log(namn); uttag.destroy(); void stang(); },
    });
    uppgradera({ method: 'GET', url: ANSLUTNINGSVAG, headers, rawHeaders: [] }, uttag, Buffer.alloc(0), headers);`;
  const kor = async (): Promise<string> => {
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', kod], {
      timeout: 10_000, windowsHide: true, env: { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'] },
    });
    return lasAnslutningshuvud([ANSLUTNINGSHUVUD, stdout.trim()])!.split('.')[1]!;
  };
  const [ena, andra] = await Promise.all([kor(), kor()]);
  assert.notEqual(ena, andra);
});

// Ett nej till en inloggad spelare -----------------------------------------------------------------------------------

test('331: en inloggad spelare som nekas får 101 och genast 1008 med skälet, och varje annat fel är ett nekat handslag', async (t) => {
  for (const skal of Object.keys(ALLA_SKAL) as Stangningsskal[]) {
    const h = rigg(t, { prova: async () => Promise.reject(new TilltradeFel(skal)) });
    const uttag = h.forsok();
    await tills(() => uttag.destroyed || uttag.svar.ramar.length > 0);
    await varv();
    assert.deepEqual([uttag.svar.status, uttag.svar.ramar, h.kopplade, h.rader], [101, [['stängd', 1008, skal]], [], []]);
  }
  // Samma kod och samma status, men inte ett nej från tillträdet.
  for (const [fel, status] of [[new SakertFel('nekad', 403), 403], [new SakertFel('spelet_stangt', 503), 503], [Object.assign(new Error('nekad'), { skal: 'nekad' }), 503]] as const) {
    const h = rigg(t, { prova: async () => Promise.reject(fel) });
    const uttag = h.forsok();
    await tills(() => uttag.destroyed);
    assert.deepEqual([uttag.svar.status, uttag.svar.ramar], [status, []]);
  }
});

// Taken --------------------------------------------------------------------------------------------------------------

test('taken gäller utan egna värden: 2 s, 128 i kö, 128 öppna och 8 per konto, ping var 25:e sekund och 1 s från stängning till brott', async (t) => {
  const tid = latsadTid(t);
  const vakt = Promise.withResolvers<void>();
  let haller = true;
  let konto = SPELARE;
  const h = rigg(t, {
    klocka: tid,
    prova: async (_aktor, bordId) => {
      if (haller) await vakt.promise;
      return bindningen({ aktor: spelaren({ kontoId: konto }), bordId });
    },
  }, { nadMs: 1_000 });
  const iKo = Array.from({ length: 129 }, () => h.forsok());
  await varv();
  assert.deepEqual([iKo.map(({ svar }) => svar.status).indexOf(503), h.provade.length], [128, 128]);
  tid.stega(1_999);
  await varv();
  assert.equal(iKo[0]!.text, '');
  tid.stega(1);
  await varv();
  assert.ok(iKo.slice(0, 128).every(({ svar, destroyed }) => svar.status === 504 && destroyed));

  haller = false;
  const oppna: Uttag[] = [];
  // Sexton konton med åtta var: inget av dem är över sitt eget tak.
  for (let nr = 0; nr < 128; nr++) {
    konto = kontot(nr % 16);
    oppna.push(await h.inne());
  }
  assert.ok(oppna.every(({ svar }) => svar.ramar.length === 0));
  konto = SPELARE;
  const over = await h.inne();
  assert.deepEqual([over.svar.ramar, h.kopplade.length], [[['stängd', 1013, 'fullt']], 128]);
  assert.deepEqual(h.rader.at(-1), {
    slag: 'bord_stangd', anslutning: lasAnslutningshuvud(over.svar.rawHeaders), av: 'server', kod: 1013, skal: 'fullt', orsak: 'for_manga_anslutningar',
    alderMs: 0, ramar: 0,
  });
  // Motparten svarar inte på stängningen.
  tid.stega(999);
  await varv();
  assert.equal(over.destroyed, false);
  tid.stega(1);
  await varv();
  assert.equal(over.destroyed, true);
  // En som går lämnar plats för nästa.
  oppna[0]!.destroy();
  await varv();
  const ny = await h.inne();
  assert.deepEqual(ny.svar.ramar, []);

  // Serverns egen ping, räknad från starten.
  tid.stega(25_000 - 3_000 - 1);
  await varv();
  assert.deepEqual(oppna[1]!.svar.ramar, []);
  tid.stega(1);
  await varv();
  assert.deepEqual([oppna[1]!.svar.ramar, ny.svar.ramar], [[['ping', '']], [['ping', '']]]);
});

test('den som inte svarar på serverns ping stängs vid nästa och lämnar sin plats, och den som svarar är kvar', async (t) => {
  const tid = latsadTid(t);
  const stangda: WebSocket[] = [];
  const h = rigg(t, { klocka: tid, koppla: (ws) => ws.on('close', () => stangda.push(ws)) }, { oppna: 2, nadMs: 1_000 });
  const [tyst, svarar] = [await h.inne(), await h.inne()];
  tid.stega(25_000);
  await varv();
  assert.deepEqual([tyst.svar.ramar, svarar.svar.ramar], [[['ping', '']], [['ping', '']]]);
  svarar.push(ram(PONG));
  await varv();
  tid.stega(25_000);
  await varv();
  // Den tysta har inte svarat på en hel period. Förbindelsen kan vara borta utan att ha stängts.
  assert.deepEqual([tyst.svar.ramar, svarar.svar.ramar], [[['ping', ''], ['stängd', 1011, 'otillganglig']], [['ping', ''], ['ping', '']]]);
  // Platsen är ledig genast. Bordet får veta det när förbindelsen bryts, och det är där närvaron slutar skrivas.
  const ny = await h.inne();
  assert.deepEqual([ny.svar.ramar, tyst.destroyed, stangda.length], [[], false, 0]);
  tid.stega(1_000);
  await varv();
  assert.deepEqual([tyst.destroyed, stangda.length, svarar.destroyed], [true, 1, false]);
  assert.equal(stangda[0], h.kopplade[0]!.ws);
  assert.deepEqual(serverns(stangda[0]!), { kod: 1011, skal: 'otillganglig', orsak: 'ping_utan_svar' });
});

test('bara den som är inne tar en plats: inte en nekad, och inte en som stängs utan att motparten svarar', async (t) => {
  // Den låtsade tiden står still, så ingen förbindelse bryts av nåden.
  latsadTid(t);
  let sagtNej = true;
  const h = rigg(t, {
    prova: async (aktor, bordId) => {
      if (sagtNej) throw new TilltradeFel('spelet_stangt');
      return bindningen({ aktor, bordId });
    },
  }, { oppna: 1, nadMs: 1_000 });
  const nekade = [await h.inne(), await h.inne(), await h.inne()];
  for (const { svar, destroyed } of nekade) assert.deepEqual([svar.ramar, destroyed], [[['stängd', 1008, 'spelet_stangt']], false]);

  sagtNej = false;
  const forsta = await h.inne();
  assert.deepEqual([forsta.svar.ramar, h.kopplade.length], [[], 1]);
  const over = await h.inne();
  assert.deepEqual([over.svar.ramar, h.kopplade.length], [[['stängd', 1013, 'fullt']], 1]);

  forsta.push(ram(TEXT, 'stäng'));
  await tills(() => forsta.svar.ramar.length > 0);
  const nasta = await h.inne();
  assert.deepEqual([nasta.svar.ramar, h.kopplade.length], [[], 2]);
  assert.deepEqual([...nekade, over, forsta].map(({ destroyed }) => destroyed), Array(5).fill(false), 'ingen är borta än');
  // Stoppet väntar in också dem som inte tar någon plats.
  let klart = false;
  const stopp = h.stang().then(() => void (klart = true));
  await varv();
  assert.equal(klart, false);
  for (const uttag of [...nekade, over, nasta]) uttag.destroy();
  await varv();
  assert.equal(klart, false);
  forsta.destroy();
  await stopp;
});

test('ett konto som ansluter 128 gånger har bara de åtta nyaste kvar, och ett annat konto kommer ändå in', async (t) => {
  // Motparten svarar aldrig på stängningen, som en förbindelse som har dött.
  latsadTid(t);
  let konto = SPELARE;
  const h = rigg(t, { prova: async (_aktor, bordId) => bindningen({ aktor: spelaren({ kontoId: konto }), bordId }) }, { nadMs: 1_000 });
  const egna: Uttag[] = [];
  for (let nr = 0; nr < 128; nr++) egna.push(await h.inne());
  const annans = async () => {
    konto = kontot(1);
    const uttag = await h.inne();
    konto = SPELARE;
    return uttag;
  };
  const andras = [await annans(), await annans()];
  const fullt = [['stängd', 1013, 'fullt']];
  assert.deepEqual([egna, andras].map((alla) => alla.map(({ svar }) => svar.ramar)), [[...Array(120).fill(fullt), ...Array(8).fill([])], [[], []]]);
  assert.deepEqual([h.kopplade.length, serverns(h.kopplade[0]!.ws)], [130, { kod: 1013, skal: 'fullt', orsak: 'for_manga_fran_kontot' }]);

  // Den som går själv lämnar plats, så nästa stänger ingen.
  egna.at(-1)!.destroy();
  await varv();
  await h.inne();
  assert.deepEqual(egna.slice(120).map(({ svar }) => svar.ramar), Array(8).fill([]));
  await h.inne();
  assert.deepEqual(egna.slice(120).map(({ svar }) => svar.ramar), [fullt, ...Array(7).fill([])]);
});

test('är hela servern full byter ett konto vid sitt eget tak ut sin äldsta, och de andras står kvar', async (t) => {
  latsadTid(t);
  let konto = SPELARE;
  const h = rigg(t, { prova: async (_aktor, bordId) => bindningen({ aktor: spelaren({ kontoId: konto }), bordId }) }, { oppna: 3, perKonto: 2, nadMs: 1_000 });
  const egna = [await h.inne(), await h.inne()];
  konto = kontot(1);
  const annan = await h.inne();
  // Ett konto under sitt eget tak kommer inte in på någon annans bekostnad.
  const nekad = await h.inne();
  konto = SPELARE;
  const ny = await h.inne();
  assert.deepEqual([...egna, annan, nekad, ny].map(({ svar }) => svar.ramar.map(([, kod]) => kod)), [[1013], [], [], [1013], []]);
  assert.deepEqual(h.rader.filter(({ slag }) => slag === 'bord_stangd').map(({ orsak }) => orsak), ['for_manga_anslutningar']);
});

test('tio ping på tio sekunder får svar, och den elfte stänger. Fönstret glider', async (t) => {
  let nu = 1_000_000;
  const h = rigg(t, { klocka: { nu: () => nu } });
  const uttag = await h.inne();
  const skicka = async (antal: number) => {
    uttag.push(pingar(antal));
    await varv(antal + 5);
    return uttag.svar.ramar.length;
  };
  assert.equal(await skicka(4), 4);
  nu += 6_000;
  assert.equal(await skicka(6), 10);
  nu += 4_000;
  // De fyra första är tio sekunder gamla. De sex andra räknas än.
  assert.equal(await skicka(4), 14);
  assert.deepEqual(new Set(uttag.svar.ramar.map(([slag]) => slag)), new Set(['pong']));
  nu += 1_999;
  uttag.push(pingar(1));
  await varv();
  assert.deepEqual(uttag.svar.ramar.slice(14), [['stängd', 1008, 'nekad']]);
});

test('det första meddelandet stänger, vad det än säger, och inget efter det når någon', async (t) => {
  for (const [slag, text] of [[TEXT, '{"op":"bet"}'], [TEXT, ''], [0x2, 'binärt'], [TEXT, 'x'.repeat(1_024)]] as const) {
    const h = rigg(t);
    const uttag = await h.inne();
    uttag.push(Buffer.concat([ram(slag, text), ram(TEXT, 'ett till'), pingar(3)]));
    await varv(10);
    assert.deepEqual(uttag.svar.ramar, [['stängd', 1008, 'nekad']]);
  }
  const h = rigg(t);
  const uttag = await h.inne();
  uttag.push(ram(TEXT, 'x'.repeat(1_025)));
  await tills(() => uttag.svar.ramar.length > 0);
  assert.deepEqual(uttag.svar.ramar.map(([slag, kod]) => [slag, kod]), [['stängd', 1009]]);
  // Samma uttag utan en giltig ram: ws stänger själv, och felet fäller inte processen.
  const trasigt = await h.inne();
  trasigt.push(Buffer.from([0xff, 0xff, 0xff]));
  await tills(() => trasigt.svar.ramar.length > 0);
  assert.deepEqual(trasigt.svar.ramar.map(([slag, kod]) => [slag, kod]), [['stängd', 1002]]);
});

test('den första stängningen gäller, och bara den skickas', () => {
  const ett = new LatsadAnslutning();
  ett.tyst = true;
  assert.equal(serverns(ett.ws), undefined);
  const forsta = stangMed(ett.ws, nej('spelet_stangt', 'nekad'));
  assert.deepEqual(forsta, { kod: 1008, skal: 'spelet_stangt', orsak: 'nekad' });
  assert.equal(stangMed(ett.ws, avbrott(1012, 'omstart')), forsta);
  assert.equal(serverns(ett.ws), forsta);
  assert.deepEqual(ett.stangningar, [{ kod: 1008, skal: 'spelet_stangt' }]);
});

// Riktiga anslutningar -----------------------------------------------------------------------------------------------

type Webblasare = { ws: WebSocket; status: number; svar?: IncomingMessage; ramar: unknown[]; slut: Promise<[kod: number, skal: string]> };

/** En server på en ledig port. Huvudena är signerade, som från realtidskanalen, och går genom ingressen. */
async function starta(t: TestContext, val: Partial<Portar> = {}, tak: Partial<Anslutningstak> = {}) {
  const p = portarna(val);
  const { uppgradera, stang } = skapaAnslutning(p.portar, tak);
  const uttagen = new Set<net.Socket>();
  const server = http.createServer((_begaran, svar) => void svar.writeHead(404).end());
  server.on('connection', (ett: net.Socket) => {
    uttagen.add(ett);
    ett.once('close', () => uttagen.delete(ett));
  });
  server.on('upgrade', (begaran, uttag, borjan) => {
    const provning = provaIngress(begaran, INGRESS);
    if (provning.ok && provning.slag === 'anslutning') uppgradera(begaran, uttag, borjan, provning.huvuden);
    else uttag.end(`HTTP/1.1 ${provning.ok ? 404 : provning.status} Nekad\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address() as AddressInfo;
  const slack = async (): Promise<void> => {
    if (!server.listening) return;
    const stangd = new Promise((klar) => server.close(klar));
    for (const ett of uttagen) ett.destroy();
    await stangd;
  };
  t.after(async () => {
    await slack();
    await stang();
  });

  const huvudena = (huvuden: Forsok['huvuden'] = {}): Huvuden => signeradFraga(ANSLUTNINGSVAG, { huvuden: { cookie: KAKA, ...huvuden } }).huvuden;
  return {
    ...p, stang, slack, port, uttagen,
    /** En webbläsare genom ws. Den ber om komprimering, som en riktig gör. */
    oppna(huvuden?: Forsok['huvuden']): Webblasare {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${ANSLUTNINGSVAG}`, [], {
        headers: huvudena(huvuden), followRedirects: false, perMessageDeflate: true, handshakeTimeout: 5_000, maxPayload: 1 << 20,
      });
      const slut = new Promise<[number, string]>((klar) => ws.once('close', (kod, skal) => klar([kod, String(skal)])));
      const sett: Webblasare = { ws, status: 0, ramar: [], slut };
      ws.once('upgrade', (svar) => Object.assign(sett, { status: 101, svar }));
      ws.on('error', ({ message }) => (sett.status = Number(/response: (\d+)$/.exec(message)?.[1])));
      ws.on('message', (data) => sett.ramar.push(JSON.parse(String(data))));
      return sett;
    },
    /** Ett handslag skrivet för hand. Samlar allt som servern skriver. */
    async rakt(huvuden?: Forsok['huvuden']) {
      const uttag = net.connect(port, '127.0.0.1');
      let skrivet = Buffer.alloc(0);
      uttag.on('data', (bit: Buffer) => (skrivet = Buffer.concat([skrivet, bit]))).on('error', () => {});
      const rader = Object.entries({ ...HANDSLAG, ...huvudena(huvuden) }).map(([namn, varde]) => `${namn}: ${varde}\r\n`);
      uttag.write(`GET ${ANSLUTNINGSVAG} HTTP/1.1\r\n${rader.join('')}\r\n`);
      await once(uttag, 'data');
      return { uttag, svar: () => tolka(skrivet) };
    },
  };
}

/** Bordskanalen som den är, med bara det av läget som kanalen själv prövar. */
function bordskanalen() {
  const antal = { las: 0 };
  const kanal = skapaBordskanal({
    klocka: { nu: Date.now }, logga: () => {}, galler: async () => {}, narvarande: async () => {}, saldo: async () => 0,
    las: async ({ bordId, aktor }) => {
      antal.las++;
      return { lage: { roomId: bordId, version: 1, presentationVer: 0, me: { id: aktor.kontoId } } as Bordslage, presentation: null };
    },
  });
  return { kanal, antal };
}

test('241: webbläsaren får samma namn som loggen, ett eget värde hörs inte, och stoppet når fram som 1012', TID, async (t) => {
  const h = await starta(t);
  const alla = [h.oppna({ [ANSLUTNINGSHUVUD]: FALSK, 'x-forwarded-for': '192.0.2.1' }), h.oppna()];
  for (const { ws } of alla) await once(ws, 'open');
  const namn = alla.map(({ svar }) => lasAnslutningshuvud(svar!.rawHeaders));
  assert.deepEqual(new Set(namn), new Set(h.rader.map(({ slag, anslutning }) => slag === 'bord_ansluten' && anslutning)));
  assert.equal(new Set(namn).size, 2);
  for (const { svar } of alla) {
    assert.deepEqual(Object.keys(svar!.headers).sort(), ['connection', 'sec-websocket-accept', 'upgrade', ANSLUTNINGSHUVUD]);
  }
  await h.stang();
  assert.deepEqual(await Promise.all(alla.map(({ slut }) => slut)), [[1012, 'omstart'], [1012, 'omstart']]);
});

test('254: den som inte är inloggad får 401 utan namn, och ingen rad i loggen', TID, async (t) => {
  const h = await starta(t);
  const { svar } = await h.rakt({ cookie: `__Host-spelare=${'d'.repeat(64)}` });
  assert.deepEqual([svar().status, lasAnslutningshuvud(svar().rawHeaders), h.provade, h.rader], [401, null, [], []]);
});

test('259: serverns namn går att läsa exakt en gång, och ett dubbelt eller trasigt nekas av den som läser det', async (t) => {
  const { rawHeaders } = (await rigg(t).inne()).svar;
  assert.match(lasAnslutningshuvud(rawHeaders)!, /^v1\./);
  assert.throws(() => lasAnslutningshuvud([...rawHeaders, ANSLUTNINGSHUVUD.toUpperCase(), FALSK]), /dubbelt eller trasigt/);
  assert.throws(() => lasAnslutningshuvud([ANSLUTNINGSHUVUD, `${FALSK} hemligt`]), /dubbelt eller trasigt/);
  assert.equal(lasAnslutningshuvud(['Upgrade', 'websocket']), null);
});

test('272: en riktig anslutning når bordet, falska uppgifter nekas, ett meddelande stänger och porten släpps', TID, async (t) => {
  const { kanal, antal } = bordskanalen();
  const h = await starta(t, { koppla: kanal.anslut });
  assert.equal((await h.rakt({ host: 'annan.example.test', 'x-forwarded-host': 'spel.example.test' })).svar().status, 421);
  assert.equal((await h.rakt({ origin: 'https://annan.example.test' })).svar().status, 421);
  assert.deepEqual(h.sokta, []);
  assert.equal((await h.rakt({ cookie: '__Host-spelare=fel' })).svar().status, 401);
  assert.deepEqual(h.provade, []);
  assert.equal((await h.rakt({ 'sec-websocket-key': 'ogiltig' })).svar().status, 400);
  assert.deepEqual([h.kopplade, antal.las, h.rader], [[], 0, []]);

  const en = h.oppna();
  await once(en.ws, 'message');
  assert.deepEqual(en.ramar, [{
    type: 'shared-room-state', roomId: BORD, snapshot: { roomId: BORD, version: 1, presentationVer: 0, me: { id: SPELARE } }, presentation: null,
  }]);
  // Webbläsaren bad om komprimering, men servern lovar varken den eller ett underprotokoll.
  const { headers } = en.svar!;
  assert.deepEqual([headers['sec-websocket-extensions'], headers['sec-websocket-protocol']], [undefined, undefined]);
  en.ws.send(Buffer.from('{"op":"bet"}'), { binary: false }, () => {});
  assert.deepEqual([await en.slut, antal.las], [[1008, 'nekad'], 1]);
  // Bordet släpps när serverns egen sida har stängt, och det kan vara efter webbläsarens.
  await tills(() => kanal.antal === 0, 'bordet släpptes');

  await h.slack();
  const [fel] = await once(net.connect(h.port, '127.0.0.1'), 'error').catch((ett: unknown) => [ett]) as [NodeJS.ErrnoException];
  assert.deepEqual([fel.code, h.uttagen.size], ['ECONNREFUSED', 0]);
});

test('kontots äldsta anslutning får 1013 och släpper bordet när en till kommer in över taket', TID, async (t) => {
  const { kanal } = bordskanalen();
  const h = await starta(t, { koppla: kanal.anslut }, { perKonto: 1 });
  const aldst = h.oppna();
  await once(aldst.ws, 'message');
  const ny = h.oppna();
  await once(ny.ws, 'message');
  assert.deepEqual([await aldst.slut, aldst.ramar.length, ny.ws.readyState], [[1013, 'fullt'], 1, WebSocket.OPEN]);
  await tills(() => kanal.antal === 1);
});

test('310: när tjänsten stoppas får en öppen anslutning 1012 innan förbindelsen släpps', TID, async (t) => {
  const { kanal } = bordskanalen();
  const h = await starta(t, { koppla: kanal.anslut });
  const en = h.oppna();
  await once(en.ws, 'message');
  kanal.stang();
  await h.stang();
  assert.deepEqual([await en.slut, kanal.antal], [[1012, 'omstart'], 0]);
});

test('357: varje skäl når webbläsaren som 1008, också för en spelare hos ett annat bolag, och ingen ram kommer före', TID, async (t) => {
  const { kanal, antal } = bordskanalen();
  let skal: Stangningsskal = 'nekad';
  const h = await starta(t, { prova: async () => Promise.reject(new TilltradeFel(skal)), koppla: kanal.anslut });
  for (skal of Object.keys(ALLA_SKAL) as Stangningsskal[]) {
    const { status, slut, ramar, ...en } = h.oppna();
    assert.deepEqual([await slut, ramar, status], [[1008, skal], [], 0]);
    assert.equal(en.ws.readyState, WebSocket.CLOSED);
  }
  assert.deepEqual([h.provade.length, h.kopplade, antal.las, h.rader], [4, [], 0, []]);
});

test('för många ping stänger bara den anslutningen, och de andra får svar medan ramarna läses', TID, async (t) => {
  const h = await starta(t, {
    koppla: (ws) => {
      if (h.kopplade.length === 1) ws.on('ping', () => varven.push(varvet));
    },
  });
  const varven: number[] = [];
  let varvet = 0;
  let klocka = setImmediate(function nasta() {
    varvet++;
    klocka = setImmediate(nasta);
  });
  t.after(() => clearImmediate(klocka));

  const flodar = await h.rakt();
  const annan = h.oppna();
  await once(annan.ws, 'open');
  const ANTAL = 5_000;
  flodar.uttag.write(pingar(ANTAL));
  await once(h.kopplade[0]!.ws, 'ping');
  annan.ws.ping();
  await once(annan.ws, 'pong');
  // En ram per varv: annars är alla redan lästa när någon annan får svar.
  assert.ok(varven.length < ANTAL, `${varven.length} lästa`);
  assert.equal(new Set(varven).size, varven.length);

  await once(flodar.uttag, 'close');
  assert.deepEqual(flodar.svar().ramar, [...Array(10).fill(['pong', '']), ['stängd', 1008, 'nekad']]);
  assert.equal(annan.ws.readyState, WebSocket.OPEN);
  annan.ws.ping();
  await once(annan.ws, 'pong');
});
