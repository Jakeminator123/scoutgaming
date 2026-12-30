import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import { Lagringsfel, type Las } from '@scout/grund-databas';
import { lasRegistreringsbolag, lasTillSidan } from '../bolaget.ts';

const rad = (slug: string, val: Partial<Bolag> = {}): Bolag =>
  ({ id: `id-${slug}`, slug, namn: `Namnet ${slug}`, lage: 'active', hus: false, valuta: 'SEK', revision: 1, ...val });
const HUSET = rad('huset', { hus: true });
const RADER = [HUSET, rad('provbolaget'), rad('pausat', { lage: 'suspended' }), rad('borttaget', { lage: 'removed' })];

/** En påhittad läsning: svarar på adressen eller på Scouts egen rad, som tabellen gör. fragor är det som nådde den. */
function pahittad(rader: readonly Bolag[] = RADER): { db: Las; fragor: unknown[] } {
  const fragor: unknown[] = [];
  const query = async (sql: string, varden: readonly unknown[] = []) => {
    const [varde] = varden;
    fragor.push(varde);
    const passar = /o\.is_house = \$1/.test(sql) ? (en: Bolag) => en.hus === varde : (en: Bolag) => en.slug === varde;
    return { rows: rader.filter(passar) };
  };
  return { db: { query } as unknown as Las, fragor };
}

test('utan bolag i adressen gäller kontot hos Scout, annars hos just det bolaget', async () => {
  const { db } = pahittad();
  assert.deepEqual(await lasRegistreringsbolag(db, null), { id: 'id-huset', slug: 'huset', namn: 'Namnet huset', hus: true });
  assert.deepEqual(await lasRegistreringsbolag(db, 'provbolaget'), { id: 'id-provbolaget', slug: 'provbolaget', namn: 'Namnet provbolaget', hus: false });
});

test('pausat, borttaget och okänt bolag ger samma nej, aldrig Scout i stället', async () => {
  for (const slug of ['pausat', 'borttaget', 'finns-inte']) {
    const { db, fragor } = pahittad();
    assert.equal(await lasRegistreringsbolag(db, slug), null, slug);
    assert.deepEqual(fragor, [slug]);
  }
});

test('en tom eller felskriven adress är ett nej och når aldrig databasen', async () => {
  for (const slug of ['', ' ', 'Provbolaget', 'provbolaget ', 'prov/bolaget', '../huset', 'lobby', 'chef', 'null', "x' OR true", 'a'.repeat(64)]) {
    const { db, fragor } = pahittad();
    assert.equal(await lasRegistreringsbolag(db, slug), null, slug);
    if (slug !== 'null') assert.deepEqual(fragor, [], slug);
  }
});

test('är Scouts egen rad stängd eller borta går det inte att skapa konto alls', async () => {
  for (const lage of ['suspended', 'removed'] as const) assert.equal(await lasRegistreringsbolag(pahittad([rad('huset', { hus: true, lage })]).db, null), null, lage);
  assert.equal(await lasRegistreringsbolag(pahittad([rad('provbolaget')]).db, null), null);
});

test('ett fel i läsningen kastas, och blir varken ett nej eller Scout', async () => {
  const db = { query: async () => { throw new Error('nere'); } } as unknown as Las;
  for (const slug of [null, 'provbolaget']) await assert.rejects(lasRegistreringsbolag(db, slug), /nere/);
});

test('sidan får veta att det inte gick, och loggen får bara en kod, aldrig databasens värdnamn', async (t) => {
  const vard = 'db.exempel.invalid';
  const natfel = Object.assign(new Error(`getaddrinfo ENOTFOUND ${vard}`), { code: 'ENOTFOUND', hostname: vard });
  const kastar = async () => { throw natfel; };
  const logg = t.mock.method(console, 'error', () => {});
  for (const slug of [null, 'provbolaget']) {
    assert.equal(await lasTillSidan(async () => ({ query: kastar }) as unknown as Las, slug), 'fel');
    assert.equal(await lasTillSidan(kastar, slug), 'fel');
  }
  assert.equal(await lasTillSidan(async () => { throw new Lagringsfel('otillganglig', { orsak: natfel }); }, null), 'fel');
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), ['okant', 'okant', 'okant', 'okant', 'otillganglig'].map((kod) => [`Registreringen kunde inte läsas: ${kod}`]));
});

test('sidan får samma bolag och samma nej som rutten, utan en rad i loggen', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  for (const slug of [null, 'provbolaget', 'pausat', 'finns-inte', '']) {
    const { db } = pahittad();
    assert.deepEqual(await lasTillSidan(async () => db, slug), { bolag: await lasRegistreringsbolag(db, slug) });
  }
  assert.equal(logg.mock.callCount(), 0);
});
