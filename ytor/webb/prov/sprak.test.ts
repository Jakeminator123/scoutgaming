import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sprakFor, VAGHUVUD, valjSprak, webbsprak } from '../texter/sprak.ts';

const med = (sprak: string) => new Headers({ 'accept-language': sprak });

test('webbläsarens helst valda språk gäller, och svenska när inget passar', () => {
  const fall = {
    'en-US,en;q=0.9': 'en',
    'sv-SE,sv;q=0.9,en;q=0.8': 'sv',
    'en;q=0.5, sv;q=0.9': 'sv',
    'de-DE,de;q=0.9,en;q=0.3': 'en',
    'sv;q=0,en;q=0.1': 'en',
    'de, *;q=0.5': 'sv',
    'en;q=trasig': 'sv',
    'english': 'sv',
  };
  for (const [onskat, vantat] of Object.entries(fall)) assert.equal(valjSprak(med(onskat)), vantat, onskat);
  assert.equal(valjSprak(new Headers()), 'sv');
});

test('profilens språk går före webbläsarens', () => {
  assert.equal(valjSprak(med('en'), 'sv'), 'sv');
  assert.equal(valjSprak(med('sv'), 'en'), 'en');
});

test('där bara svenska finns är språket svenska, också för en engelsk webbläsare eller profil', () => {
  const pa = (vag: string) => new Headers({ 'accept-language': 'en', [VAGHUVUD]: vag });
  for (const vag of ['/visning', '/visning/nytt-spel', '/visning/studio/input?bord=a', '/visning/finns-inte', '/chef', '/chef?a=1', '/spelbolag/nord', '/logga-in/roll']) {
    assert.equal(valjSprak(pa(vag)), 'sv', vag);
    assert.equal(valjSprak(pa(vag), 'en'), 'sv', vag);
  }
  for (const vag of ['/', '/logga-in', '/logga-in?till=/chef', '/logga-in/rollen', '/chefen', '/finns-inte']) assert.equal(valjSprak(pa(vag)), 'en', vag);
});

test('webbläsarens språk finns kvar när en länk leder från en svensk sida', () => {
  const onskat = webbsprak(new Headers({ 'accept-language': 'en', [VAGHUVUD]: '/visning' }));
  assert.equal(sprakFor('/visning/nytt-spel', onskat), 'sv');
  assert.equal(sprakFor('/', onskat), 'en');
});
