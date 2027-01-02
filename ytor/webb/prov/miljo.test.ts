// Webben ska gå att bygga och starta utan en enda inställning, och aldrig skriva ut ett värde.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, klientadress, mejl, type Miljo, pool, publikAdress, saknade } from '../miljo.ts';
import { databasadress, tomMiljo } from './miljohjalp.ts';

tomMiljo();

test('utan inställningar kastar varken bygget eller appen, och databasen säger vad som saknas först när den behövs', async () => {
  assert.deepEqual(saknade({}), ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL']);
  assert.equal(app(), app());
  assert.equal(app().ursprung, 'http://localhost:3000');
  await assert.rejects(pool(), /PUBLIK_ADRESS, WEBB_DATABAS_URL/);
});

test('det som saknas loggas en gång för hela processen, också när sidorna och rutterna har var sin kopia av koden', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  // Next bygger så. Med en fråga efter namnet gör Node också en egen kopia.
  const kopior = await Promise.all(['sidorna', 'rutterna'].map(async (vem) => (await import(`../miljo.ts?${vem}`)) as { saknadeMedLogg(): readonly string[] }));
  assert.notEqual(kopior[0]!.saknadeMedLogg, kopior[1]!.saknadeMedLogg);
  for (const { saknadeMedLogg } of [...kopior, ...kopior]) assert.deepEqual(saknadeMedLogg(), ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL']);
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), [['Webben är inte klar. Saknas eller är fel: PUBLIK_ADRESS, WEBB_DATABAS_URL']]);
});

test('ett trasigt värde räknas som saknat, och syns aldrig i felet', async () => {
  const PUBLIK_ADRESS = 'https://prov.exempel.invalid';
  const hemligt = 'inte-en-adress';
  assert.deepEqual(saknade({ PUBLIK_ADRESS, WEBB_DATABAS_URL: databasadress('webb') }), []);
  const trasiga: Miljo[] = [hemligt, databasadress('migrator'), databasadress('webb', 'disable'), ''].map((WEBB_DATABAS_URL) => ({ PUBLIK_ADRESS, WEBB_DATABAS_URL }));
  for (const miljo of trasiga) assert.deepEqual(saknade(miljo), ['WEBB_DATABAS_URL']);
  for (const fel of [`${PUBLIK_ADRESS}/`, `${PUBLIK_ADRESS}/chef`, 'http://prov.exempel.invalid', 'prov.exempel.invalid']) {
    assert.deepEqual(saknade({ PUBLIK_ADRESS: fel, WEBB_DATABAS_URL: databasadress('webb') }), ['PUBLIK_ADRESS'], fel);
  }

  try {
    // Också med rätt databas stannar det utan den egna adressen.
    process.env.WEBB_DATABAS_URL = databasadress('webb');
    await assert.rejects(pool(), /: PUBLIK_ADRESS$/);
    Object.assign(process.env, { PUBLIK_ADRESS, WEBB_DATABAS_URL: hemligt });
    await assert.rejects(pool(), (fel: Error) => fel.message.endsWith(': WEBB_DATABAS_URL') && !String(fel.stack).includes(hemligt));
  } finally {
    tomMiljo();
  }
});

test('adressen är den egna, annars plattformens, annars den egna datorns', () => {
  const VERCEL_PROJECT_PRODUCTION_URL = 'plattform.exempel.invalid';
  const fall: [Miljo, string][] = [
    [{ PUBLIK_ADRESS: 'https://prov.exempel.invalid', VERCEL_PROJECT_PRODUCTION_URL }, 'https://prov.exempel.invalid'],
    [{ PUBLIK_ADRESS: 'http://localhost:4440' }, 'http://localhost:4440'],
    [{ PUBLIK_ADRESS: 'trasig', VERCEL_PROJECT_PRODUCTION_URL }, 'https://plattform.exempel.invalid'],
    [{ VERCEL_PROJECT_PRODUCTION_URL: 'trasig/vag', PORT: '4440' }, 'http://localhost:4440'],
    [{ PORT: '80' }, 'http://localhost'],
    [{ PORT: 'trasig' }, 'http://localhost:3000'],
  ];
  for (const [miljo, vantat] of fall) assert.equal(publikAdress(miljo), vantat, JSON.stringify(miljo));
});

test('mejlet är kopplat först när nyckeln och avsändaren finns och adressen är https, och ett trasigt värde kastar aldrig', () => {
  const MEJL = { MEJL_NYCKEL: 'pahittad', MEJL_AVSANDARE: 'post@prov.example' };
  const PUBLIK_ADRESS = 'https://prov.exempel.invalid';
  // Nyckeln får också stå under sitt gamla namn. Avsändaren har bara det nya.
  const GAMMAL = { RESEND_API_KEY: MEJL.MEJL_NYCKEL, MEJL_AVSANDARE: MEJL.MEJL_AVSANDARE };
  for (const miljo of [MEJL, GAMMAL, { ...MEJL, ...GAMMAL }]) assert.equal(typeof mejl({ ...miljo, PUBLIK_ADRESS })?.skicka, 'function', Object.keys(miljo).join());
  const utan: Miljo[] = [
    {}, { PUBLIK_ADRESS }, { ...MEJL, PUBLIK_ADRESS, MEJL_AVSANDARE: 'trasig' }, MEJL, { ...MEJL, PUBLIK_ADRESS: 'http://localhost:4820', INGRESS_LAGE: 'lokalt' },
    { RESEND_API_KEY: GAMMAL.RESEND_API_KEY, PUBLIK_ADRESS }, GAMMAL, { ...GAMMAL, PUBLIK_ADRESS: 'http://localhost:4820', INGRESS_LAGE: 'lokalt' },
  ];
  for (const miljo of utan) assert.equal(mejl(miljo), null, Object.keys(miljo).join());
});

test('en egenskriven x-forwarded-for ändrar aldrig besökarens adress', () => {
  const VERCEL = { VERCEL: '1' };
  const egen = { 'x-forwarded-for': '198.51.100.7', 'x-real-ip': '198.51.100.7', forwarded: 'for=198.51.100.7' };
  assert.equal(klientadress(new Headers({ ...egen, 'x-vercel-forwarded-for': '203.0.113.5' }), VERCEL), '203.0.113.5');
  assert.equal(klientadress(new Headers({ 'x-vercel-forwarded-for': '2001:db8::1' }), VERCEL), '2001:db8::1');
  assert.equal(klientadress(new Headers(egen), VERCEL), null);
  assert.equal(klientadress(new Headers(egen), {}), null);
});

test('plattformens huvud gäller bara på plattformen, och bara när det är exakt en adress', () => {
  const med = (varde: string) => new Headers({ 'x-vercel-forwarded-for': varde });
  for (const miljo of [{}, { VERCEL: '' }, { VERCEL: '0' }]) assert.equal(klientadress(med('203.0.113.5'), miljo), null);
  for (const varde of ['198.51.100.7, 203.0.113.5', '203.0.113.5:443', 'okand', '']) assert.equal(klientadress(med(varde), { VERCEL: '1' }), null, varde);
});
