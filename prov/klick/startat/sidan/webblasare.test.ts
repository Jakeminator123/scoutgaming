// Prövar att proven körs i rätt webbläsare: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import { oppnaSida } from '../../webblasare.ts';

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
