import test from 'node:test';
import assert from 'node:assert/strict';
import * as remarks from '../public/dealer-remarks.js';
const { createWinStreak } = remarks;

// Emil 10 Nov: the dealer never comments on a player's own hit or stand any more (the remark_* lines are archived)
test('no remark on a hit or a stand: the function, the trigger, the clips and the texts are gone', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  assert.equal(remarks.remarkForAction, undefined);
  assert.doesNotMatch(readFileSync(new URL('../public/shared-table.js', import.meta.url), 'utf8'), /remarkForAction/);
  for (const dir of ['paow/repliker/en', 'paow/repliker/sv', 'astrid2/repliker/en']) {
    const u = new URL(`../public/media/dealers/${dir}/`, import.meta.url);
    assert.ok(!readdirSync(u).some(f => f.startsWith('remark_')), dir);
    assert.ok(!Object.keys(JSON.parse(readFileSync(new URL('texter.json', u), 'utf8'))).some(k => k.startsWith('remark_')), dir);
  }
});

test('banter comes once when a win streak reaches two', () => {
  const s = createWinStreak();
  assert.deepEqual([true, true, true, false, true, true].map(s), [null, 'banter_1', null, null, null, 'banter_1']);
});

test('greeting uses a recorded name when there is one, else the guest take', async () => {
  const { greetingFor } = await import('../public/dealer-remarks.js');
  assert.equal(greetingFor('Kevin'), 'greet_kevin');
  assert.equal(greetingFor('  axel berg '), 'greet_axel');
  assert.equal(greetingFor('Visitor 10'), 'greet_guest');
  assert.equal(greetingFor(''), 'greet_guest');
});

test('table talk only with company at the table, one of the two known lines', async () => {
  const { tableTalkFor, TABLE_TALK } = await import('../public/dealer-remarks.js');
  assert.equal(tableTalkFor(1, () => 0), null, 'never alone');
  assert.ok(TABLE_TALK.includes(tableTalkFor(2, () => 0)));
  assert.equal(tableTalkFor(3, () => .99), null, 'only sometimes');
});
