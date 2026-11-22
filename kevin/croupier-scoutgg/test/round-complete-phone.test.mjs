import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* SV2-830 retest (Oleh, 13 Nov): on a phone, Round complete after Main + Perfect Pairs + 21+3 is one result row per bet
   taller, but the game panel kept the betting phase's cap under the boxes (--dock-max), so the controls scrolled inside
   and Next round showed 0-41 of its 44 px (390x664: 122 px for 160; 320x568: 125 for 160). A settled round has nothing
   to tap on the felt, so the panel grows with the result up to the same 52% as the betting phase. */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(new URL('../public/game-design.css', import.meta.url), 'utf8'));
const js = readFileSync(new URL('../public/phone-dock-fit.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('SV2-830: a settled round on a phone is not capped under the boxes', () => {
  assert.match(css, /html:not\(\.desk\) \.game-dock:has\(#gameControls\[data-phase=settled\]\)\{max-height:52%\}/);
  // it comes after the capped rule, with higher specificity (the :has), so it wins over --dock-max while settled
  const capped = css.indexOf('html:not(.desk) .game-dock{top:auto;min-height:min(30.2%,var(--dock-max,100%));max-height:min(52%,var(--dock-max,100%))}');
  const settled = css.indexOf('html:not(.desk) .game-dock:has(#gameControls[data-phase=settled]){max-height:52%}');
  assert.ok(capped >= 0 && settled > capped, 'the settled rule follows the capped rule');
  // the cap stays for the betting and decision phases
  assert.doesNotMatch(css, /data-phase=(bets|decisions)\]\)\{max-height:52%\}/);
});

test('SV2-830: the settled phase does not change the tight state the betting phase uses', () => {
  const fit = js.slice(js.indexOf('function fitDock'), js.indexOf('if(side&&controls)'));
  const early = fit.indexOf("if(gc?.dataset.phase==='settled')return;");
  assert.ok(early > 0, 'fitDock returns early while settled');
  assert.ok(early < fit.indexOf('dock.dataset.tight=\'\''), 'before it can set tight');
  assert.ok(early > fit.indexOf("setProperty('--dock-max'"), 'after --dock-max is kept up to date');
  // a phase change re-runs the fit, so the next betting phase is measured as soon as it opens
  assert.match(js, /new MutationObserver\(run\)\.observe\(controls,\{attributes:true,attributeFilter:\['data-phase'\]\}\)/);
});
