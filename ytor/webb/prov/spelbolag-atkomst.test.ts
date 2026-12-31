// Vägen in till ett bolag, läst ur koden. Själva svaren prövas mot en databas i prov/klick/startat/sidan/bolagsgrans.test.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bolagsrollHarRatt } from '@scout/grund-bolag/behorighet';
import { RATTER, type Ratt } from '@scout/grund-konton/regler';
import { menyFor } from '../delar/meny.ts';

const WEBBEN = join(import.meta.dirname, '..');
/** All kod i webben utom proven, med snedstreck i vägen. Kommentarer räknas inte. */
const KOD = new Map(
  readdirSync(WEBBEN, { recursive: true, encoding: 'utf8' })
    .map((fil) => fil.replaceAll('\\', '/'))
    .filter((fil) => /\.tsx?$/.test(fil) && !/(?:^|\/)(?:node_modules|\.next|prov)\//.test(fil))
    .map((fil) => [fil, readFileSync(join(WEBBEN, fil), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')]),
);
const under = (rot: string) => [...KOD].filter(([fil]) => fil.startsWith(rot));
/** Sidor och rutter för ett enda bolag i bolagets yta. */
const INGANGAR = [...under('app/spelbolag/[bolag]/'), ...under('app/api/spelbolag/[bolag]/')].filter(([fil]) => /\/(?:page|route)\.tsx?$/.test(fil));

test('varje sida och rutt för ett bolag går genom medBolag, med en rätt som finns', () => {
  assert.ok(INGANGAR.some(([fil]) => fil === 'app/spelbolag/[bolag]/page.tsx'));
  for (const [fil, kod] of INGANGAR) {
    const ratter = [...kod.matchAll(/\bmedBolag(?:<[^(]*>)?\(\s*'([^']+)'/g)].map(([, ratt]) => ratt as Ratt);
    assert.ok(ratter.length > 0, `${fil} anropar inte medBolag`);
    for (const ratt of ratter) assert.ok(RATTER.includes(ratt), `${fil}: ${ratt}`);
    // Sidans egen läsning, skyddadSidas tredje argument, börjar med prövningen.
    if (fil.endsWith('page.tsx')) assert.match(kod, /\n {2}medBolag(?:<[^(]*>)?\([^\n]*\),?\n\);/, `${fil}: sidans läsning är inte medBolag`);
  }
});

test('bara delar/med-bolag.ts hämtar bolagBakom, och ingen i bolagets yta läser bolaget ur adressen själv', () => {
  assert.deepEqual([...KOD].filter(([, kod]) => /\bbolagBakom\b/.test(kod)).map(([fil]) => fil), ['delar/med-bolag.ts']);
  for (const [fil, kod] of [...under('app/spelbolag/'), ...under('app/api/spelbolag/')]) {
    assert.doesNotMatch(kod, /\b(?:kravBehorighet|hittaBolag|lasBolagen|lasBolag)\b/, fil);
  }
});

test('bara publicera.ts skapar ett spel eller en version eller byter namn, och bara den läser bordets egna regler', () => {
  for (const ord of [/\bskapaSpel\b/, /\bpubliceraVersion\b/, /@scout\/spel-blackjack\/spelbord'/, /\bbytNamn\b/]) {
    assert.deepEqual([...KOD].filter(([, kod]) => ord.test(kod)).map(([fil]) => fil), ['app/spelbolag/publicera.ts'], String(ord));
  }
});

test('chefens och bolagets sidor läser inte varandra, och delarna ingen av dem', () => {
  const laser = (rot: string, mal: RegExp) =>
    under(rot).flatMap(([fil, kod]) => [...kod.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']*)'/g)]
      .map(([, vag]) => new URL(vag!, `http://prov.invalid/${encodeURI(fil)}`).pathname)
      .filter((vag) => mal.test(vag)).map((vag) => `${fil} läser ${vag}`));
  assert.ok(laser('app/chef/', /^\/delar\//).length > 0, 'importerna gick inte att läsa');
  assert.deepEqual(laser('app/chef/', /^\/(?:app|texter)\/spelbolag\//), []);
  assert.deepEqual(laser('app/spelbolag/', /^\/(?:app|texter)\/chef\//), []);
  assert.deepEqual(laser('delar/', /^\/app\/(?:chef|spelbolag)\//), []);
});

test('båda rollerna i bolaget har rätten till varje val i menyn, som därför är lika för dem', () => {
  // Ett nytt val utan rad här fäller provet.
  const RATTEN: Readonly<Record<string, Ratt>> = { '/spelbolag/prov': 'spel.lasa', '/spelbolag/prov/rapport': 'rapport.lasa', '/spelbolag/prov/team': 'team.lasa' };
  const val = menyFor('spelbolag', '/spelbolag/[bolag]', 'prov').map(({ href }) => href);
  assert.deepEqual(val.toSorted(), Object.keys(RATTEN).toSorted());
  for (const href of val) for (const roll of ['admin', 'member']) assert.ok(bolagsrollHarRatt(roll, RATTEN[href]), `${roll} ${href}`);
});
