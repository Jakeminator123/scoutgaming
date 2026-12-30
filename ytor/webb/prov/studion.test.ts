import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arStudions } from '../adress.ts';
import { studionsAdress } from '../studion.ts';

const PUBLIK_ADRESS = 'https://webb.example.test';
const STUDIO = 'https://studio.example.test';

test('studion är öppen med en hel https-adress, eller localhost på den egna datorn', () => {
  for (const STUDIO_ADRESS of [STUDIO, 'https://studio.example.test:8443', 'http://localhost:4551']) {
    assert.equal(studionsAdress({ STUDIO_ADRESS, PUBLIK_ADRESS }), STUDIO_ADRESS);
  }
  assert.equal(studionsAdress({ STUDIO_ADRESS: STUDIO }), STUDIO);
  assert.equal(studionsAdress({ STUDIO_ADRESS: 'http://localhost:4551', PUBLIK_ADRESS: 'http://localhost:4550' }), 'http://localhost:4551');
});

test('en adress som saknas, är trasig eller är webbens egen håller studion stängd', () => {
  for (const STUDIO_ADRESS of [
    undefined, '', ' ', 'studio.example.test', '//studio.example.test', 'http://studio.example.test', 'http://127.0.0.1:4551', 'ftp://studio.example.test',
    'javascript:alert(1)', `${STUDIO}/`, `${STUDIO}/studio`, `${STUDIO}?a=1`, ` ${STUDIO}`, `${STUDIO}\n`, 'https://namn@studio.example.test', PUBLIK_ADRESS,
  ]) {
    assert.equal(studionsAdress({ STUDIO_ADRESS, PUBLIK_ADRESS }), null, JSON.stringify(STUDIO_ADRESS));
  }
});

test('bara /studio och det under är studions', () => {
  for (const stig of ['/studio', '/studio/', '/studio/4-gra-studio', '/studio/_next/static/a.js']) assert.ok(arStudions(stig), stig);
  for (const stig of ['/', '/studion', '/studio-2', '/Studio', '/visning/studio/3-rorelser', '/chef/studio', '//studio', '/%73tudio']) assert.ok(!arStudions(stig), stig);
});
