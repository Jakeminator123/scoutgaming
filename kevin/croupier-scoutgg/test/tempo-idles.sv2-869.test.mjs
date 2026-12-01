import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SV2-869 (Kevin 18 Nov, #k9dec9): at a table's tempo only the dealing clips may run faster. Measured on five staging tables
// (18 Nov): every wait-chain piece (22 frames) came up 0.15-0.3 s late at Normal as well as Fast because the handover on the
// predecessor's last frame missed, and the glide then ran the idles at 1.3-1.58x (desktop layout) or seeked them (mobile).
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const table = readFileSync(new URL('../public/shared-table.js', import.meta.url), 'utf8');

test('a wait-chain piece (talk id wait:<seed>) never changes playbackRate, is not seeked and is not cut by the clock', () => {
  assert.match(app, /const waitChain = item => typeof item\?\.chain === 'string' && item\.chain\.startsWith\('wait:'\);/);
  assert.match(app, /const glide=item\.chain&&smooth\(\)&&!waitChain\(item\)&&offset>1\/24/, 'no glide (up to 1.6x) for a wait piece');
  // Kevin 23 Nov (a pane that was hidden and comes back, app.js visibilitychange): for 1.5 s after the table is back in view
  // a wait piece also starts at its place on the clock (backInPhaseUntil); at every other time it starts on its first frame
  assert.match(app, /const seek=glide\|\|\(waitChain\(item\)&&performance\.now\(\)>backInPhaseUntil\)\?0:item\.chain\?/, 'no seek into phase for a wait piece: it starts on its first frame (VILA)');
  assert.match(app, /let backInPhaseUntil = 0;/); assert.match(app, /backInPhaseUntil = performance\.now\(\) \+ 1500;/, 'the exception lasts 1.5 s and is set only when the table comes back into view');
  assert.equal((app.match(/backInPhaseUntil\s*=/g) ?? []).length, 2, 'set in two places only: its declaration and the return to view');
  assert.match(app, /if\(item\.chain&&smooth\(\)&&!waitChain\(item\)&&!v\.seeking\)\{const d=target-v\.currentTime;/, 'no 1.08/0.93 drift corrector for a wait piece');
  assert.match(app, /if\(!v\.seeking&&!waitChain\(item\)&&Math\.abs\(v\.currentTime-target\)>far\)\{v\.currentTime=target;\}/, 'no mid-clip seek for a wait piece');
  assert.match(app, /const over=item\.fit&&item\.slot&&item\.wallTime\?item\.wallTime\(\)>=item\.slot:target>=item\.dur;/, 'a fitted deal take is cut at its slot\'s end, not its nominal end (SV2-878 A)');
  assert.match(app, /if\(over&&!waitChain\(item\)\)\{finish\(true\);return;\}/, 'a wait piece plays through to its end (or hands over)');
  // the chain goes on with what the table names next: idleChain is asked again in next(), unchanged
  assert.match(app, /const c = dealer\.ready \? gameTable\?\.idleChain \?\? soonChain\(\) : null;/);
  // a talk's chain (mouth map on tagged frames) keeps the glide and the seek
  assert.match(app, /if\(glide\)\{item\.catchUp=true;v\.playbackRate=Math\.min\(1\.6,/);
});

test('a chain piece hands over to its prepared successor on the table clock, 80 ms before its slot ends, and the successor waits for its own slot', async () => {
  const { LEAD } = await import('../public/idle-chain.js');
  assert.match(app, /const HANDOVER_MS = 80;/);
  assert.ok(80 < LEAD, `the clock handover (80 ms) lies inside LEAD (${LEAD} ms), so idleChain names the successor at that moment`);
  assert.match(app, /if\(item\.chain&&nextIdle&&gameTable&&item\.startAt!=null&&item\.dur\)\{const at=item\.startAt\+item\.dur\*1000-HANDOVER_MS-gameTable\.clock;/);
  assert.match(app, /if\(at>0\)handoverTimer=setTimeout\(\(\)=>\{if\(done\|\|token!==playToken\|\|!nextIdle\|\|nextIdle\.video===v\|\|holds\(nextIdle\.video\)\?\.url!==nextIdle\.item\.url\|\|nextIdle\.video\.dataset\.source!==nextIdle\.item\.url\|\|nextIdle\.video\.readyState<3\)return;finish\(true,\{handover:true\}\);\},at\);\}/, 'same conditions as the frame handover; a piece already more than its length late is not cut at once');
  assert.match(app, /clearTimeout\(loadTimeout\); clearInterval\(lateTimer\); clearTimeout\(handoverTimer\);/, 'the timer dies with the clip');
  assert.match(app, /frame\.mediaTime >= v\.duration - 1\.5 \/ 24\) \{ finish\(true, \{ handover: true \}\); return; \}/, 'the frame handover keeps its 1.5-frame margin (under LEAD too)');
  // the successor's own time: idleChain's clip (and next) carry untilStart, as upcomingChain's; start() waits for it
  assert.match(table, /timelineTime:\(\)=>Math\.max\(0,time\(\)-shift-c\.startAt\)\/1000,untilStart:\(\)=>c\.startAt\+shift-time\(\)\}\);/);
  assert.match(app, /untilStart: c\.untilStart \}\);/, 'chainItem passes untilStart on');
  assert.match(app, /const early = item\.untilStart\?\.\(\) \?\? 0;\s*if \(early > 8 && early < 600\) \{ setTimeout\(start, early\); return; \}/);
});

test('the dealing clips keep the table tempo: s.rate is set on dealing steps only, and the client retime cap stays', () => {
  const server = readFileSync(new URL('../server/shared-table.mjs', import.meta.url), 'utf8');
  assert.match(server, /s\.rate=tempo/);
  assert.match(app, /Math\.min\(item\.tempo>=2\?1\.15:1\.25,/);
});
