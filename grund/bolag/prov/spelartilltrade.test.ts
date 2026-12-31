// Regeln för tillträdet: ett fall per nej, Scouts spelare hos andra bolag och ordningen mellan nejen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provaSpelartilltrade, type Tilltrade } from '../spelartilltrade.ts';

type Underlag = Parameters<typeof provaSpelartilltrade>[0];
type Bolag = Underlag['spelarbolag'];

const bolag = (id: string, val: Partial<Bolag> = {}): Bolag => ({ id, lage: 'active', hus: false, ...val });
const SCOUT = bolag('scout', { hus: true });
const A = bolag('a');
const B = bolag('b');

/** Bolagens id:n i spelet och spelaren följer med bolagen, om provet inte säger något annat. */
function fraga({ spelbolag = A, spelarbolag = A, spel = {}, spelare = {} }: {
  spelbolag?: Bolag; spelarbolag?: Bolag; spel?: Partial<Underlag['spel']>; spelare?: Partial<Underlag['spelare']>;
} = {}): string {
  const svar: Tilltrade = provaSpelartilltrade({
    spel: { bolagId: spelbolag.id, lage: 'live', valuta: 'SEK', ...spel },
    spelare: { bolagId: spelarbolag.id, valuta: 'SEK', status: 'active', ...spelare },
    spelbolag,
    spelarbolag,
  });
  return svar.ok ? 'ja' : svar.kod;
}
/** Ett läge som koden inte känner till, som om databasen hade fått ett nytt. */
const okant = 'nytt' as never;

test('en spelare får spela hos sitt eget bolag', () => {
  assert.equal(fraga(), 'ja');
  assert.equal(fraga({ spelbolag: SCOUT, spelarbolag: SCOUT }), 'ja');
});

test('Scouts spelare får spela hos varje bolag, och ingen annan får spela utanför sitt eget', () => {
  for (const spelbolag of [A, B]) assert.equal(fraga({ spelbolag, spelarbolag: SCOUT }), 'ja', spelbolag.id);
  assert.equal(fraga({ spelbolag: B, spelarbolag: A }), 'fel_bolag');
  assert.equal(fraga({ spelbolag: A, spelarbolag: B }), 'fel_bolag');
  // Inte heller hos Scout: det är spelarens bolag som ska vara huset, inte spelets.
  assert.equal(fraga({ spelbolag: SCOUT, spelarbolag: A }), 'fel_bolag');
});

test('bolag som inte är spelets och spelarens egna är fel bolag, också när de själva är öppna', () => {
  assert.equal(fraga({ spelbolag: A, spelarbolag: SCOUT, spel: { bolagId: 'b' } }), 'fel_bolag');
  assert.equal(fraga({ spelbolag: A, spelarbolag: SCOUT, spelare: { bolagId: 'b' } }), 'fel_bolag');
  // Spelet och spelaren hör ihop, men det är två andra bolag som är öppna.
  assert.equal(fraga({ spelbolag: B, spel: { bolagId: 'a' } }), 'fel_bolag');
  assert.equal(fraga({ spelarbolag: B, spelare: { bolagId: 'a' } }), 'fel_bolag');
});

test('båda bolagen ska vara aktiva: spelets och spelarens prövas var för sig', () => {
  for (const lage of ['suspended', 'removed', okant] as const) {
    assert.equal(fraga({ spelbolag: { ...A, lage }, spelarbolag: SCOUT }), 'bolag_stangt', `spelets ${lage}`);
    assert.equal(fraga({ spelbolag: A, spelarbolag: { ...SCOUT, lage } }), 'bolag_stangt', `spelarens ${lage}`);
  }
});

test('spelet går bara i spelarens egen valuta', () => {
  assert.equal(fraga({ spelare: { valuta: 'EUR' } }), 'fel_valuta');
  assert.equal(fraga({ spel: { valuta: 'EUR' }, spelarbolag: SCOUT }), 'fel_valuta');
  assert.equal(fraga({ spel: { valuta: 'EUR' }, spelare: { valuta: 'EUR' } }), 'ja');
});

test('bara ett öppet spel går att spela', () => {
  for (const lage of ['draft', 'paused', 'removed', okant] as const) assert.equal(fraga({ spel: { lage } }), 'spel_stangt', lage);
});

test('bara en aktiv spelare får spela', () => {
  for (const status of ['blocked', 'closed', 'nytt', '']) assert.equal(fraga({ spelare: { status } }), 'spelare_stangd', status);
});

test('av flera skäl gäller det första, så att ett annat bolags spelare aldrig får veta något om spelet', () => {
  const stangt: Bolag = { ...A, lage: 'suspended' };
  // Alla fem felen på en gång. Sedan rättas det första i varje steg, och nästa nej syns.
  const spel = { lage: 'paused' } as const;
  const spelare = { valuta: 'EUR', status: 'blocked' };
  assert.equal(fraga({ spelbolag: stangt, spelarbolag: B, spel, spelare }), 'fel_bolag');
  assert.equal(fraga({ spelbolag: stangt, spelarbolag: stangt, spel, spelare }), 'bolag_stangt');
  assert.equal(fraga({ spel, spelare }), 'fel_valuta');
  assert.equal(fraga({ spel, spelare: { status: 'blocked' } }), 'spel_stangt');
  assert.equal(fraga({ spelare: { status: 'blocked' } }), 'spelare_stangd');
  assert.equal(fraga(), 'ja');
});
