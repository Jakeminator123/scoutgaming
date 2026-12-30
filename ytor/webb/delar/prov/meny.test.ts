import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hittaSida } from '../../adress.ts';
import { SIDOR, type Sidrad } from '../../sidor.ts';
import { menyFor } from '../meny.ts';

const RADER: readonly Sidrad[] = SIDOR;
const kort = (meny: ReturnType<typeof menyFor>) => meny.map(({ namn, href, aktuell, kommer }) => [namn, href, aktuell, kommer]);

test('chefens meny är Översikt, Bolag och Konton, och det som inte är byggt är märkt', () => {
  assert.deepEqual(kort(menyFor('chef', '/chef')), [
    ['Översikt', '/chef', true, false],
    ['Bolag', '/chef/bolag', false, true],
    ['Konton', '/chef/konton', false, true],
  ]);
});

test('bolagets meny är Spel, Rapport och Team, med bolagets namn i adressen', () => {
  assert.deepEqual(kort(menyFor('spelbolag', '/spelbolag/[bolag]', 'nord')), [
    ['Spel', '/spelbolag/nord', true, false],
    ['Rapport', '/spelbolag/nord/rapport', false, true],
    ['Team', '/spelbolag/nord/team', false, true],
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
    // En sida ett led under ytans första hör hemma i menyn. Djupare sidor nås därifrån.
    const huvudsidor = RADER.map(({ vag }) => vag).filter((vag) => vag === rot || (vag.startsWith(`${rot}/`) && !vag.slice(rot.length + 1).includes('/')));
    assert.deepEqual(vagar.sort(), huvudsidor.sort());
  }
});
