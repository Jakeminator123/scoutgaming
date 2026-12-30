import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fingeravtryck, LANGSTA_NYCKEL, ledgerKey, tolkaNyckel } from '../nyckel.ts';

const DELAR = { namespace: 'command', roomId: 'bord-1', actorId: 'aktor-1', identity: 'k-1', playerId: 'spelare-1', effect: 'stake' } as const;
// Skriven för hand. Ändras texten känns en rörelse som redan är bokförd inte igen, och pengarna dras en gång till.
const TEXT = '["command","bord-1","aktor-1","k-1","spelare-1","stake"]';
const KRAV = { spelarId: 'spelare-1', namnrymd: 'command' } as const;

test('nyckelns text är fast, tecken för tecken', () => {
  assert.equal(ledgerKey(DELAR), TEXT);
  assert.equal(
    ledgerKey({ namespace: 'tick', roomId: 'b', actorId: 'å"\\', identity: 'b:settle:1,2:3', playerId: 'p', effect: 'payout:0' }),
    '["tick","b","å\\"\\\\","b:settle:1,2:3","p","payout:0"]',
  );
});

test('en nyckel ur ledgerKey ger tillbaka bordet', () => {
  assert.deepEqual(tolkaNyckel(TEXT, KRAV), { bordId: 'bord-1' });
  const tick = ledgerKey({ ...DELAR, namespace: 'tick' });
  assert.deepEqual(tolkaNyckel(tick, { ...KRAV, namnrymd: 'tick' }), { bordId: 'bord-1' });
});

test('en nyckel nekas om den är trasig, gäller någon annan eller hör till den andra namnrymden', () => {
  const fel: [string, unknown][] = [
    ['ingen text', null],
    ['redan tolkad', JSON.parse(TEXT)],
    ['tom', ''],
    ['inte JSON', 'command:bord-1'],
    ['ingen lista', '{"0":"command"}'],
    ['fem delar', '["command","bord-1","aktor-1","k-1","spelare-1"]'],
    ['sju delar', '["command","bord-1","aktor-1","k-1","spelare-1","stake","x"]'],
    ['en tom del', '["command","","aktor-1","k-1","spelare-1","stake"]'],
    ['ett tal', '["command","bord-1","aktor-1",1,"spelare-1","stake"]'],
    ['samma innehåll skrivet på ett annat sätt', TEXT.replaceAll(',', ', ')],
    ['samma innehåll med en kodad bokstav', TEXT.replace('stake', '\\u0073take')],
    ['annan namnrymd', ledgerKey({ ...DELAR, namespace: 'tick' })],
    ['okänd namnrymd', TEXT.replace('command', 'admin')],
    ['annan spelare', ledgerKey({ ...DELAR, playerId: 'spelare-2' })],
  ];
  for (const [namn, nyckel] of fel) assert.throws(() => tolkaNyckel(nyckel, KRAV), TypeError, namn);
});

test('den längsta nyckeln ryms i databasen, och ett tecken till nekas', () => {
  const fyll = LANGSTA_NYCKEL - ledgerKey({ ...DELAR, identity: '' }).length;
  const langst = ledgerKey({ ...DELAR, identity: 'x'.repeat(fyll) });
  assert.equal(langst.length, 1024);
  assert.deepEqual(tolkaNyckel(langst, KRAV), { bordId: 'bord-1' });
  assert.throws(() => tolkaNyckel(ledgerKey({ ...DELAR, identity: 'x'.repeat(fyll + 1) }), KRAV), TypeError);
});

test('fingeravtrycket är sha256 av listan som JSON', () => {
  // sha256 av texten ["debit","p","double",100,null], räknad med ett annat verktyg.
  assert.equal(fingeravtryck(['debit', 'p', 'double', 100, null]), '1dc0e4d467775fac019dc7527b03abd9ade6d18ebb3b0fc1eaedb5a06b66ec12');
  assert.notEqual(fingeravtryck(['debit', 'p', 'double', 100, null]), fingeravtryck(['debit', 'p', 'double', '100', null]));
});
