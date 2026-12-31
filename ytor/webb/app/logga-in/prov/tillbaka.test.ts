// Vart en inloggad går. En adress utifrån får aldrig leda till en annan värd, en annan yta eller en sida som inte finns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Roll, vyerFor, ytaFor } from '@scout/grund-konton/regler';
import { SIDOR, type Sidrad } from '../../../sidor.ts';
import { avgorLage, type Inloggad, landning, start } from '../tillbaka.ts';

const konto = (roll: Roll): Inloggad => ({ yta: ytaFor(roll)!, vyer: vyerFor(roll) });
const ROLLER: readonly Roll[] = ['admin', 'chief', 'developer', 'operator', 'player'];
const RADER: readonly Sidrad[] = SIDOR;
/** Lobbyn byggs i ett annat led. Provet håller både före och efter. */
const SPELARENS = RADER.some(({ vag, kommer }) => vag === '/lobby' && !kommer) ? '/lobby' : '/';
const STARTER: Readonly<Record<Roll, string>> = {
  admin: '/logga-in/roll', chief: '/chef', developer: '/logga-in/roll', operator: '/spelbolag', player: SPELARENS,
};

const OPPEN = { studion: true };
const STANGD = { studion: false };
/** Utvecklaren har bara en vy, och går direkt till studion när den är öppen. */
const MED_STUDION: Readonly<Record<Roll, string>> = { ...STARTER, developer: '/studio' };

test('varje kontotyp har sin egen start, och en vy som inte är byggd ger rollvalet', () => {
  for (const roll of ROLLER) assert.equal(start(konto(roll), STANGD), STARTER[roll], roll);
  for (const roll of ROLLER) assert.equal(start(konto(roll), OPPEN), MED_STUDION[roll], roll);
  // Ett Scoutkonto utan en enda vy får aldrig chefens sida.
  for (const oppet of [OPPEN, STANGD]) assert.equal(start({ yta: 'scout', vyer: [] }, oppet), '/logga-in/roll');
});

test('återvägen går till sidan som kontot får se, byggd ur listan', () => {
  const fall: [Roll, string, string][] = [
    ['admin', '/chef', '/chef'],
    ['chief', '/chef?okand=1&till=https://ond.exempel.invalid', '/chef'],
    ['operator', '/spelbolag', '/spelbolag'],
    ['operator', '/spelbolag/provbolaget', '/spelbolag/provbolaget'],
    ['operator', '/spelbolag/provbolaget?nyckel=x', '/spelbolag/provbolaget'],
    // Rapporten och översikten, med dagarna och valutan kvar.
    ['operator', '/spelbolag/nord/rapport', '/spelbolag/nord/rapport'],
    ['operator', '/spelbolag/nord/rapport?dagar=30&valuta=EUR&nyckel=x', '/spelbolag/nord/rapport?dagar=30&valuta=EUR'],
    ['chief', '/chef?dagar=30&valuta=EUR', '/chef?dagar=30&valuta=EUR'],
    ['chief', '/chef/konton?sok=prov&nyckel=x', '/chef/konton?sok=prov'],
    ['player', '/provbolaget/blackjack/kvallsbordet', '/provbolaget/blackjack/kvallsbordet'],
    ['player', '/provbolaget/blackjack/kvallsbordet?nyckel=x', '/provbolaget/blackjack/kvallsbordet'],
    // Lobbyerna, med valet kvar.
    ['player', '/lobby?bolag=provbolaget&bord=kvallsbordet', '/lobby?bolag=provbolaget&bord=kvallsbordet'],
    ['player', '/provbolaget?bord=kvallsbordet&nyckel=x', '/provbolaget?bord=kvallsbordet'],
  ];
  for (const [roll, till, vantat] of fall) assert.equal(landning(konto(roll), till, STANGD), vantat, `${roll} ${till}`);
});

const ONDA: readonly (string | null)[] = [
  null, '', ' ', 'chef', '?till=/chef', '#',
  // En annan värd.
  'https://ond.exempel.invalid', 'https://ond.exempel.invalid/chef', '//ond.exempel.invalid', '//ond.exempel.invalid/chef',
  '///ond.exempel.invalid', '/\\ond.exempel.invalid', '\\\\ond.exempel.invalid', '\\/ond.exempel.invalid', '/chef\\', '/\t/ond.exempel.invalid',
  '\n//ond.exempel.invalid', 'javascript:alert(1)', 'data:text/html,x', 'http:/chef', '/ond@exempel.invalid',
  // En väg som kan läsas på två sätt.
  '//chef', '/chef/', '/chef//', '/spelbolag//provbolaget', '/chef/..', '/./chef', '/visning/../chef', '/spelbolag/..', '/spelbolag/.',
  '/%63hef', '/spelbolag/%2e%2e', '/spelbolag/%2F%2Fond.exempel.invalid', '/spelbolag/nord%00', '/chef%0d%0aLocation:x',
  ' /chef', '/chef ', '/chef\n', '/chef\u0000', '/spelbolag/nord\u200b', '/spelbolag/nord\u2028', '/CHEF',
  '/chef#del', '/chef?a=1#del', '/spelbolag/nord#//ond.exempel.invalid',
  // Dubbla sökfrågor och för långt.
  '/chef?a=1&a=2', '/chef?a=1&%61=2', '/provbolaget/blackjack/kvallsbordet?a=1&a=2', `/chef?a=${'x'.repeat(1000)}`,
  // Okänd sida, en sida som kommer, inloggningen själv och förhandsvisningen.
  '/chef/okand', '/spelbolag/nord/okand',
  '/', '/logga-in', '/logga-in?till=/chef', '/logga-in/roll', '/logga-in/valj-losenord?t=x', '/visning', '/visning/nytt-spel', '/visning/studio/scen',
  '/api/halsa', '/api/konto/logga-ut', '/_next/static/x',
  // Ett namn som inget bolag och inget spelbord kan ha.
  '/spelbolag/Nord', '/spelbolag/chef', '/spelbolag/a--b', '/spelbolag/-nord', `/spelbolag/${'a'.repeat(64)}`, '/spelbolag/[bolag]',
  '/chef/blackjack/kvallsbordet', '/provbolaget/okant/kvallsbordet', '/provbolaget/blackjack/Bord', '/provbolaget/blackjack/kvallsbordet/',
];

// Allt som inte är ett rent steg i studion.
const ONDA_I_STUDION = [
  '/studio/', '/studio//', '/studio//ond.exempel.invalid', '//studio', '/studio/4-gra-studio/', '/studio//4-gra-studio',
  '/studio/..', '/studio/../chef', '/studio/.', '/studio/%2e%2e', '/studio/%34-gra-studio', '/studio/a%2Fb', '/studio\\ond.exempel.invalid', '/studio/a\\b',
  '/studio?', '/studio?a=1', '/studio/4-gra-studio?till=//ond.exempel.invalid', '/studio/4-gra-studio#del', '/studio/4-Gra', '/Studio', '/studio/grå', '/studio/a_b', '/studio/a.js',
  '/studio/a b', ' /studio', '/studio ', '/studio\n', '/studio/a\n', '/studio\t', '/studio/a\u0000', 'studio', '/studio@ond.exempel.invalid', `/studio/${'a'.repeat(1000)}`,
];

test('återvägen till studion kräver vyn Utvecklare, en ren adress och att studion är öppen', () => {
  for (const till of ['/studio', '/studio/4-gra-studio', '/studio/bibliotek/rorelser-2']) {
    for (const roll of ROLLER) {
      const far = roll === 'admin' || roll === 'developer';
      assert.equal(landning(konto(roll), till, OPPEN), far ? till : STARTER[roll], `${roll} ${till}`);
      assert.equal(landning(konto(roll), till, STANGD), STARTER[roll], `${roll} ${till}`);
    }
  }
  for (const roll of ROLLER) {
    for (const till of [...ONDA_I_STUDION, ...ONDA]) assert.equal(landning(konto(roll), till, OPPEN), MED_STUDION[roll], `${roll} ${JSON.stringify(till)}`);
    // Inte studion, utan ett namn som ett bolags egen lobby kan ha.
    assert.equal(landning(konto(roll), '/studion', OPPEN), roll === 'player' ? '/studion' : MED_STUDION[roll], roll);
  }
});

test('utloggad på väg till studion får formuläret, och den som är inne som Scout går vidare', () => {
  const lage = (till: string | null, studion: boolean, ...roller: Roll[]) => avgorLage({ klar: true, till, inne: roller.map(konto), studion });
  const steg = '/studio/4-gra-studio';
  assert.deepEqual(lage(steg, true), { slag: 'formular' });
  assert.deepEqual(lage(steg, true, 'operator'), { slag: 'formular' });
  assert.deepEqual(lage(steg, true, 'operator', 'admin'), { slag: 'vidare', till: steg });
  assert.deepEqual(lage(steg, true, 'chief'), { slag: 'vidare', till: '/chef' });
  assert.deepEqual(lage(null, true, 'developer'), { slag: 'vidare', till: '/studio' });
  assert.deepEqual(lage(steg, false, 'developer'), { slag: 'vidare', till: '/logga-in/roll' });
});

test('allt annat ger kontots start, vem som än loggar in', () => {
  for (const roll of ROLLER) {
    for (const till of ONDA) {
      assert.equal(landning(konto(roll), till, STANGD), STARTER[roll], `${roll} ${JSON.stringify(till)}`);
      const lage = avgorLage({ studion: false, klar: true, till, inne: [konto(roll)] });
      if (lage.slag !== 'formular') assert.deepEqual(lage, { slag: 'vidare', till: STARTER[roll] }, `${roll} ${JSON.stringify(till)}`);
    }
  }
});

test('en annan ytas sida, eller en vy som kontot saknar, ger kontots start', () => {
  const sidor: [string, readonly Roll[]][] = [
    ['/chef', ['admin', 'chief']],
    ['/spelbolag', ['operator']],
    ['/spelbolag/provbolaget', ['operator']],
    ['/spelbolag/provbolaget/rapport', ['operator']],
    ['/provbolaget/blackjack/kvallsbordet', ['player']],
    ['/lobby', ['player']],
    ['/provbolaget', ['player']],
  ];
  for (const [till, far] of sidor) {
    for (const roll of ROLLER) assert.equal(landning(konto(roll), till, STANGD), far.includes(roll) ? till : STARTER[roll], `${roll} ${till}`);
  }
});

test('utan inställningar är sidan stängd, och utan giltig session visas formuläret', () => {
  assert.deepEqual(avgorLage({ studion: false, klar: false, till: '/chef', inne: [konto('chief')] }), { slag: 'stangt' });
  assert.deepEqual(avgorLage({ studion: false, klar: false, till: null, inne: [] }), { slag: 'stangt' });
  for (const till of [null, '/chef', '//ond.exempel.invalid']) assert.deepEqual(avgorLage({ studion: false, klar: true, till, inne: [] }), { slag: 'formular' });
});

test('den som är inloggad går vidare, men på en annan ytas sida visas formuläret', () => {
  const lage = (till: string | null, ...roller: Roll[]) => avgorLage({ studion: false, klar: true, till, inne: roller.map(konto) });
  assert.deepEqual(lage('/chef', 'chief'), { slag: 'vidare', till: '/chef' });
  assert.deepEqual(lage('/chef', 'chief', 'operator'), { slag: 'vidare', till: '/chef' });
  // Den andra inloggningen räknas när sidan är dess.
  assert.deepEqual(lage('/spelbolag/nord', 'chief', 'operator'), { slag: 'vidare', till: '/spelbolag/nord' });
  assert.deepEqual(lage('/spelbolag/nord', 'chief'), { slag: 'formular' });
  assert.deepEqual(lage('/provbolaget/blackjack/kvallsbordet', 'operator'), { slag: 'formular' });
  assert.deepEqual(lage('/logga-in/roll', 'operator'), { slag: 'formular' });
  // Rätt yta men fel vy: ett nytt formulär hade inte hjälpt.
  assert.deepEqual(lage('/chef', 'developer'), { slag: 'vidare', till: '/logga-in/roll' });
  // Startsidan har ingen utloggning: en spelare utan lobby får formuläret, och kan byta konto.
  assert.deepEqual(lage(null, 'player'), SPELARENS === '/' ? { slag: 'formular' } : { slag: 'vidare', till: SPELARENS });
  assert.deepEqual(lage('/provbolaget/blackjack/kvallsbordet', 'player'), { slag: 'vidare', till: '/provbolaget/blackjack/kvallsbordet' });
  // En adress som inte duger, eller en öppen sida som ingen går tillbaka till, säger inget om ytan.
  for (const till of ['//ond.exempel.invalid/chef', '/', '/logga-in', '/visning']) assert.deepEqual(lage(till, 'operator'), { slag: 'vidare', till: '/spelbolag' }, till);
});

test('lobbyerna är spelarens: ett annat konto får formuläret, och en spelare som redan är inne kommer tillbaka dit', () => {
  for (const { studion } of [OPPEN, STANGD]) {
    const lage = (till: string, ...roller: Roll[]) => avgorLage({ klar: true, till, inne: roller.map(konto), studion });
    for (const till of ['/lobby', '/lobby?bolag=provbolaget&bord=kvallsbordet', '/provbolaget', '/provbolaget?bord=kvallsbordet']) {
      for (const roll of ROLLER.filter((en) => en !== 'player')) {
        assert.deepEqual(lage(till, roll), { slag: 'formular' }, `${roll} ${till}`);
        assert.deepEqual(lage(till, roll, 'player'), { slag: 'vidare', till }, `${roll} och spelare ${till}`);
      }
      assert.deepEqual(lage(till, 'admin', 'operator'), { slag: 'formular' }, till);
    }
  }
});
