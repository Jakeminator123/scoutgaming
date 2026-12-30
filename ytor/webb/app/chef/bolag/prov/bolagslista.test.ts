// Raderna i chefens lista och på bolagets sida, utan databas. Läsningarna prövas i prov/klick, mot databasen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import type { Ekonomirad } from '@scout/grund-planbok/rapport';
import { belopp } from '@scout/visning-utseende/belopp';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { spelrader } from '../bolaget.ts';
import { bolagsrader, medNoll, medOppna } from '../bolagslista.ts';

const bolag = (slug: string, val: Partial<Bolag> = {}): Bolag => ({
  id: `id-${slug}`, slug, namn: `Bolag ${slug}`, lage: 'active', hus: false, valuta: 'SEK', revision: 1, ...val,
});
const rad = (valuta: string, insats: number, ater: number): Ekonomirad => ({ valuta, rundor: 2, insats, ater, netto: insats - ater });
const spel = (id: string, val: Partial<Bolagetsspel> = {}): Bolagetsspel => ({
  id, operatorId: 'id-a', spel: 'blackjack', namn: `Spel ${id}`, adress: id, valuta: 'SEK', lage: 'live', pausadAv: null, version: 1, revision: 1,
  publicerat: {
    sceneId: 'scen', sceneVersion: 1, backgroundId: null, tableDesignId: null, ownTableDesignId: null, sprak: 'sv', vid: new Date(0),
    granser: { forval: 'low', minMinor: 2000, maxMinor: 70_000, sidoMaxMinor: 1000, pafyllningMinor: 1000, markerMinor: [1000] },
  },
  ...val,
});

test('läget kommer ur bolaget, och raden leder till bolagets sida med namnet i adressen', () => {
  const rader = bolagsrader([{ bolag: bolag('a'), oppna: 2 }, { bolag: bolag('c', { lage: 'suspended' }), oppna: 0 }], new Map());
  assert.deepEqual(rader.map(({ namn, href, avstangt, oppna }) => [namn, href, avstangt, oppna]), [
    ['Bolag a', '/chef/bolag/a', false, '2'],
    ['Bolag c', '/chef/bolag/c', true, '0'],
  ]);
});

test('bara öppna spel räknas och sägs vara öppna, och hos ett avstängt bolag är inget det', () => {
  const [a, b] = [bolag('a'), bolag('b')];
  const listan = medOppna([a, b], [{ bolag: a, spel: [{ spelbart: true }, { spelbart: false }, { spelbart: true }] }]);
  assert.deepEqual(listan.map(({ oppna }) => oppna), [2, 0]);

  const spelen = [spel('1'), spel('2', { lage: 'paused', pausadAv: 'scout' }), spel('3', { lage: 'draft', version: null, publicerat: null })];
  assert.deepEqual(spelrader('active', spelen).map(({ ord }) => ord), ['oppet', 'pausat_av_scout', 'inte_oppnat']);
  assert.deepEqual(spelrader('suspended', spelen).map(({ ord }) => ord), ['avstangt', 'pausat_av_scout', 'inte_oppnat']);
  assert.deepEqual(spelrader('active', spelen).map((en) => en.rad), [
    `Svenska · ${belopp(2000, 'SEK')} till ${belopp(70_000, 'SEK')}`, `Svenska · ${belopp(2000, 'SEK')} till ${belopp(70_000, 'SEK')}`, null,
  ]);
});

test('ett resultat som inte gick att läsa är aldrig 0, och inga rundor är 0 i bolagets valuta', () => {
  const listan = [{ bolag: bolag('a', { valuta: 'EUR' }), oppna: 1 }];
  assert.equal(bolagsrader(listan, null)[0]?.resultat, null);
  assert.deepEqual(bolagsrader(listan, new Map())[0]?.resultat, [belopp(0, 'EUR')]);
  assert.deepEqual(medNoll([], 'EUR'), [{ valuta: 'EUR', rundor: 0, insats: 0, ater: 0, netto: 0 }]);
});

test('två valutor är två rader, och varje bolag får bara sina egna', () => {
  const listan = [{ bolag: bolag('a'), oppna: 1 }, { bolag: bolag('b'), oppna: 1 }];
  const rader = bolagsrader(listan, new Map([['id-a', [rad('EUR', 500, 700), rad('SEK', 12_345, 0)]], ['id-b', [rad('SEK', 100, 0)]]]));
  assert.deepEqual(rader.map(({ resultat }) => resultat), [[belopp(-200, 'EUR'), belopp(12_345, 'SEK')], [belopp(100, 'SEK')]]);
});
