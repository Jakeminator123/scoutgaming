// Ett okänt svar är aldrig lyckat, ett avbrott gör aldrig ett nytt försök, och serverns text når aldrig sidan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skapaRegistrering } from '../../app/logga-in/registrera/skicka.ts';
import { skapaInloggning } from '../../app/logga-in/skicka.ts';
import { ettITaget, skicka } from '../skicka.ts';
import { skapaUtloggning } from '../utloggning.ts';

const OKANT = { ok: false, kod: 'okant' };
/** Samma gräns som i skicka.ts. Provet nedan fäller en som är en millisekund kortare eller längre. */
const TIDSGRANS = 20_000;
const LOSENORD = ['bara', 'ett', 'prov', 'i', 'minnet'].join('-');
const VAGAR: Readonly<Record<string, string>> = { inloggning: 'logga-in', utloggning: 'logga-ut', registrering: 'registrera' };
const HEMLIGT = 'text som bara servern ska se';
const las = (ra: unknown): string | null =>
  (typeof ra === 'object' && ra !== null && 'yta' in ra && typeof ra.yta === 'string' ? ra.yta : null);

/** Ett påhittat nät som räknar anropen. */
function nat(svara: (init: RequestInit) => Response | Promise<Response>) {
  const anrop: { vag: unknown; init: RequestInit }[] = [];
  const hamta = (async (vag: unknown, init: RequestInit = {}) => {
    anrop.push({ vag, init });
    return svara(init);
  }) as typeof fetch;
  return { anrop, hamta };
}
const prova = async (svara: (init: RequestInit) => Response | Promise<Response>) => {
  const { anrop, hamta } = nat(svara);
  const utfall = await skicka('/api/konto/logga-in', { namn: 'prov' }, las, { hamta });
  assert.equal(anrop.length, 1, 'exakt ett försök');
  assert.ok(!JSON.stringify(utfall).includes(HEMLIGT));
  return utfall;
};

test('anropet går bara till den egna adressen, utan cache och utan att följa en omdirigering', async () => {
  const { anrop, hamta } = nat(() => Response.json({ yta: 'scout', annat: HEMLIGT }));
  assert.deepEqual(await skicka('/api/konto/logga-in', { namn: 'prov' }, las, { hamta }), { ok: true, data: 'scout' });
  const { signal, ...init } = anrop[0]!.init;
  assert.equal(anrop[0]!.vag, '/api/konto/logga-in');
  assert.deepEqual(init, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"namn":"prov"}',
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
  });
  assert.ok(signal instanceof AbortSignal);
  await skicka('/api/konto/logga-in', {}, las, { hamta, metod: 'DELETE' });
  assert.equal(anrop[1]!.init.method, 'DELETE');
});

test('rätt status med fel form är inte lyckat', async () => {
  const html = () => new Response(`<html>${HEMLIGT}</html>`, { headers: { 'Content-Type': 'text/html' } });
  const fel: (() => Response)[] = [
    html, () => new Response(''), () => new Response(null, { status: 204 }), () => Response.json(null), () => Response.json([]),
    () => Response.json({ ok: true }), () => Response.json({ kod: 'nekad', text: HEMLIGT }), () => Response.json({ yta: 1 }),
  ];
  for (const svar of fel) assert.deepEqual(await prova(svar), OKANT);
  assert.deepEqual(await skicka('/api/x', {}, () => { throw new Error(HEMLIGT); }, { hamta: nat(() => Response.json({})).hamta }), OKANT);
});

test('en omdirigering är inte lyckad, också när svaret har rätt form', async () => {
  assert.deepEqual(await prova(() => Object.defineProperty(Response.json({ yta: 'scout' }), 'redirected', { value: true })), OKANT);
  assert.deepEqual(await prova(() => new Response(null, { status: 307, headers: { Location: '/annan' } })), OKANT);
});

test('ett nätfel, ett avbrott och en kropp som bryts mitt i ger okänt efter ett enda försök', async () => {
  assert.deepEqual(await prova(() => { throw new TypeError(HEMLIGT); }), OKANT);
  const bruten = new ReadableStream({ pull: (styr) => styr.error(new Error(HEMLIGT)) });
  assert.deepEqual(await prova(() => new Response(bruten)), OKANT);
});

/** Ett svar som aldrig kommer. Det faller med signalens eget skäl, som i en webbläsare. */
const hanger = ({ signal }: RequestInit) => new Promise<Response>((_, nej) => {
  signal!.addEventListener('abort', () => nej(signal!.reason));
});

test('tidsgränsen avbryter ett svar som aldrig kommer, och släpps när svaret kom i tid', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { anrop, hamta } = nat(hanger);
  const vantar = skicka('/api/konto/logga-in', {}, las, { hamta });
  const { signal } = anrop[0]!.init;
  t.mock.timers.tick(TIDSGRANS - 1);
  assert.equal(signal!.aborted, false);
  t.mock.timers.tick(1);
  assert.equal((signal!.reason as DOMException).name, 'TimeoutError');
  assert.deepEqual(await vantar, OKANT);
  assert.equal(anrop.length, 1, 'ett avbrott gör aldrig ett nytt försök');

  // I tid: klockan släpps, och ingen timer ligger kvar efter anropet.
  const snabb = nat(() => Response.json({ yta: 'scout' }));
  assert.deepEqual(await skicka('/api/konto/logga-in', {}, las, { hamta: snabb.hamta }), { ok: true, data: 'scout' });
  t.mock.timers.tick(TIDSGRANS * 2);
  assert.equal(snabb.anrop[0]!.init.signal!.aborted, false);
});

test('utan AbortSignal.timeout skickas ett anrop per åtgärd, och tidsgränsen gäller fortfarande', async (t) => {
  // Äldre webbläsare saknar den. Då kastade skicka före anropet, och inget gick iväg.
  const kvar = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')!;
  Reflect.deleteProperty(AbortSignal, 'timeout');
  t.after(() => Object.defineProperty(AbortSignal, 'timeout', kvar));
  assert.equal('timeout' in AbortSignal, false);

  const spelare = () => Response.json({ yta: 'player', vyer: [] });
  const atgarder: Record<string, (hamta: typeof fetch) => Promise<void>> = {
    inloggning: async (hamta) => {
      const { loggaIn, oppna } = skapaInloggning({ visa: () => {}, ga: () => {}, studion: false, hamta });
      oppna();
      await loggaIn({ namn: 'prov', losenord: { value: LOSENORD }, till: null });
    },
    utloggning: (hamta) => skapaUtloggning({ yta: 'player', visa: () => {}, gaTill: () => {}, hamta })(),
    registrering: async (hamta) => {
      const { registrera, oppna } = skapaRegistrering({ visa: () => {}, ga: () => {}, bolag: null, till: null, hamta });
      oppna();
      await registrera({ namn: 'ny.spelare', losenord: { value: LOSENORD }, upprepat: { value: LOSENORD } });
    },
  };
  for (const [namn, gor] of Object.entries(atgarder)) {
    const { anrop, hamta } = nat(() => (namn === 'utloggning' ? Response.json({ ok: true }) : spelare()));
    await gor(hamta);
    assert.deepEqual(anrop.map(({ vag }) => vag), [`/api/konto/${VAGAR[namn]}`], namn);
    assert.ok(anrop[0]!.init.signal instanceof AbortSignal, namn);
  }

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { anrop, hamta } = nat(hanger);
  const vantar = skicka('/api/konto/logga-in', {}, las, { hamta });
  t.mock.timers.tick(TIDSGRANS);
  // Prövas före väntan: utan en tidsgräns hade provet annars hängt i stället för att falla.
  assert.equal(anrop[0]!.init.signal!.aborted, true);
  assert.deepEqual(await vantar, OKANT);
  assert.equal(anrop.length, 1);
});

test('bara en känd kod går vidare, utan serverns text', async () => {
  const nej = (kropp: unknown, status = 401) => prova(() => Response.json(kropp, { status }));
  assert.deepEqual(await nej({ kod: 'ej_inloggad', begaran: 'x', text: HEMLIGT }), { ok: false, kod: 'ej_inloggad' });
  assert.deepEqual(await nej({ kod: 'lagring' }, 503), { ok: false, kod: 'lagring' });
  // En kod var från bolaget, publiceringen och spelarkontot. Alla prövas i prov/feltext-ytorna.test.ts.
  for (const kod of ['sista_admin', 'scout_paus', 'pagaende_spel']) assert.deepEqual(await nej({ kod }, 409), { ok: false, kod });
  for (const kod of [HEMLIGT, 'toString', '__proto__', 'okant', '', 1, null, ['nekad']]) assert.deepEqual(await nej({ kod }), OKANT);
  // Rätt form men fel status.
  assert.deepEqual(await nej({ yta: 'scout' }), OKANT);
  assert.deepEqual(await nej(null, 500), OKANT);
  assert.deepEqual(await prova(() => new Response(HEMLIGT, { status: 502 })), OKANT);
});

test('vänta läses ur huvudet, och bara som hela sekunder', async () => {
  const med = (vanta: string) => prova(() => Response.json({ kod: 'for_manga', vanta: 7 }, { status: 429, headers: { 'Retry-After': vanta } }));
  assert.deepEqual(await med('90'), { ok: false, kod: 'for_manga', vanta: 90 });
  for (const fel of ['', '0', '-5', '1.5', 'Wed, 21 Oct 2026 07:28:00 GMT', '9999999']) assert.deepEqual(await med(fel), { ok: false, kod: 'for_manga' }, fel);
});

test('ett andra klick medan det första pågår gör inget, och efteråt går det att försöka igen', async () => {
  const slut: ((fel?: Error) => void)[] = [];
  const sett: string[] = [];
  const klick = ettITaget((namn: string) => new Promise<void>((ja, nej) => {
    sett.push(namn);
    slut.push((fel) => (fel ? nej(fel) : ja()));
  }));
  const forsta = klick('ett');
  const andra = klick('två');
  assert.deepEqual(sett, ['ett']);
  slut[0]!();
  await Promise.all([forsta, andra]);
  const tredje = klick('tre');
  slut[1]!(new Error('prov'));
  await assert.rejects(tredje, /prov/);
  // Ett fel låser inte knappen.
  const fjarde = klick('fyra');
  slut[2]!();
  await fjarde;
  assert.deepEqual(sett, ['ett', 'tre', 'fyra']);
});
