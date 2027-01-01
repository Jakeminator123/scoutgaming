import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import { Lagringsfel, type Las } from '@scout/grund-databas';
import { allaFragor, egnaFragor } from '../../../../adress.ts';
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

/** Värdena som adressen har för bolag, mot en läsning som redan är öppen. */
const las = (db: Las, ...varden: string[]) => lasRegistreringsbolag(async () => db, varden);
const SCOUT = { id: 'id-huset', slug: 'huset', namn: 'Namnet huset', hus: true };

test('utan bolag i adressen gäller kontot hos Scout, annars hos just det bolaget', async () => {
  const { db } = pahittad();
  assert.deepEqual(await las(db), SCOUT);
  assert.deepEqual(await las(db, 'provbolaget'), { id: 'id-provbolaget', slug: 'provbolaget', namn: 'Namnet provbolaget', hus: false });
});

test('två bolag i adressen, lika eller olika, är ett nej och aldrig Scout, och databasen frågas inte', async () => {
  const dubbla = [
    ['provbolaget', 'provbolaget'], ['provbolaget', 'pausat'], ['provbolaget', 'finns-inte'], ['finns-inte', 'provbolaget'], ['provbolaget', ''],
    ['', 'provbolaget'], ['', ''], ['huset', 'huset'], ['provbolaget', 'provbolaget', 'provbolaget'],
  ];
  for (const varden of dubbla) {
    const { db, fragor } = pahittad();
    const oppnad: string[] = [];
    const oppna = async () => (oppnad.push('databasen'), db);
    assert.equal(await lasRegistreringsbolag(oppna, varden), null, varden.join());
    assert.deepEqual(await lasTillSidan(oppna, varden), { bolag: null }, varden.join());
    assert.deepEqual([fragor, oppnad], [[], []], varden.join());
  }
  // Samma värden ett i taget ger bolaget, och inget värde ger Scout. Det är bara antalet som nekar.
  assert.equal((await las(pahittad().db, 'provbolaget'))?.slug, 'provbolaget');
  assert.deepEqual(await las(pahittad().db), SCOUT);
});

test('sidan och rutten ger alla värden som adressen har, aldrig bara det som filtret lämnar kvar', () => {
  // Så når adressen sidan: sok har strukit det dubbla bolaget, och ser ut som en adress utan bolag. alla har båda.
  const namn = ['bolag', 'till'];
  for (const adress of ['bolag=provbolaget&bolag=provbolaget', 'bolag=provbolaget&bolag=annat-bolag&till=/lobby']) {
    const sok = new URLSearchParams(adress);
    assert.deepEqual(egnaFragor(sok, namn).getAll('bolag'), [], adress);
    assert.deepEqual(allaFragor(sok, namn).getAll('bolag'), sok.getAll('bolag'), adress);
  }
  const alla = allaFragor(new URLSearchParams('bolag=&okand=1&till=/a&till=/b&bolagId=x'), namn);
  assert.deepEqual([...alla], [['bolag', ''], ['till', '/a'], ['till', '/b']]);
  assert.deepEqual([...allaFragor(new URLSearchParams('okand=1'), namn)], []);

  const kod = (fil: string) => readFileSync(join(import.meta.dirname, fil), 'utf8');
  assert.match(kod('../page.tsx'), /const begarda = alla\.getAll\('bolag'\);[^]*lasTillSidan\(pool, begarda, bolagslagret\.hitta\)/);
  assert.doesNotMatch(kod('../page.tsx'), /sok\.get(?:All)?\('bolag'\)/);
  assert.match(kod('../../../api/konto/registrera/route.ts'), /lasRegistreringsbolag\(pool, sok\.getAll\('bolag'\)\)/);
  assert.match(kod('../../../../sida.ts'), /alla: allaFragor\(sok, namn\)/);
});

test('pausat, borttaget och okänt bolag ger samma nej, aldrig Scout i stället', async () => {
  for (const slug of ['pausat', 'borttaget', 'finns-inte']) {
    const { db, fragor } = pahittad();
    assert.equal(await las(db, slug), null, slug);
    assert.deepEqual(fragor, [slug]);
  }
});

test('en tom eller felskriven adress är ett nej och når aldrig databasen', async () => {
  for (const slug of ['', ' ', 'Provbolaget', 'provbolaget ', 'prov/bolaget', '../huset', 'lobby', 'chef', 'null', "x' OR true", 'a'.repeat(64)]) {
    const { db, fragor } = pahittad();
    assert.equal(await las(db, slug), null, slug);
    if (slug !== 'null') assert.deepEqual(fragor, [], slug);
  }
});

test('är Scouts egen rad stängd eller borta går det inte att skapa konto alls', async () => {
  for (const lage of ['suspended', 'removed'] as const) assert.equal(await las(pahittad([rad('huset', { hus: true, lage })]).db), null, lage);
  assert.equal(await las(pahittad([rad('provbolaget')]).db), null);
});

test('ett fel i läsningen kastas, och blir varken ett nej eller Scout', async () => {
  const db = { query: async () => { throw new Error('nere'); } } as unknown as Las;
  for (const varden of [[], ['provbolaget']]) await assert.rejects(las(db, ...varden), /nere/);
  await assert.rejects(lasRegistreringsbolag(async () => { throw new Error('stängd'); }, []), /stängd/);
});

test('sidan får veta att det inte gick, och loggen får bara en kod, aldrig databasens värdnamn', async (t) => {
  const vard = 'db.exempel.invalid';
  const natfel = Object.assign(new Error(`getaddrinfo ENOTFOUND ${vard}`), { code: 'ENOTFOUND', hostname: vard });
  const kastar = async () => { throw natfel; };
  const logg = t.mock.method(console, 'error', () => {});
  for (const varden of [[], ['provbolaget']]) {
    assert.equal(await lasTillSidan(async () => ({ query: kastar }) as unknown as Las, varden), 'fel');
    assert.equal(await lasTillSidan(kastar, varden), 'fel');
  }
  assert.equal(await lasTillSidan(async () => { throw new Lagringsfel('otillganglig', { orsak: natfel }); }, []), 'fel');
  assert.deepEqual(logg.mock.calls.map(({ arguments: rad }) => rad), ['okant', 'okant', 'okant', 'okant', 'otillganglig'].map((kod) => [`Registreringen kunde inte läsas: ${kod}`]));
});

test('sidan får samma bolag och samma nej som rutten, utan en rad i loggen', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  for (const varden of [[], ['provbolaget'], ['pausat'], ['finns-inte'], [''], ['provbolaget', 'provbolaget'], ['provbolaget', 'annat-bolag']]) {
    const { db } = pahittad();
    assert.deepEqual(await lasTillSidan(async () => db, varden), { bolag: await las(db, ...varden) });
  }
  assert.equal(logg.mock.callCount(), 0);
});
