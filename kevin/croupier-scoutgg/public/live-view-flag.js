// Kevin 23 Nov ("more like a live casino ... this would fall under new view label"): the Live view, a third view next to the
// phone and the desktop layouts, on trial. It is switched on by ?view=live, or by the choice made in the table settings of a
// local game (view-switch.js keeps it in this browser: localStorage sg-view / sg-felt), and by nothing else: without either
// this script does nothing at all (no class, no stylesheet, no module), so the two existing views are untouched.
//   ?view=live            the view (any other ?view= turns it off, whatever was chosen in the settings)
//   &felt=green|blue|red  the felt's colour (or six hex digits, &felt=1c7a55); green when left out
// A classic script in the stage, before the first paint, like layout-flag.js and desk-mode.js (the page's CSP only runs
// scripts from this site). It sets html.live, says how large the cards lie (card-table-layout.js cardScale reads
// LIVE_VIEW before the card renderer is made) and fetches the view's own stylesheet and module (live-view.css, live-view.js).
(function () {
  var q, stored = null, storedFelt = null;
  try { q = new URLSearchParams(location.search); } catch (e) { return; }
  // the choice from the table settings (Kevin 23 Nov: Klippstudio's game pane has no address to type ?view=live into)
  try { stored = localStorage.getItem('sg-view'); storedFelt = localStorage.getItem('sg-felt'); } catch (e) {}
  var asked = q.get('view');
  if (asked !== null ? asked !== 'live' : stored !== 'live') return;
  var html = document.documentElement, felt = String(q.get('felt') || (asked === null && storedFelt) || 'green').toLowerCase().replace(/^#/, '');
  html.classList.add('live');
  html.dataset.liveFelt = felt;
  var cards = Number(q.get('cards'));   // a trial knob: how large the cards lie (1.2 is today's)
  // larger than today's 1.2: 1.3 on the wide table; 1.25 on the phone, whose frame is cut a little at both sides (the outer
  // boxes' cards reach the edge). Fixed when the page loads: the card renderer reads it once.
  globalThis.LIVE_VIEW = { felt: felt, cardScale: cards >= 1 && cards <= 1.6 ? cards : (innerWidth > 820 ? 1.3 : 1.25) };
  var link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/live-view.css';
  document.head.appendChild(link);
  var mod = document.createElement('script'); mod.type = 'module'; mod.src = '/live-view.js';
  document.head.appendChild(mod);
})();
