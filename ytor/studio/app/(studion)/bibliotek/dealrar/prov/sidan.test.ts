// Dina dealrar som servern ritar sidan, med en påhittad databas som bara kan de frågor som sidan ställer. Frågorna mot en riktig databas
// prövas i prov/klick/startat/studion/uppladdningen.test.ts, och rutorna i webbläsaren i gra-studion.test.ts.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import type { AktorFor } from '@scout/grund-konton';
import type { Dealerpost, Dealerrest, Dealerscen } from '@scout/innehall-dockor/format';
import { STANDARDDEALERN } from '@scout/innehall-scener/lagring';
import { oppnaSida } from '../../../../../prov/rita.ts';
import { dealrar as ord } from '../../../../../texter/dealrar.ts';
import { dealerkorten, raderingensFoljder } from '../dealerkort.ts';
import type { Dealerunderlag } from '../dealerunderlag.ts';

const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const SPELET = { namn: 'Provspelet', bolag: 'Provbolaget' };
/** En låst scen med dealern i version 2, och ett utkast som bara pekar på den. */
const LAST: Dealerscen = { id: id(21), namn: 'Provscen låst', undanlagd: false, versioner: [2] };
const UTKAST: Dealerscen = { id: id(22), namn: 'Provscen utkast', undanlagd: false, versioner: [] };

const dealer = (nr: number, andrat: Partial<Dealerpost> = {}): Dealerpost => ({
  id: id(nr), namn: `Provdealer ${nr}`, slag: 'docka', lage: 'klar', medPerson: false, skapad: new Date('2027-01-01T12:00:00Z'), bild: null, scener: [], ...andrat,
});

// Dörren till spelen kräver ett konto som är läst ur databasen, så den byts ut. Den svarar alltid med spelet som har version 2 av LAST, också
// den som inte får fråga: då syns det om sidan frågar ändå.
const SPELEN = [{
  bolag: { id: id(41), slug: 'provbolaget', namn: SPELET.bolag }, spel: { id: id(31), namn: SPELET.namn },
  versioner: [{ version: 1, sceneId: LAST.id, sceneVersion: 2, visas: true }],
}];
const PUBLICERINGEN = import.meta.resolve('@scout/grund-publicering');
const KALLA = `export const lasAnvandning = async (tx, aktor, fragan) => (fragan.length === 0 ? [] : ${JSON.stringify(SPELEN)});`;
registerHooks({
  load: (adress, sammanhang, nasta) => (adress === PUBLICERINGEN ? { format: 'module', source: KALLA, shortCircuit: true } : nasta(adress, sammanhang)),
});

function databasen(poster: readonly Dealerpost[], raderas: readonly Dealerrest[] = []): Tx {
  const SVAR: [RegExp, () => readonly object[]][] = [
    [/^SELECT d\.id, d\.label AS namn, d\.kind AS slag, CASE d\.status /, () => poster],
    [/^WITH borta AS /, () => raderas],
  ];
  return {
    lage: 'las',
    async query<R extends Rad>(sql: string) {
      const enkel = sql.replaceAll(/\s+/g, ' ').trim();
      const svara = SVAR.find(([monster]) => monster.test(enkel))?.[1];
      assert.ok(svara, `okänd fråga: ${enkel}`);
      const rows = svara() as unknown as R[];
      return { rows, rowCount: rows.length, command: 'SELECT' };
    },
  } as Tx;
}

/** Scouts chef har inte person.radera. Chefen når inte sidan, men är en roll som finns. */
const UTAN_RATTEN = { slag: 'scout', namn: 'Prov', roll: 'chief', vy: 'chef' } as unknown as AktorFor<'scout'>;

async function rita(poster: readonly Dealerpost[], { raderas = [], aktor }: { raderas?: readonly Dealerrest[]; aktor?: AktorFor<'scout'> } = {}) {
  const { data, html } = await (await oppnaSida<Dealerunderlag>(new URL('../page.tsx', import.meta.url), databasen(poster, raderas), aktor))('');
  const sidan = html.slice(html.indexOf('<h1'));
  const text = sidan.replaceAll(/<[^>]*>/g, ' ').replaceAll(/\s+/g, ' ');
  // Gäller varje läge: inget id och inget om versioner i det som går att läsa, och heller inte i det som skärmläsaren läser.
  const last = `${text} ${[...sidan.matchAll(/aria-label="([^"]*)"/g)].map(([, ett]) => ett).join(' ')}`;
  assert.doesNotMatch(last, /version|[0-9a-f]{8}-[0-9a-f]{4}/i);
  return { data, html: sidan, text, kort: dealerkorten(data, null) };
}
/** Kortet med namnet, som det är ritat. */
const kortet = (html: string, namn: string): string => html.split('<article').find((del) => del.includes(`>${namn}</h3>`)) ?? assert.fail(`inget kort för ${namn}`);
const finns = (html: string, ...vad: readonly string[]): boolean[] => vad.map((ett) => html.includes(ett));
const KNAPPARNA = [ord.taUr, ord.taTillbaka, ord.radera.knapp] as const;

test('i listan: slaget, läget, var dealern finns och de två knapparna, också för ett bygge som inte blev klart', async () => {
  const { html, text, kort } = await rita([dealer(1), dealer(2, { slag: 'film', scener: [UTKAST] }), dealer(3, { lage: 'utkast' })]);
  assert.deepEqual(kort.map(({ rad, hinder }) => [rad, hinder]), [
    ['Docka. Används inte.', null], ['Filmdealer. Finns i 1 scen.', null], ['Docka. Används inte.', null],
  ]);
  for (const { namn, rad, lage } of kort) {
    const ett = kortet(html, namn);
    assert.deepEqual(finns(ett, `>${ord.lagen[lage]}<`, rad, ...KNAPPARNA), [true, true, true, false, true], namn);
  }
  assert.deepEqual(kort[1]!.utkast, [UTKAST.namn]);
  assert.deepEqual(finns(text, ord.tomt, ord.raderas.rubrik, ord.urListanRad), [false, false, false]);
});

test('bilden: en privat fil genom studions rutt, en publik ur lagret, och annars en ritad', async (t) => {
  const bild = (store: 'blob' | 'public') => ({ id: id(51), store, path: 'filmklipp/prov.webp' });
  const poster = [dealer(1, { bild: bild('blob') }), dealer(2, { bild: bild('public') }), dealer(3), dealer(4, { slag: 'film' })];
  const innan = process.env.FILVARD;
  t.after(() => (innan === undefined ? delete process.env.FILVARD : (process.env.FILVARD = innan)));
  process.env.FILVARD = 'lagret.example.test';
  const { html } = await rita(poster);
  const kallor = poster.map(({ namn }) => /<img[^>]* src="([^"]*)"/.exec(kortet(html, namn))?.[1] ?? null);
  assert.deepEqual(kallor, [`/studio/api/fil/${id(51)}`, 'https://lagret.example.test/filmklipp/prov.webp', null, null]);
  for (const [nr, slag] of [[3, 'docka'], [4, 'film']] as const) assert.match(kortet(html, `Provdealer ${nr}`), new RegExp(`<svg[^>]* aria-label="${ord.slag[slag]}"`));
  // Utan lagrets värd går en publik bild inte att hämta. Då ritas dealern, och ingen trasig bild visas.
  delete process.env.FILVARD;
  assert.doesNotMatch(kortet((await rita(poster)).html, 'Provdealer 2'), /<img/);
});

test('ur listan: kortet står i sitt eget avsnitt, säger att spelen fortsätter och har Ta tillbaka', async () => {
  const { html, text, kort } = await rita([dealer(1, { lage: 'ur-listan' }), dealer(2)]);
  assert.ok(text.indexOf('Provdealer 2') < text.indexOf('Provdealer 1'), 'under de andra');
  assert.ok(html.indexOf(`>${ord.urListan}</h2>`) < html.indexOf('>Provdealer 1</h3>'));
  assert.deepEqual(finns(kortet(html, 'Provdealer 1'), ord.urListanRad, ...KNAPPARNA), [true, false, true, true]);
  assert.deepEqual(finns(kortet(html, 'Provdealer 2'), ord.urListanRad, ...KNAPPARNA), [false, true, false, true]);
  // Den andra är ensam klar, men steg 5 lägger aldrig ut den.
  assert.deepEqual(kort.map(({ enda }) => enda), [false, false]);
});

test('bara Standarddealern är den enda som går att lägga ut, hur många dockor som än är klara, och bara när den är klar', async () => {
  const standard = (lage: Dealerpost['lage'], scener: readonly Dealerscen[] = []): Dealerpost => dealer(2, { id: STANDARDDEALERN, lage, scener });
  const svaren = async (en: Dealerpost) => (await rita([dealer(1), en, dealer(3, { slag: 'film' })])).kort.map(({ fragarForst, enda }) => [fragarForst, enda]);
  // Utan en låst scen frågar Ta ur listan ändå, för annars syns varningen aldrig.
  for (const scener of [[LAST], []]) assert.deepEqual(await svaren(standard('klar', scener)), [[false, false], [true, true], [false, false]]);
  // Redan ur listan, eller inte godkänd: ingen annan tar över varningen.
  for (const lage of ['ur-listan', 'utkast'] as const) assert.deepEqual(await svaren(standard(lage)), [[false, false], [false, false], [false, false]], lage);
});

test('låst av ett spel: hindret bär spelet, bolaget och scenen, och Ta ur listan frågar först', async () => {
  const { html, kort } = await rita([dealer(1, { scener: [LAST, UTKAST] }), dealer(2), dealer(3, { scener: [UTKAST] })]);
  assert.match(html, /Docka\. Finns i 2 scener och 1 spel\./);
  assert.deepEqual(kort.map(({ fragarForst }) => fragarForst), [true, false, false]);
  assert.deepEqual(kort.map(({ hinder }) => hinder), [
    { slag: 'scener', scener: [{ id: LAST.id, namn: LAST.namn }], spel: [{ id: id(31), ...SPELET }] }, null, null,
  ]);
  const rutorna = kort.map(({ hinder, utkast }) => raderingensFoljder(hinder, [...utkast, ...utkast]));
  // Med ett hinder säger rutan inget om vad som försvinner, för inget gör det.
  assert.deepEqual(rutorna, [
    [ord.radera.last], [ord.radera.allt, ord.radera.slutgiltigt], [ord.radera.allt, ord.radera.utkast(UTKAST.namn), ord.radera.slutgiltigt],
  ]);
});

test('en dealer med en person raderas bara med personen, också när en låst scen har den', async () => {
  const { kort } = await rita([dealer(1, { medPerson: true }), dealer(2, { medPerson: true, scener: [LAST] })]);
  assert.deepEqual(kort.map(({ hinder }) => hinder), [{ slag: 'person' }, { slag: 'person' }]);
  for (const { hinder, utkast } of kort) assert.deepEqual(raderingensFoljder(hinder, utkast), [ord.radera.medPerson]);
});

test('raderas: slaget och hur många filer som är borta, utan namn och utan knappar', async () => {
  const raderas: readonly Dealerrest[] = [{ id: id(61), slag: 'docka', totalt: 3, kvar: 2 }, { id: id(62), slag: 'film', totalt: 1, kvar: 1 }];
  const { html, text } = await rita([], { raderas });
  assert.match(text, /Raderas Filerna tas bort av sig själva inom ett par dygn\. Raderad docka 1 av 3 filer är borta\. Raderad filmdealer 0 av 1 fil är borta\. ?$/);
  assert.deepEqual(finns(html, ord.tomt, ...KNAPPARNA), [true, false, false, false]);
  // Raderad: när filerna är borta ger dörren ingen rad, och då säger sidan inget om den.
  assert.deepEqual(finns((await rita([])).html, ord.tomt, ord.raderas.rubrik), [true, false]);
});

test('utan person.radera finns varken Radera dealern eller något om spelen, och Ta ur listan finns kvar', async () => {
  const poster = [dealer(1, { scener: [LAST] })];
  const med = await rita(poster);
  assert.deepEqual(finns(med.html, ord.radera.knapp, '1 spel'), [true, true]);
  const utan = await rita(poster, { aktor: UTAN_RATTEN });
  assert.deepEqual(finns(utan.html, ord.radera.knapp, '1 spel', ord.taUr), [false, false, true]);
  assert.equal(utan.data.farRadera, false);
  for (const namn of Object.values(SPELET)) assert.ok(!`${JSON.stringify(utan.data)} ${utan.html}`.includes(namn), namn);
});

test('orden: ett och flera, och bara det som finns', () => {
  const fall = [[0, 0, 'Används inte.'], [1, 0, 'Finns i 1 scen.'], [2, 1, 'Finns i 2 scener och 1 spel.'], [1, 3, 'Finns i 1 scen och 3 spel.']] as const;
  for (const [scener, spel, rad] of fall) assert.equal(ord.finns(scener, spel), rad);
  assert.deepEqual([0, 1, 3].map((filer) => ord.radera.raderad('Provdealer A', filer)), [
    'Provdealer A är raderad.', 'Provdealer A är raderad. 1 fil tas bort inom ett par dygn.', 'Provdealer A är raderad. 3 filer tas bort inom ett par dygn.',
  ]);
});
