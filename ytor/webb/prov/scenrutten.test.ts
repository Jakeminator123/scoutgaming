// Rutten som ger bordet dess scen: samma nej som sidan, och alltid samma svar. Och det som bordet gör av svaret. Mot riktiga
// konton prövas rutten i prov/klick/startat/sidan/uppgifterna.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PubliceringsFel } from '@scout/grund-publicering';
import { type Bordskalla, lasScenval } from '../app/[bolag]/[spel]/[spelbord]/bordsstart.ts';
import { skapaHamtaScen } from '../app/[bolag]/[spel]/[spelbord]/hamta-scen.ts';
import { lasScenpaket, plattPaket } from '../app/[bolag]/[spel]/[spelbord]/scenpaket.ts';
import type { lasKalla } from '../delar/las.ts';
import { lasLager } from '../delar/lager.ts';
import { aktor, ANNAT, BOLAGET, BORDET, HUSET, kallan, NEJ, RUMMET, SCENEN, SPELET, spelare, tx } from './bordskallan.ts';

const NU = { bord: BORDET, version: '3' };
const SCENVAL = { bolagId: BOLAGET, spelversion: 3, sceneId: SCENEN, version: 7, val: { bakgrund: RUMMET, bord: null } };
const kastar = (fel: Error) => async (): Promise<never> => {
  throw fel;
};

test('varje nej som sidan har är samma tomma svar här, och ingen version av spelet läses', async () => {
  for (const [namn, lage] of NEJ) {
    // Också den som ber om en version som inte finns får samma svar.
    for (const version of ['3', '4']) {
      const { kalla, fragor } = kallan(lage);
      assert.equal(await lasScenval(tx, aktor, { ...NU, version }, kalla), null, namn);
      assert.ok(!fragor.includes('lasSpelversion'), namn);
    }
  }
  // Ett okänt bord och ett spel utan version svarar före kontot, så svaret kan inte skilja sig mellan två konton.
  for (const { kalla, fragor } of [kallan({ bord: false }), kallan({}, { lasAktuellVersion: async () => null })]) {
    assert.equal(await lasScenval(tx, aktor, NU, kalla), null);
    assert.ok(!fragor.includes('lasKonto'));
  }
});

test('bordet får scenen i den version det ber om, aldrig i en som inte gäller än', async () => {
  assert.deepEqual(await lasScenval(tx, aktor, NU, kallan().kalla), SCENVAL);
  // Spelets bolag, också för Scouts spelare.
  assert.deepEqual(await lasScenval(tx, aktor, NU, kallan(spelare({ bolagId: HUSET })).kalla), SCENVAL);
  assert.deepEqual(await lasScenval(tx, aktor, { ...NU, version: '2' }, kallan().kalla), { ...SCENVAL, spelversion: 2, version: 6 });
  for (const version of ['4', '0', '-1', '03', '3.0', ' 3', '3e0', '99999999999', '', null]) {
    const { kalla, fragor } = kallan();
    assert.equal(await lasScenval(tx, aktor, { ...NU, version }, kalla), null, String(version));
    assert.ok(!fragor.includes('lasSpelversion'), String(version));
  }
  assert.equal(await lasScenval(tx, aktor, { ...NU, bord: null }, kallan().kalla), null);
  assert.equal(await lasScenval(tx, aktor, NU, kallan({}, { lasSpelversion: kastar(new PubliceringsFel('saknas')) }).kalla), null);
});

test('ett lagringsfel blir aldrig ett bord som inte finns, i något steg', async () => {
  const lagring = new PubliceringsFel('lagring');
  for (const namn of ['lasBord', 'lasAktuellVersion', 'lasKonto', 'lasBolag', 'lasSpelversion'] as const satisfies readonly (keyof Bordskalla)[]) {
    await assert.rejects(lasScenval(tx, aktor, NU, kallan({}, { [namn]: kastar(lagring) }).kalla), lagring, namn);
  }
});

test('ett platt bord är ett helt paket utan bolagets id, och en scen som inte gick att läsa är inget paket: bordet behåller sin', async (t) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  const lager = lasLager({ FILVARD: 'lager.example.test' });
  const platt = { version: 3, scen: null, klipp: [], utseende: null };
  assert.deepEqual(await lasScenpaket(SCENVAL, { lager: null }), platt);
  assert.deepEqual(await lasScenpaket(SCENVAL, { lager, las: kastar(new Error(`uppgift om ${ANNAT}`)) }), null);
  assert.deepEqual(await lasScenpaket(SCENVAL, { lager, las: () => new Promise<never>(() => {}), gransMs: 0 }), null);
  assert.deepEqual(plattPaket(SCENVAL), platt);
  assert.deepEqual(mock.calls.map(({ arguments: rad }) => rad.join(' ')), ['Scenen hann inte läsas']);
});

test('faller eller dröjer bara listan är det inget paket i rutten, och sidan får scenen utan menyval', async (t) => {
  t.mock.method(console, 'error', () => {});
  const lager = lasLager({ FILVARD: 'lager.example.test' });
  const scen = { sceneId: SCENEN, version: 7, dealer: { slag: 'docka' }, filer: { bord: 'bord.glb' } };
  for (const lista of [async () => null, () => new Promise<never>(() => {}), kastar(new Error(`uppgift om ${ANNAT}`))]) {
    const las = ((namn: string) => (namn === 'Scenen' ? Promise.resolve({ scen, klipp: [] }) : lista())) as unknown as typeof lasKalla;
    assert.equal(await lasScenpaket(SCENVAL, { lager, las, gransMs: 50 }), null);
    assert.deepEqual(await lasScenpaket(SCENVAL, { lager, las, gransMs: 50, utanLista: true }), { version: 3, scen, klipp: [], utseende: null });
  }
  // En lista som gick att läsa men inte har något att välja mellan är ett riktigt svar.
  const tom = (async (namn: string) => (namn === 'Scenen' ? { scen: { ...scen, bord: {} }, klipp: [] } : { bakgrunder: [], bord: [] })) as unknown as typeof lasKalla;
  assert.equal((await lasScenpaket(SCENVAL, { lager, las: tom }))?.utseende, null);
});

test('bordet tar bara emot paketet för just den version det bad om, och ett nej eller ett fel ger null', async () => {
  const paket = { version: 4, scen: { sceneId: SCENEN, dealer: { slag: 'stillbild' } }, klipp: [], utseende: null };
  const { signal } = new AbortController();
  const fragor: [unknown, RequestInit | undefined][] = [];
  const svarar = (kropp: unknown, status = 200): typeof fetch => async (vag, val) => {
    fragor.push([vag, val]);
    return new Response(typeof kropp === 'string' ? kropp : JSON.stringify(kropp), { status });
  };
  assert.deepEqual(await skapaHamtaScen(BORDET, svarar(paket))(4, signal), paket);
  assert.equal(fragor[0]![0], `/api/spelare/scen?bord=${BORDET}&version=4`);
  assert.equal(fragor[0]![1]?.signal, signal);
  // Platt bord är ett riktigt svar. Ett nej är det inte.
  assert.deepEqual(await skapaHamtaScen(BORDET, svarar({ ...paket, scen: null }))(4, signal), { ...paket, scen: null });
  const fel: readonly (readonly [unknown, number?])[] = [
    [{ kod: 'saknas', begaran: SPELET }, 404], [{ kod: 'ej_inloggad' }, 401], [paket, 503], ['inte json'], ['null'], [null], [[]],
    [{ ...paket, version: 3 }], [{ ...paket, scen: undefined }], [{ ...paket, scen: {} }], [{ ...paket, klipp: null }], [{ ...paket, utseende: {} }],
  ];
  for (const [kropp, status] of fel) assert.equal(await skapaHamtaScen(BORDET, svarar(kropp, status))(4, signal), null, JSON.stringify(kropp));
  assert.equal(await skapaHamtaScen(BORDET, kastar(new DOMException('Avbruten', 'AbortError')))(4, signal), null);
});
