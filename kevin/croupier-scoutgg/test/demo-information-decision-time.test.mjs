// eCOGRA BE-001: the player help must state the decision time the server enforces. The help said 60 seconds while
// the server gave 15 (shared-table.mjs actionMs); this keeps them from drifting apart again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the help states the decision time the server enforces (actionMs), and server.mjs does not override it', () => {
  const help = read('public/demo-information.html');
  const shown = help.match(/Decisions have (\d+) seconds after the dealer sequence/);
  assert.ok(shown, 'the help names the decision time');
  const actionMs = read('server/shared-table.mjs').match(/actionMs=(\d+)/);
  assert.ok(actionMs, 'shared-table has a default actionMs');
  assert.equal(Number(shown[1]) * 1000, Number(actionMs[1]), 'help seconds x 1000 = actionMs');
  assert.doesNotMatch(read('server/server.mjs'), /actionMs\s*:/, 'server.mjs keeps the default');
});
