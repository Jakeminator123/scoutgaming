import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Emil 11 Nov: the blackjack opens only with a warm, working lip-sync GPU (public/gpu-grind.js), like the roulette.
test('the blackjack waits behind its loading screen for a warm, approved lip-sync worker', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{ startGpuGrind \} from "\.\/gpu-grind\.js";/);
  assert.match(app, /startGpuGrind\(\{ dealerId: dealer\.id, dealerName: dealer\.name, session: tableSession, mediaKlar: \(\) => tableMediaReady, mediaAndel: \(\) => mediaShare\(\), tyst: \(\) => videoBuffer\.quiet\(\) \}\);/);
  const grind = readFileSync(new URL('../public/gpu-grind.js', import.meta.url), 'utf8');
  assert.match(grind, /\/api\/lip\/gpu\?dealer=/, 'asks the server');
  assert.match(grind, /if \(g\.av\) return av\(\);/, 'no lip sync on the server: the game opens as before');
  assert.match(grind, /get\("grind"\) === "0"/, '?grind=0 skips it');
  assert.match(grind, /INAKTIV_MS = 5 \* 60_000, BORTA_MS = 4000;/);
  assert.doesNotMatch(grind, /MEDIA_MS/, 'Emil 26 Nov: no time limit lets the player in before the media is down');
  // Emil 11 Nov: the table's clips are preloaded behind the screen too; Emil 26 Nov: all of them, with no time limit
  assert.match(app, /mediaKlar: \(\) => tableMediaReady, /);
  // Emil 19 Nov: with the line's gate on, the screen opens on the measured line; Emil 26 Nov: and only once every clip is down,
  // with the gate on or off (?net=0)
  assert.match(grind, /if \(lage === "laddar" && mediaKlar\(\) && \(!natPa \|\| nat\.status === "ok"\)\)/);
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  // before the moving lip sync's own lip/<id> pieces, which answer anything else under lip/ with 404 (11 Nov: the screen stayed up)
  assert.ok(server.indexOf('route === "lip/gpu"') < server.indexOf('route.startsWith("lip/")'), 'lip/gpu is answered before lip/<id>');
  assert.match(grind, /if \(!r\.ok\) return av\(\);/, 'a server without the question: the game opens');
  const route = server.slice(server.indexOf('route === "lip/gpu"'), server.indexOf('route === "lipsync-status"'));
  assert.match(route, /if \(!rorlig \|\| !rorligOn\(\) \|\| !READY_TAKES\[d\] \|\| !rorlig\.dealers\.includes\(d\)\) return json\(res, 200, \{ redo: true, av: true \}\);/);
  assert.match(route, /q\.get\("warm"\) === "1"\) \{ const s = q\.get\("session"\); rorlig\.activity\(d, s \? sessionName\(s\) : null\);/, 'only a waiting page orders a worker');
  assert.match(route, /const redo = rorlig\.ready\(d\) && kanner;/, 'ready = a connected worker >= 30 frames/s that knows her idle takes');
});
