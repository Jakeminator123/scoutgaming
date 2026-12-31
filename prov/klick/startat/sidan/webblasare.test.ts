// Prövar att proven körs i rätt webbläsare: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import { oppnaSida, utanSidbytet } from '../../webblasare.ts';

/** Ett tomt fönster som stängs efter provet. */
async function oppna(t: TestContext): Promise<Page> {
  const { sida, stang } = await oppnaSida('about:blank');
  t.after(stang);
  return sida;
}

test('webbläsaren kan spela H.264, som den fria varianten av Chrome saknar', async (t) => {
  const sida = await oppna(t);
  // Uppdateras maskinens Chrome och ett prov faller, säger loggen vilken version det var.
  t.diagnostic(`Chrome ${sida.context().browser()?.version()}`);
  const svar = await sida.evaluate(() => {
    const { document } = globalThis as unknown as { document: { createElement(namn: 'video'): { canPlayType(format: string): string } } };
    const film = document.createElement('video');
    return ['avc1.42E01E', 'finns-inte'].map((format) => film.canPlayType(`video/mp4; codecs="${format}"`));
  });
  assert.deepEqual(svar, ['probably', '']);
});

test('grafiken räknas av processorn, så att färgerna blir lika på alla datorer', async (t) => {
  const sida = await oppna(t);
  const ritaren = await sida.evaluate(() => {
    type Ritare = { getExtension(namn: 'WEBGL_debug_renderer_info'): { UNMASKED_RENDERER_WEBGL: number }; getParameter(vad: number): string };
    const { document } = globalThis as unknown as { document: { createElement(namn: 'canvas'): { getContext(slag: 'webgl2'): Ritare } } };
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  assert.match(ritaren, /SwiftShader/);
});

test('konsolens fel säger vilken adress det gäller, och bara Chromes egen fråga efter /favicon.ico räknas bort', async (t) => {
  // Allt utom sidan svarar 404, och sidan har ingen ikon. Då frågar Chrome alltid efter /favicon.ico.
  const server = createServer(({ url }, svar) => {
    svar.writeHead(url === '/' ? 200 : 404, { 'content-type': 'text/html' }).end('<img src="/saknas/favicon.ico"><img src="/saknas.png">');
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const adress = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { sida, fel, stang } = await oppnaSida('about:blank');
  t.after(stang);

  const vagar = ['/favicon.ico', '/saknas.png', '/saknas/favicon.ico'];
  const rad = (vag: string): string => `Konsolen om ${adress}${vag}: Failed to load resource: the server responded with a status of 404 (Not Found)`;
  const allaTre = vagar.map(rad);
  await Promise.all([...vagar.map((vag) => sida.waitForEvent('console', (en) => en.location().url === adress + vag)), sida.goto(adress)]);
  assert.deepEqual(fel.filter((en) => en.startsWith('Konsolen')).sort(), allaTre);
  // Playwright säger inget om en fråga efter favicon.ico, var den än ligger. Därför är konsolens rad den enda.
  assert.deepEqual(utanSidbytet(fel).sort(), [`Hämtningen av ${adress}/saknas.png: 404`, ...allaTre.slice(1)]);
  // Byts på sin plats i meningen: en port som bär 404 ska inte bytas i stället.
  const trasig = rad('/favicon.ico').replace('status of 404', 'status of 500');
  assert.deepEqual(utanSidbytet([trasig, `Hämtningen av ${adress}/a: net::ERR_ABORTED`]), [trasig]);
});
