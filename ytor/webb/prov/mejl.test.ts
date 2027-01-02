// Breven ur webben, mot en påhittad leverantör. Inget prov når nätet, och inget riktigt mejl skickas.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Brev, Mejl } from '@scout/grund-konton';
import { efterSvaret, lasMejl, lokalBrevlada, type LokaltBrev } from '../mejl.ts';
import type { Miljo } from '../miljo.ts';

const KOD = 'k'.repeat(43);
const TILL = 'nagon@mottagare.example';
const BREV: Brev = { till: TILL, slag: 'reset', lank: KOD, mottagare: 'operator' };
const NYCKEL = ['pahittad', 'nyckel'].join('-');
const HEL = { MEJL_NYCKEL: NYCKEL, MEJL_AVSANDARE: 'post@prov.example' };
const GAMMAL_NYCKEL = ['gammal', 'nyckel'].join('-');
/** Nyckeln under sitt gamla namn, som i produktionen. Avsändaren har bara det nya. */
const GAMMAL = { RESEND_API_KEY: GAMMAL_NYCKEL, MEJL_AVSANDARE: HEL.MEJL_AVSANDARE };
const WEBBEN = { ursprung: 'https://prov.example', lankvag: '/logga-in/valj-losenord' };
const DATORN = { ursprung: 'http://localhost:4820', lankvag: WEBBEN.lankvag };
const LOKALT = { INGRESS_LAGE: 'lokalt', VERCEL: '' };

type Samlat = { adress: string; nyckel: string | null; kropp: Record<string, unknown> };

/** En leverantör som samlar breven i stället för att skicka dem. nyckel är den som brevet gick med. */
function leverantor(status = 200): { breven: Samlat[]; hamta: typeof fetch } {
  const breven: Samlat[] = [];
  const hamta = (async (adress: string, init: RequestInit) => {
    const nyckel = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '') ?? null;
    breven.push({ adress, nyckel, kropp: JSON.parse(init.body as string) as Record<string, unknown> });
    return new Response(null, { status });
  }) as typeof fetch;
  return { breven, hamta };
}

test('en hel inställning ger en avsändare, och brevet har länken till den egna sidan', async () => {
  const { breven, hamta } = leverantor();
  assert.deepEqual(await lasMejl(HEL, { ...WEBBEN, hamta })?.skicka(BREV), { skickat: true });
  assert.equal(breven.length, 1);
  const { from, to, text } = breven[0]!.kropp;
  assert.deepEqual([from, to], ['Scout Gaming <post@prov.example>', [TILL]]);
  assert.ok(String(text).includes(`https://prov.example/logga-in/valj-losenord?t=${KOD}`));
});

test('bolagets inbjudan skriver rollen på svenska, i texten och i html', async () => {
  const { breven, hamta } = leverantor();
  // Rollen som grund/bolag skriver den i brevet.
  for (const roll of ['member', 'admin']) {
    await lasMejl(HEL, { ...WEBBEN, hamta })?.skicka({ ...BREV, slag: 'invite', bolag: 'Bolag A', roll });
  }
  assert.equal(breven.length, 2);
  for (const [nr, ord] of ['Läsare', 'Administratör'].entries()) {
    const { text, html } = breven[nr]!.kropp;
    for (const del of [text, html]) assert.match(String(del), new RegExp(`bolagspersonal hos Bolag A med rollen ${ord}\\.`));
  }
});

test('nyckeln under sitt gamla namn ger samma mejl, och det nya namnet går alltid före', async () => {
  const { breven, hamta } = leverantor();
  const fall: [Miljo, string][] = [
    [GAMMAL, GAMMAL_NYCKEL],
    [{ ...GAMMAL, MEJL_NYCKEL: '' }, GAMMAL_NYCKEL],
    [HEL, NYCKEL],
    [{ ...GAMMAL, ...HEL }, NYCKEL],
    [{ ...HEL, RESEND_API_KEY: '' }, NYCKEL],
  ];
  for (const [miljo] of fall) assert.deepEqual(await lasMejl(miljo, { ...WEBBEN, hamta })?.skicka(BREV), { skickat: true }, Object.keys(miljo).join());
  assert.deepEqual(breven.map(({ nyckel }) => nyckel), fall.map(([, nyckel]) => nyckel));
  for (const { kropp } of breven) assert.deepEqual([kropp.from, kropp.to], ['Scout Gaming <post@prov.example>', [TILL]]);
});

test('en halv, trasig eller osäker inställning är ingen avsändare, och kastar aldrig', (t) => {
  const loggar = (['log', 'info', 'warn', 'error'] as const).map((slag) => t.mock.method(console, slag, () => {}));
  const fel: Miljo[] = [
    {}, { MEJL_NYCKEL: '', MEJL_AVSANDARE: '' }, { MEJL_NYCKEL: NYCKEL }, { MEJL_AVSANDARE: HEL.MEJL_AVSANDARE },
    { ...HEL, MEJL_NYCKEL: `${NYCKEL}\n` }, { ...HEL, MEJL_AVSANDARE: 'Scout <post@prov.example>' }, { ...HEL, MEJL_AVSANDARE: 'post' },
    // Det gamla namnet gäller bara nyckeln: utan avsändaren under sitt nya namn skickas inget.
    { RESEND_API_KEY: GAMMAL_NYCKEL }, { RESEND_API_KEY: '', MEJL_AVSANDARE: HEL.MEJL_AVSANDARE }, { MEJL_NYCKEL: '', RESEND_API_KEY: '', MEJL_AVSANDARE: HEL.MEJL_AVSANDARE },
    { ...GAMMAL, RESEND_API_KEY: `${GAMMAL_NYCKEL}\n` }, { ...GAMMAL, MEJL_AVSANDARE: 'Scout <post@prov.example>' }, { ...GAMMAL, MEJL_AVSANDARE: 'post' },
    // Det nya namnet går före också när det är trasigt. En hel nyckel under det gamla räddar det inte.
    { ...GAMMAL, MEJL_NYCKEL: `${NYCKEL}\n` },
  ];
  for (const miljo of fel) assert.equal(lasMejl(miljo, WEBBEN), null, Object.keys(miljo).join());
  for (const miljo of [HEL, GAMMAL]) {
    assert.equal(lasMejl(miljo, { ...WEBBEN, ursprung: 'http://prov.example' }), null, Object.keys(miljo).join());
    // På den egna datorn går aldrig ett riktigt mejl, också om nyckeln finns där.
    assert.equal(lasMejl(miljo, DATORN), null, Object.keys(miljo).join());
  }
  // Ett trasigt värde är bara ett null. Ingen rad skrivs, så nyckeln kan inte stå i någon.
  for (const { mock } of loggar) assert.equal(mock.callCount(), 0);
});

test('den lokala brevlådan ger hela adressen till startprogrammet, och skriver den aldrig i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error'] as const).map((slag) => t.mock.method(console, slag, () => {}));
  const breven: LokaltBrev[] = [];
  const brevlada = lokalBrevlada(LOKALT, { ...DATORN, sand: (brev) => void breven.push(brev) });
  assert.deepEqual(await brevlada?.skicka(BREV), { skickat: true });
  assert.deepEqual(breven, [{ typ: 'lokalt-brev', till: TILL, adress: `http://localhost:4820/logga-in/valj-losenord?t=${KOD}` }]);
  for (const { mock } of loggar) assert.equal(mock.callCount(), 0);
});

test('med ett tecken på molnet, utan det lokala läget eller på en annan adress finns ingen lokal brevlåda', () => {
  const sand = (): void => assert.fail('inget brev ska gå');
  for (const miljo of [{}, { INGRESS_LAGE: '' }, { INGRESS_LAGE: 'Lokalt' }, { INGRESS_LAGE: '1' }, { ...LOKALT, VERCEL: '1' }, { ...LOKALT, VERCEL: 'true' }]) {
    assert.equal(lokalBrevlada(miljo, { ...DATORN, sand }), null, JSON.stringify(miljo));
  }
  for (const ursprung of [WEBBEN.ursprung, 'https://localhost:4820', 'http://localhost.prov.example', 'http://127.0.0.1:4820', 'http://prov.example']) {
    assert.equal(lokalBrevlada(LOKALT, { ...DATORN, ursprung, sand }), null, ursprung);
  }
});

/** Processens väg till den som startade den. Provets egen process har ingen. */
function medForalder(t: TestContext, send: NodeJS.Process['send']): void {
  const fore = process.send;
  t.after(() => void (process.send = fore));
  process.send = send;
}

test('utan en process som har startat webben finns ingen lokal brevlåda', (t) => {
  medForalder(t, undefined);
  assert.equal(lokalBrevlada(LOKALT, DATORN), null);
});

test('brevet går som ett meddelande till den som startade webben, och ett avbrott är ett brev som inte gick', async (t) => {
  const skickat: unknown[] = [];
  let avbrott: Error | null = null;
  medForalder(t, ((brev: unknown, _handtag: unknown, _val: unknown, klar: (fel: Error | null) => void) => {
    skickat.push(brev);
    klar(avbrott);
    return true;
  }) as NodeJS.Process['send']);
  const brevlada = lokalBrevlada(LOKALT, DATORN)!;
  assert.deepEqual(await brevlada.skicka(BREV), { skickat: true });
  assert.equal(skickat.length, 1);
  avbrott = new Error('kanalen är stängd');
  await assert.rejects(brevlada.skicka(BREV));
});

/** Det som skulle ha gått efter svaret, kört när provet säger till. */
function svaret(hamtaMejl: () => Mejl | null): { mejl: Mejl; kvar: (() => Promise<void>)[]; rader: string[] } {
  const kvar: (() => Promise<void>)[] = [];
  const rader: string[] = [];
  return { mejl: efterSvaret(hamtaMejl, { senare: (gor) => void kvar.push(gor), logg: (rad) => void rader.push(rad) }), kvar, rader };
}

test('svaret väntar aldrig på leverantören, och avsändaren läses först när brevet ska gå', async () => {
  let lasningar = 0;
  const { breven, hamta } = leverantor();
  const { mejl, kvar, rader } = svaret(() => (lasningar++, lasMejl(HEL, { ...WEBBEN, hamta })));
  assert.deepEqual(await mejl.skicka(BREV), { skickat: true });
  assert.deepEqual([lasningar, breven.length, kvar.length], [0, 0, 1]);
  await kvar[0]!();
  assert.deepEqual([lasningar, breven.length], [1, 1]);
  assert.deepEqual(rader, []);
});

test('ett brev som inte går är samma ja, och en rad i loggen utan namn, adress, nyckel och kod', async () => {
  const kastar = (fel: string): never => {
    throw new Error(fel);
  };
  const fall: [string, () => Mejl | null, string][] = [
    ['ingen inställning', () => null, 'inte_kopplat'],
    ['leverantören nekar', () => lasMejl(HEL, { ...WEBBEN, hamta: leverantor(500).hamta }), 'gick_inte'],
    ['leverantören nekar nyckeln under det gamla namnet', () => lasMejl(GAMMAL, { ...WEBBEN, hamta: leverantor(500).hamta }), 'gick_inte'],
    ['nyckeln under det gamla namnet är trasig', () => lasMejl({ ...GAMMAL, RESEND_API_KEY: `${GAMMAL_NYCKEL}\n` }, WEBBEN), 'inte_kopplat'],
    ['avsändaren kastar', () => kastar(`${NYCKEL} ${GAMMAL_NYCKEL} ${TILL}`), 'gick_inte'],
    ['brevet kastar', () => ({ skicka: async () => kastar(`${TILL} ${KOD}`) }), 'gick_inte'],
  ];
  for (const [vad, hamtaMejl, skal] of fall) {
    const { mejl, kvar, rader } = svaret(hamtaMejl);
    assert.deepEqual(await mejl.skicka(BREV), { skickat: true }, vad);
    await kvar[0]!();
    assert.deepEqual(rader, [`{"handelse":"mejl_ej_skickat","slag":"reset","skal":"${skal}"}`], vad);
  }
});
