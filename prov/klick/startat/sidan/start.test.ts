// Hela startprogrammet, en enda start och utan webbläsare: node verktyg/prov.ts prov/klick/startat
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { after, test } from 'node:test';
import { skapaPool } from '@scout/grund-databas';
import { loggaIn, oppen, skapaApp } from '@scout/grund-konton';
import { startaAllt } from '../../start.ts';

const PORTAR = Array.from({ length: 10 }, (_, i) => 4440 + i);

const svarar = (port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(port, '127.0.0.1', () => {
      uttag.destroy();
      klar(true);
    }).once('error', () => klar(false));
  });
/** Portarna som någon lyssnar på. */
const upptagna = async (portar: readonly number[]): Promise<number[]> => {
  const svar = await Promise.all(portar.map(svarar));
  return portar.filter((_, nr) => svar[nr]);
};
const mappar = (): string[] => readdirSync(tmpdir()).filter((namn) => namn.startsWith('scout-startprogram-'));

const [portarFore, mapparFore] = [await upptagna(PORTAR), mappar()];
const { adress, konton, databas, stang } = await startaAllt();
after(stang);
const [konto] = konton;
assert.ok(konto);

const pool = skapaPool({ adress: databas.webb, ca: databas.ca, max: 2 });
let poolOppen = true;
const stangPool = async (): Promise<void> => {
  if (poolOppen) await pool.end();
  poolOppen = false;
};
after(stangPool);

/** Sidan för inloggning finns inte än. Samma inloggning körs därför här, mot samma databas som webben använder. */
const LANKVAG = '/logga-in/valj-losenord';
const app = skapaApp({
  ursprung: adress,
  pool: async () => pool,
  mejl: null,
  lankvag: LANKVAG,
  sidor: [{ vag: LANKVAG, sok: ['t'] }],
  klientadress: () => null,
});
const loggaInMed = (losenord: string): Promise<Response> => {
  const rutt = oppen(app, { slag: 'skriv' }, ({ begaran }) => loggaIn(app, { namn: konto.namn, losenord, ytor: ['scout'], begaran }));
  return rutt(new Request(`${adress}/prov`, { method: 'POST', headers: { origin: adress } }), { params: Promise.resolve({}) });
};

test('hälsan säger klar: true genom fördelaren', async () => {
  const svar = await fetch(`${adress}/api/halsa`);
  assert.equal(svar.status, 200);
  assert.equal(((await svar.json()) as { klar: unknown }).klar, true);
});

test('chefens sida utan inloggning skickar till inloggningen', async () => {
  const svar = await fetch(`${adress}/chef`, { redirect: 'manual' });
  assert.equal(svar.status, 307);
  assert.equal(new URL(svar.headers.get('location') ?? '', adress).href, `${adress}/logga-in?till=%2Fchef`);
});

test('provkontot kommer in på chefens sida', async () => {
  const inne = await loggaInMed(konto.losenord);
  assert.equal(inne.status, 200);
  const cookie = inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
  const svar = await fetch(`${adress}/chef`, { redirect: 'manual', headers: { cookie } });
  assert.equal(svar.status, 200);
  assert.match(await svar.text(), /<h1[^>]*>Översikt</);
});

test('fel lösenord ger 401 och ingen kaka', async () => {
  const svar = await loggaInMed([...konto.losenord].toReversed().join(''));
  assert.equal(svar.status, 401);
  assert.deepEqual(svar.headers.getSetCookie(), []);
});

test('efter stängningen svarar ingen port, och ingen tillfällig mapp är kvar', async () => {
  const databasport = Number(new URL(databas.webb).port);
  const vara = (await upptagna(PORTAR)).filter((port) => !portarFore.includes(port));
  assert.ok(vara.length >= 2 && vara.includes(Number(new URL(adress).port)), `fördelaren och webben: ${vara}`);
  assert.ok(await svarar(databasport));
  assert.equal(mappar().length, mapparFore.length + 1);
  await stangPool();
  await stang();
  assert.deepEqual(await upptagna([...vara, databasport]), []);
  assert.deepEqual(mappar().filter((namn) => !mapparFore.includes(namn)), []);
});
