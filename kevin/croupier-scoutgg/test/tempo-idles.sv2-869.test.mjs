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
  assert.match(app, /const seek=glide\|\|waitChain\(item\)\?0:item\.chain\?/, 'no seek into phase for a wait piece: it starts on its first frame (VILA)');
  assert.match(app, /if\(item\.chain&&smooth\(\)&&!waitChain\(item\)&&!v\.seeking\)\{const d=target-v\.currentTime;/, 'no 1.08/0.93 drift corrector for a wait piece');
  assert.match(app, /if\(!v\.seeking&&!waitChain\(item\)&&Math\.abs\(v\.currentTime-target\)>far\)\{v\.currentTime=target;\}/, 'no mid-clip seek for a wait piece');
  assert.match(app, /if\(target>=item\.dur&&!waitChain\(item\)\)\{finish\(true\);return;\}/, 'a wait piece plays through to its end (or hands over)');
  // the chain goes on with what the table names next: idleChain is asked again in next(), unchanged
  assert.match(app, /const c = dealer\.ready \? gameTable\?\.idleChain \?\? soonChain\(\) : null;/);
  // a talk's chain (mouth map on tagged frames) keeps the glide and the seek
  assert.match(app, /if\(glide\)\{item\.catchUp=true;v\.playbackRate=Math\.min\(1\.6,/);
});

test('the handover to the prepared successor fires 3.5 frames before the end, and the successor waits for its own slot', () => {
  assert.match(app, /const HANDOVER_FRAMES = 3\.5;/);
  assert.match(app, /frame\.mediaTime >= v\.duration - \(item\.chain \? HANDOVER_FRAMES : 1\.5\) \/ 24\) \{ finish\(true, \{ handover: true \}\); return; \}/, 'chain pieces hand over earlier; a random idle (no slot to wait for) keeps the last-frame handover');
  // the successor's own time: idleChain's clip (and next) carry untilStart, as upcomingChain's; start() waits for it
  assert.match(table, /timelineTime:\(\)=>Math\.max\(0,time\(\)-shift-c\.startAt\)\/1000,untilStart:\(\)=>c\.startAt\+shift-time\(\)\}\);/);
  assert.match(app, /untilStart: c\.untilStart \}\);/, 'chainItem passes untilStart on');
  assert.match(app, /const early = item\.untilStart\?\.\(\) \?\? 0;\s*if \(early > 8 && early < 600\) \{ setTimeout\(start, early\); return; \}/);
  // 22-frame pieces (dealers.js): the handover frame exists (frame 18/19 of 22) and leaves the successor's slot untouched
  const dealers = readFileSync(new URL('../public/dealers.js', import.meta.url), 'utf8');
  const frames = [...dealers.matchAll(/\['vanta[a-z]+\d+', (\d+)\]/g)].map(m => +m[1]);
  assert.ok(frames.length > 0 && frames.every(f => f > 3.5 + 1), `wait pieces have more than ${3.5 + 1} frames: ${frames.join(',')}`);
});

test('the dealing clips keep the table tempo: s.rate is set on dealing steps only, and the client retime cap stays', () => {
  const server = readFileSync(new URL('../server/shared-table.mjs', import.meta.url), 'utf8');
  assert.match(server, /s\.rate=tempo/);
  assert.match(app, /Math\.min\(item\.tempo>=2\?1\.15:1\.25,/);
});
