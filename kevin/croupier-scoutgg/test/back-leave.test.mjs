import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 8a77 / Scout-Gaming 18 Nov: "← Back to start" (beside the stage, and at the top of the phone's Settings sheet) leaves
// the table before the page goes, so the seat is free at once instead of after about a minute of missed polls.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the back links leave the table first when seated, then go; any error just goes; a new-tab click keeps the seat', () => {
  const s = read('public/studio-table.js');
  assert.match(s, /back\.addEventListener\('click', leaveThenGo\); inSettings\.addEventListener\('click', leaveThenGo\);/, 'both links');
  const h = s.slice(s.indexOf('const leaveThenGo = async (e) => {'), s.indexOf("back.addEventListener('click', leaveThenGo)"));
  assert.match(h, /if \(!session \|\| e\.button !== 0 \|\| e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey\) return;/);
  assert.match(h, /const st = await api\(\{ op: 'state' \}\);\n\s+if \(st\?\.me\?\.seats\?\.length\) await api\(\{ op: 'leave', version: st\.version, requestId: crypto\.randomUUID\(\) \}\);/, 'leave only when seated');
  assert.match(h, /signal: AbortSignal\.timeout\(2500\)/, 'never stuck on a slow table');
  assert.match(h, /\} catch \{\}\n\s+location\.href = href;/, 'on any error the page still goes');
  // the server's leave takes no stale-version check (only 'act' does) and frees the seats outside a round
  const srv = read('server/shared-table.mjs');
  assert.match(srv, /if\(op==='act'&&input\.version!==r\.version\)throw new Error/);
  assert.match(srv, /else if\(op==='leave'\) \{\n\s+if\(r\.phase==='round'\)\{if\(!r\.leaving\.includes\(p\.id\)\)r\.leaving\.push\(p\.id\);advance\(id,r\);\}\n\s+else releaseSeats\(r,p\.id\);/);
});
