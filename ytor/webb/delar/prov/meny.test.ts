import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hittaSida } from '../../adress.ts';
import { SIDOR, type Sidrad } from '../../sidor.ts';
import { menyFor } from '../meny.ts';

const APP = join(import.meta.dirname, '../../app');
const RADER: readonly Sidrad[] = SIDOR;
const NYTT_SPEL = '/spelbolag/[bolag]/nytt';
const kort = (meny: ReturnType<typeof menyFor>) => meny.map(({ namn, href, aktuell, kommer }) => [namn, href, aktuell, kommer]);

test('chefens meny är Översikt, Bolag och Konton, och det som inte är byggt är märkt', () => {
  assert.deepEqual(kort(menyFor('chef', '/chef')), [
    ['Översikt', '/chef', true, false],
    ['Bolag', '/chef/bolag', false, false],
    ['Konton', '/chef/konton', false, false],
  ]);
});

test('varje sida hos chefen märker det menyval som den hör till, också ett bolags egen sida', () => {
  const sidor = readdirSync(APP, { recursive: true, encoding: 'utf8' }).map((fil) => fil.replaceAll('\\', '/')).filter((fil) => /^chef\/(?:.*\/)?page\.tsx$/.test(fil));
  assert.ok(sidor.includes('chef/bolag/[bolag]/page.tsx'));
  for (const fil of sidor) {
    const aktuell = /menyFor\('chef', '([^']+)'\)/.exec(readFileSync(join(APP, fil), 'utf8'))?.[1] ?? assert.fail(fil);
    const markta = menyFor('chef', aktuell).filter((val) => val.aktuell).map(({ href }) => href);
    assert.deepEqual(markta, [`/${fil.split('/').slice(0, -1).slice(0, 2).join('/')}`], fil);
  }
});

test('bolagets meny är Spel, Rapport och Team, med bolagets namn i adressen', () => {
  assert.deepEqual(kort(menyFor('spelbolag', '/spelbolag/[bolag]', 'nord')), [
    ['Spel', '/spelbolag/nord', true, false],
    ['Rapport', '/spelbolag/nord/rapport', false, false],
    ['Team', '/spelbolag/nord/team', false, false],
  ]);
});

test('varje menyval är en egen sida i listan, på menyns egen yta, och ingen huvudsida saknas', () => {
  for (const { meny, yta, rot } of [
    { meny: menyFor('chef', '/chef'), yta: 'scout', rot: '/chef' },
    { meny: menyFor('spelbolag', '/spelbolag/[bolag]', 'nord'), yta: 'operator', rot: '/spelbolag/[bolag]' },
  ]) {
    const vagar = meny.map(({ href, kommer }) => {
      const rad = hittaSida(href)?.rad;
      assert.ok(rad && rad.skydd !== 'oppen' && rad.skydd.yta === yta, `${href} saknas i sidor.ts, eller hör till en annan yta`);
      assert.equal(kommer, rad.kommer === true, href);
      return rad.vag;
    });
    // En sida ett led under ytans första hör hemma i menyn. Djupare sidor nås därifrån. Nytt spel nås med länken på Era spel.
    const huvudsidor = RADER.map(({ vag }) => vag)
      .filter((vag) => vag === rot || (vag.startsWith(`${rot}/`) && !vag.slice(rot.length + 1).includes('/')) && vag !== NYTT_SPEL);
    assert.deepEqual(vagar.sort(), huvudsidor.sort());
  }
});
