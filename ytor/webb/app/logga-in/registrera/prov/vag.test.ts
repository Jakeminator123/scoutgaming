import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UPPTAGNA } from '@scout/grund-bolag/slug';
import { hittaSida } from '../../../../adress.ts';
import { landning } from '../../tillbaka.ts';
import { registreringsvag } from '../vag.ts';

/** Länken i delar, så att provet inte hänger på hur tecknen kodas. */
function delar(till: string): { vag: string; fragor: Record<string, string> } {
  const lank = registreringsvag(till);
  assert.ok(lank !== null, till);
  const { pathname, searchParams, origin } = new URL(lank, 'https://prov.example');
  assert.equal(origin, 'https://prov.example');
  return { vag: pathname, fragor: Object.fromEntries(searchParams) };
}

test('Scouts lobby ger Scout, också när ett bolag är valt där', () => {
  for (const till of ['/lobby', '/lobby?bolag=provbolaget', '/lobby?bolag=provbolaget&bord=blackjack-kvall']) {
    assert.deepEqual(delar(till), { vag: '/logga-in/registrera', fragor: { till } });
  }
});

test('bolagets egen lobby ger det bolaget, och valet i lobbyn följer med', () => {
  for (const till of ['/provbolaget', '/provbolaget?bord=blackjack-kvall']) {
    assert.deepEqual(delar(till), { vag: '/logga-in/registrera', fragor: { bolag: 'provbolaget', till } });
  }
  // En sökfråga kan aldrig byta bolag, och den följer inte med.
  assert.deepEqual(delar('/provbolaget?bolag=annat-bolag'), { vag: '/logga-in/registrera', fragor: { bolag: 'provbolaget', till: '/provbolaget' } });
});

test('ett spelbord ger bolagets konto, och återvägen går till bordet utan frågor', () => {
  const bordet = '/provbolaget/blackjack/kvallsbordet';
  for (const till of [bordet, `${bordet}?bolag=annat-bolag&till=/lobby`]) {
    assert.deepEqual(delar(till), { vag: '/logga-in/registrera', fragor: { bolag: 'provbolaget', till: bordet } });
  }
  // Det som publiceringen inte godtar som ett spelbord ger ingen länk.
  for (const till of [`${bordet}/`, `${bordet}/mer`, '/provbolaget/okant/kvallsbordet', '/provbolaget/blackjack/Bord', '/provbolaget/blackjack/k', '/chef/blackjack/kvallsbordet', '/prov%62olaget/blackjack/kvallsbordet', `${bordet}#x`]) {
    assert.equal(registreringsvag(till), null, till);
  }
});

test('länken leder till en sida i listan, och återvägen i den tar spelaren tillbaka till samma lobby eller bord', () => {
  for (const till of ['/lobby', '/lobby?bolag=provbolaget&bord=kvall', '/provbolaget', '/provbolaget?bord=kvall', '/provbolaget/blackjack/kvall']) {
    const lank = registreringsvag(till)!;
    assert.deepEqual([hittaSida(lank)?.rad.vag, hittaSida(lank)?.adress], ['/logga-in/registrera', lank]);
    assert.equal(landning({ yta: 'player', vyer: [] }, delar(till).fragor.till!, { studion: false }), till);
  }
});

test('allt som varken är en lobby eller ett spelbord ger ingen länk', () => {
  const andra = [
    null, '', '/', '/logga-in', '/logga-in/registrera', '/logga-in/registrera?till=/lobby', '/chef', '/spelbolag', '/spelbolag/provbolaget',
    '/visning', '/studio', '/provbolaget/okant/kvall', '/lobby/', '/provbolaget/', '/lobby/provbolaget',
    'https://ond.example/lobby', '//ond.example', '//ond.example/lobby', '/\\ond.example', 'javascript:alert(1)', 'lobby', 'provbolaget',
    '/Provbolaget', '/prov%62olaget', '/prov bolaget', '/prov.example', '/-prov', '/lobby#x', '/provbolaget#x', `/${'a'.repeat(64)}`,
  ];
  for (const till of andra) assert.equal(registreringsvag(till), null, String(till));
  for (const namn of UPPTAGNA.filter((ett) => ett !== 'lobby')) assert.equal(registreringsvag(`/${namn}`), null, namn);
});
