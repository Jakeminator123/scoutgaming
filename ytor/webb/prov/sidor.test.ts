// Listan över sidor mot filerna, rätterna och namnen som ett bolag inte får ta.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { UPPTAGNA } from '@scout/grund-bolag/slug';
import { scoutHarRatt, vyerFor, type Vy } from '@scout/grund-konton/regler';
import { finns, LANKVAG, lobbyadress, SIDOR, type Sidrad, type Sidvag } from '../sidor.ts';

const APP = join(import.meta.dirname, '../app');
const RADER: readonly Sidrad[] = SIDOR;

/** Varje page.* med sin adress. En mapp inom parentes syns inte i adressen. */
const sidfiler = readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((fil) => /(?:^|[\\/])page\.[jt]sx?$/.test(fil))
  .map((fil) => {
    const led = dirname(fil).split(/[\\/]/).filter((del) => del !== '.' && !/^\(.*\)$/.test(del));
    return { vag: `/${led.join('/')}`, kod: readFileSync(join(APP, fil), 'utf8') };
  });

test('varje sida har en rad, och varje rad har en sida utom den som kommer senare', () => {
  const klara = RADER.filter(({ kommer }) => !kommer).map(({ vag }) => vag);
  assert.deepEqual(sidfiler.map(({ vag }) => vag).sort(), klara.sort());
  assert.equal(new Set(RADER.map(({ vag }) => vag)).size, RADER.length);
  for (const { vag } of RADER.filter(({ kommer }) => kommer)) assert.ok(!sidfiler.some((fil) => fil.vag === vag), `${vag} finns: ta bort kommer`);
  assert.deepEqual(RADER.find(({ vag }) => vag === LANKVAG)?.sok, ['t']);
});

test('varje sida säger sin egen adress och det skydd som listan har', () => {
  assert.ok(sidfiler.length > 0);
  for (const { vag, kod } of sidfiler) {
    const val = /^export default (oppenSida|skyddadSida)(?:<[^(]*>)?\(\s*'([^']*)'/m.exec(kod);
    const skydd = RADER.find((rad) => rad.vag === vag)?.skydd;
    assert.deepEqual(val?.slice(1), [skydd === 'oppen' ? 'oppenSida' : 'skyddadSida', vag], vag);
  }
});

test('chefens sidor är stängda för en utvecklare, och bolagets är bara bolagets', () => {
  const under = (rot: string) => RADER.filter(({ vag }) => vag === rot || vag.startsWith(`${rot}/`));
  const vyer: readonly Vy[] = ['chef', 'utvecklare'];
  assert.ok(under('/chef').length > 0 && under('/spelbolag').length > 0);
  for (const { vag, skydd } of under('/chef')) {
    assert.ok(skydd !== 'oppen' && skydd.yta === 'scout', vag);
    const valda = skydd.vy === 'valfri' ? vyer : [skydd.vy];
    assert.ok(!valda.some((vy) => scoutHarRatt('developer', vy, skydd.ratt)), `en utvecklare når ${vag}`);
    assert.ok(valda.some((vy) => scoutHarRatt('chief', vy, skydd.ratt)), `en chef når inte ${vag}`);
  }
  for (const { vag, skydd } of under('/spelbolag')) assert.deepEqual(skydd, { yta: 'operator' }, vag);
});

test('bara rollvalet säger valfri, och det går att öppna för alla Scouts roller', () => {
  const valfria = RADER.filter(({ skydd }) => skydd !== 'oppen' && skydd.yta === 'scout' && skydd.vy === 'valfri');
  assert.deepEqual(valfria.map(({ vag }) => vag), ['/logga-in/roll']);
  const [{ skydd } = assert.fail()] = valfria;
  assert.ok(skydd !== 'oppen' && skydd.yta === 'scout');
  for (const roll of ['admin', 'chief', 'developer'] as const) assert.ok(scoutHarRatt(roll, vyerFor(roll)[0], skydd.ratt), roll);

  // Ingen sida eller rutt skriver kravet själv, förbi listan.
  const webben = join(APP, '..');
  const kod = readdirSync(webben, { recursive: true, encoding: 'utf8' })
    .filter((fil) => /\.tsx?$/.test(fil) && !/(?:^|[\\/])(?:node_modules|\.next|prov)[\\/]/.test(fil))
    .filter((fil) => /vy:\s*['"]valfri['"]/.test(readFileSync(join(webben, fil), 'utf8')));
  assert.deepEqual(kod, ['sidor.ts']);
});

test('inget bolag kan heta som en adress som webben redan har', () => {
  const mappar = readdirSync(APP, { withFileTypes: true }).filter((del) => del.isDirectory() && !/^[([_@]/.test(del.name)).map(({ name }) => name);
  const forsta = RADER.map(({ vag }) => vag.split('/')[1]!).filter((led) => led !== '' && !led.startsWith('['));
  assert.ok(mappar.includes('api') && forsta.includes('chef'));
  // Studion är ett eget projekt under samma adress, så här finns varken rad eller mapp.
  assert.ok(![...mappar, ...forsta].includes('studio'));
  for (const led of new Set([...mappar, ...forsta, 'studio'])) assert.ok(UPPTAGNA.includes(led), `${led} saknas i UPPTAGNA`);
});

test('bolagets lobby är ett eget första led, aldrig en sida som webben redan har eller en trasig adress', () => {
  assert.equal(lobbyadress('provbolaget'), '/provbolaget');
  for (const slug of [...UPPTAGNA, '', 'Provbolaget', 'prov/bolaget', '../chef', '/prov.example', 'prov bolaget', 'prov?bord=x', 'a'.repeat(64)]) {
    assert.throws(() => lobbyadress(slug), RangeError, slug);
  }
});

test('bara en sida som har en fil räknas som färdig, så att ingen länk leder till en som inte finns', () => {
  for (const { vag } of SIDOR) assert.equal(finns(vag), sidfiler.some((fil) => fil.vag === vag), vag);
  assert.equal(finns('/okand' as Sidvag), false);
});
