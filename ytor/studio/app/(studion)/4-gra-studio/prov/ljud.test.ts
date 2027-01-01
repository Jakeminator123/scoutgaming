// Ljudet får aldrig märkas på något annat sätt än att det hörs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Dockled } from '@scout/visning-scen3d';
import { landningarna, skapaLjud } from '../ljud.ts';

/** Bara det som ljudet använder. `nekar` kastar när något ska höras. */
function kontext({ state = 'running', nekar = false }: { state?: AudioContextState; nekar?: boolean } = {}) {
  const hant: string[] = [];
  const del = () => {
    if (nekar) throw new Error('inget ljud');
    const nod = {
      connect: (till: unknown) => till, frequency: { value: 0 }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      start: () => void hant.push('start'), stop() {},
    };
    return nod;
  };
  const ctx = {
    state, sampleRate: 100, currentTime: 1, destination: {}, resume: async () => Promise.reject(new Error('inte än')), close: async () => void hant.push('stängd'),
    createBuffer: (_: number, langd: number) => ({ getChannelData: () => new Float32Array(langd) }),
    createGain: del, createBufferSource: del, createBiquadFilter: del, createOscillator: del,
  };
  return { hant, skapa: () => ctx as unknown as AudioContext };
}
const allt = (ljud: ReturnType<typeof skapaLjud>): void => {
  ljud.kort();
  ljud.vand();
  ljud.stang();
  ljud.stang();
  ljud.kort();
};

test('utan ljud i webbläsaren, eller med ett som kastar eller väntar, är det tyst och inget fel. Annars hörs det tills det stängs', async () => {
  assert.equal(globalThis.AudioContext, undefined);
  allt(skapaLjud());
  allt(skapaLjud(() => {
    throw new Error('inget ljud');
  }));
  for (const val of [{ nekar: true }, { state: 'suspended' }] as const) {
    const { hant, skapa } = kontext(val);
    allt(skapaLjud(skapa));
    assert.deepEqual(hant, ['stängd']);
  }
  const { hant, skapa } = kontext();
  allt(skapaLjud(skapa));
  // Kortet är brus och en ton, och vändningen en bit brus till.
  assert.deepEqual(hant, ['start', 'start', 'start', 'start', 'start', 'stängd']);
  // Ett nekat löfte som ingen tog hand om hade fällt provet här.
  await new Promise(setImmediate);
});

test('landningarna följer vägen från vilan, väntan, farten och kastet', () => {
  const bakad = (fran: string, till: string, rutor: number, landning: number | null = null) =>
    ({ huvud: { fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' }, tider: [0, rutor], bilderPerSekund: 30, landning } }) as unknown as Bakning;
  const kort = (id: 'P1H1C1' | 'DC2', motiv = true) => ({ id, motiv: motiv ? ({ r: '8', s: '♠' } as const) : null });
  const led: Dockled[] = [
    { bakning: bakad('A1', 'A2.3', 30), lagger: null },
    // Börjar tidigast efter två sekunder, i dubbel fart, och landar halvvägs.
    { bakning: bakad('A2.3', 'A2.3', 60, 30), lagger: kort('P1H1C1'), tidigast: 2000, fart: 2 },
    // Kastet tar 0,6 s, och längre i halv fart.
    { bakning: null, lagger: kort('P1H1C1'), kast: true, fart: 0.5 },
    // Dockan gör en övergång till en rörelse som börjar någon annanstans. En titt är tyst, och ett vänt kort landar sist.
    { bakning: bakad('A1', 'A1', 12), lagger: kort('DC2', false), tar: ['DC2'] },
    { bakning: bakad('A1', 'A1', 12), lagger: kort('DC2'), tar: ['DC2'] },
  ];
  assert.deepEqual(landningarna(led), [{ ruta: 75, ljud: 'kort' }, { ruta: 126, ljud: 'kort' }, { ruta: 168, ljud: 'vand' }]);
});
