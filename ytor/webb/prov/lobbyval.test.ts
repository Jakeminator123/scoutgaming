// Valet i adressen, och skillnaden mellan tomt, okänt och fel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PubliceringsFel } from '@scout/grund-publicering';
import { lasEgenlobby, type Lobbykalla } from '../app/lobby/katalog.ts';
import { efterUtloggning, egenvag, lobbyvag, valj } from '../app/lobby/lobbyval.ts';

const kalla = (bolagslobby: Lobbykalla['bolagslobby']): Lobbykalla => ({ bolagslista: async () => assert.fail('bolagets lobby läser aldrig listan'), bolagslobby, finns: async () => true });
const egen = (slug: string, fran: Lobbykalla) => lasEgenlobby(slug, new URLSearchParams(), fran);
const tom = (slug: string) => ({ bolag: { slug, namn: 'Provbolaget' }, spel: [] });
/** Sidornas kod. De ritas inte i proven, så kopplingen läses här. */
const kod = (fil: string) => readFileSync(join(import.meta.dirname, '../app', fil), 'utf8');

test('bolagets lobby frågar bara efter sitt eget bolag, och ett svar för ett annat blir fel', async (t) => {
  t.mock.method(console, 'error', () => {});
  const fragade: string[] = [];
  assert.equal((await egen('alpha', kalla(async (slug) => { fragade.push(slug); return tom(slug); }))).lage, 'klar');
  assert.deepEqual(fragade, ['alpha']);
  assert.deepEqual(await egen('alpha', kalla(async () => tom('beta'))), { lage: 'fel' });
});

test('tomt, okänt och fel är tre olika svar, och fel form frågar aldrig databasen', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const kastar = (fel: unknown) => kalla(async () => { throw fel; });
  assert.equal((await egen('alpha', kalla(async (slug) => tom(slug)))).lage, 'klar');
  assert.deepEqual(await egen('alpha', kastar(new PubliceringsFel('saknas'))), { lage: 'saknas' });
  assert.equal(logg.mock.callCount(), 0);
  // Bara publiceringens eget saknas räknas. Allt annat är ett fel, också det som ser likadant ut.
  for (const fel of [new PubliceringsFel('lagring'), new PubliceringsFel('nekad'), new Error('saknas'), { kod: 'saknas' }]) {
    assert.deepEqual(await egen('alpha', kastar(fel)), { lage: 'fel' }, String(fel));
  }
  for (const slug of ['Alpha', 'al/pha', '%61lpha', 'chef', 'lobby', '', 'favicon.ico']) {
    assert.deepEqual(await egen(slug, kalla(async () => assert.fail('frågade databasen'))), { lage: 'saknas' }, slug);
  }
});

test('adressen får bara valet, aldrig något annat som råkar följa med', () => {
  assert.equal(lobbyvag(), '/lobby');
  assert.equal(lobbyvag({ bolag: 'alpha' }), '/lobby?bolag=alpha');
  assert.equal(lobbyvag({ bolag: 'alpha', bord: 'salongen' }), '/lobby?bolag=alpha&bord=salongen');
  assert.equal(lobbyvag({ bord: 'salongen' }), '/lobby');
  const mer = { bolag: 'alpha', bord: 'a&till=x', till: 'https://prov.example', dealer: 'x', bakgrund: 'y' };
  assert.equal(lobbyvag(mer), '/lobby?bolag=alpha&bord=a%26till%3Dx');
  assert.equal(egenvag('alpha'), '/alpha');
  assert.equal(egenvag('alpha', 'salongen'), '/alpha?bord=salongen');
  assert.throws(() => egenvag('chef'), RangeError);
});

test('efter Logga ut är man kvar i bolagets egen lobby, och från Scouts lobby går man till startsidan', () => {
  assert.equal(efterUtloggning({ slug: 'alpha' }), '/alpha');
  assert.equal(efterUtloggning(), '/');
  for (const slug of ['chef', '/ond.exempel.invalid', 'alpha?till=x', '']) assert.throws(() => efterUtloggning({ slug }), RangeError, slug);
  // Ramen är densamma i båda lobbyerna. Den räknar hemmet en gång, och märket i huvudet och Logga ut leder dit.
  const ramen = kod('lobby/lobbyskal.tsx');
  assert.match(ramen, /const \{ sprak, bolag \} = huvud;\s+const hem = efterUtloggning\(bolag, egen\);/);
  assert.match(ramen, /<Spelarhuvud \{\.\.\.huvud\} hem=\{hem\} loggaUt=\{<Utloggning yta="player" till=\{hem\} /);
});

test('går bolagets lobby inte att läsa är hemmet ändå bolagets adress, och ett led som inte går att pröva ger startsidan', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await egen('alpha', kalla(async () => { throw new Error('nere'); })), { lage: 'fel' });
  // Inget bolag är läst. Hemmet byggs ur adressens eget led, och utan ledet var det Scouts startsida.
  assert.equal(efterUtloggning(undefined, 'alpha'), '/alpha');
  assert.equal(efterUtloggning(undefined), '/');
  // Det som servern läste går före ledet.
  assert.equal(efterUtloggning({ slug: 'alpha' }, 'beta'), '/alpha');
  const oprovbara = [
    '', 'chef', 'lobby', 'logga-in', 'api', 'Alpha', 'al pha', '/alpha', '/ond.exempel.invalid', '//ond.exempel.invalid', 'ond.exempel.invalid',
    'alpha/beta', 'alpha?till=x', 'alpha#x', '..', '%61lpha', '\\ond', 'javascript:alert(1)', 'a'.repeat(64),
  ];
  for (const led of oprovbara) assert.equal(efterUtloggning(undefined, led), '/', led);

  // Sidan ger ledet bara där bolaget inte gick att läsa. Ett bolag som inte finns är Sidan finns inte, och den leder till startsidan.
  assert.deepEqual(await egen('finns-inte', kalla(async () => { throw new PubliceringsFel('saknas'); })), { lage: 'saknas' });
  const sidan = kod('[bolag]/page.tsx');
  assert.match(sidan, /if \(svar\.lage === 'saknas'\) notFound\(\);\s+if \(svar\.lage !== 'klar'\) \{[^}]*<Lobbybesked [^>]*tillbaka=\{egenvag\(slug, bord \?\? undefined\)\} egen=\{slug\} \/>;/);
  assert.match(kod('not-found.tsx'), /href="\/"/);
  // Knappen till Scouts startsida visas bara där hemmet är startsidan.
  assert.match(kod('lobby/lobbyskal.tsx'), /\{efterUtloggning\(ram\.bolag, ram\.egen\) === '\/' \? \(\s*<Lankknapp href="\/"/);
  assert.match(kod('../delar/spelarhuvud.tsx'), /<Link href=\{hem\} /);
});

test('en ensam rad är förvald, men aldrig i stället för en som inte finns', () => {
  const val = (rader: string[], begard: string | null) => valj(rader, begard, (rad) => rad);
  assert.deepEqual(val(['a'], null), { valt: 'a', trasig: false });
  assert.deepEqual(val(['a', 'b'], null), { valt: null, trasig: false });
  assert.deepEqual(val([], null), { valt: null, trasig: false });
  assert.deepEqual(val(['a', 'b'], 'b'), { valt: 'b', trasig: false });
  for (const rader of [['a'], ['a', 'b'], []]) assert.deepEqual(val(rader, 'c'), { valt: null, trasig: true });
});
