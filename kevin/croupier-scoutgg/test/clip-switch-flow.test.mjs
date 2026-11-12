import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Emil 12 Nov: "a lot of stutter and lag" at the blackjack table (Paow at Fast, Astrid too). Measured on staging
// (croupier-consult/tempo-prov/webbprov/prova-flyt.mjs): at nearly every clip switch the whole page stood still for
// 60-80 ms and her picture for 130-160 ms (300+ ms on a computer four times slower), and a deal take began 3-5 frames in.
const read = f => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const app = read('app.js'), shared = read('shared-table.js'), style = read('table-style.js');

test('a keyed dealer\'s felt is not uploaded again when a clip switches, starts, seeks or loads', () => {
  // the felt is painted from the room still: the profile showed its upload (~50 ms) once or twice at every switch
  assert.match(style, /const videoChanged=\(\)=>\{if\(dealer\.keyed\)return;stop\(\);lastSource=null;paint\(\);\};/);
  assert.match(style, /new MutationObserver\(videoChanged\)/);
  assert.match(style, /for\(const event of \['playing','seeked','loadeddata'\]\)video\.addEventListener\(event,videoChanged\)/);
  assert.doesNotMatch(style, /addEventListener\(event,\(\)=>\{stop\(\);lastSource=null;paint\(\);\}\)/);
});

test('the next deal take has its own hidden video: an idle being prepared never throws it out', () => {
  assert.match(app, /const POOL = /);
  assert.match(app, /while \(VIDEOS\.length < POOL\)/);
  assert.doesNotMatch(app, /cur === A \? B : A/, 'no code left that knows of two elements only');
  assert.match(app, /prepareIn\(n\.url, 'idle'\)/);
  assert.match(app, /prepareIn\(dealerLineUrl\(clip\.url[^\n]*'deal',second\)/);
  // an idle never takes an element held for a take; a take may take an idle's
  assert.match(app, /role === 'deal' \? free\.sort/);
});

test('no idle is started in the frames before a take of the plan, and the step starts on its time', () => {
  assert.match(app, /if \(!item && dealer\.ready && \(gameTable\?\.clipIn \?\? Infinity\) < CLIP_SOON_MS\) \{ running = false; return; \}/);
  assert.match(shared, /get clipIn\(\)/);
  assert.match(shared, /setTimeout\(syncPlayback,Math\.max\(0,upcoming\.startAt-now\)\+1\)/);
});

test('the takes of seats other players sit at are fetched when they sit down', () => {
  assert.match(shared, /warmSeats\(mediaSeats\(\),next\.language\?\?'en'\)/);
  assert.match(app, /warmSeats:\(seats,language\)=>/);
});

test('a late take catches up by at most 1.15x at Fast and 1.25x else', () => {
  assert.match(app, /item\.baseRate\*Math\.min\(item\.tempo>=2\?1\.15:1\.25,/);
});

// Emil 12 Nov: a Paow table saved as Fast dealt at Normal. The studio sent the picked tempo for Astrid only (from when she
// alone had tempos) and '1' for Paow, which the server reads as Normal.
test('the studio saves the picked tempo for every dealer', () => {
  const studio = fs.readFileSync(new URL('../public/studio/studio.js', import.meta.url), 'utf8');
  assert.match(studio, /layout:st\.layout,tempo:st\.tempo,/);
  assert.doesNotMatch(studio, /tempo:st\.dealer===/);
});
