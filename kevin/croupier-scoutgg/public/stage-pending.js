// Kevin 12 Oct: another dealer's table must not flash Astrid's still, then an empty table. Loaded right after the
// stage's still in index.html (classic script, runs before the first paint): for any dealer but Astrid the stage
// waits dark until dealer-layer.js has that dealer's own image (4 s at most).
(function () {
  // The still has no src in the HTML: a browser may paint while this file loads, and it must not paint Astrid then.
  // Same choice as dealers.js pick() and savedRoom(): ?dealer / ?room first, then the viewer's saved one. Keep V and the
  // lists in step with dealers.js (test/network-flow.test.mjs holds them to it: with another V the room and the plate
  // were fetched twice, 2.8 MB more at the start, Emil 12 Nov).
  var V = '?v=20261023a', KEYED = ['paow', 'astrid2'], ROOMS = ['darkhall', 'mahogany', 'golden', 'azure'];
  var st = document.getElementById('stage'), im = st && st.querySelector('.still');
  if (!st || !im) return;
  var d = 'astrid2', room = 'darkhall';
  var RETIRED = { marten: 'paow', dragge: 'paow', astrid: 'astrid2', adebayor: 'astrid2' };   // dealers.js RETIRED (Emil 10 Nov)
  try {
    var q = new URLSearchParams(location.search), asked = q.get('dealer'), saved = localStorage.getItem('dealer');
    asked = RETIRED[asked] || asked; saved = RETIRED[saved] || saved;
    d = KEYED.indexOf(asked) >= 0 ? asked : KEYED.indexOf(saved) >= 0 ? saved : 'astrid2';
    var r = q.get('room'); if (ROOMS.indexOf(r) < 0) r = localStorage.getItem('room'); if (ROOMS.indexOf(r) >= 0) room = r;
  } catch (e) {}
  st.classList.add('pending');
  setTimeout(function () { st.classList.remove('pending'); }, 4000);
  // Start the room and the dealer's VILA plate now, not when the game's modules have run (about 0.7 s later).
  im.src = '/media/dealers/rooms-v2/' + room + '.webp' + V;
  new Image().src = '/media/dealers/' + d + '/v2/vila.webp' + V;
})();
