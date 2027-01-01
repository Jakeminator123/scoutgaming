// En påhittad yta med en påhittad grafik, och det som scenen läser av webbläsaren. Den kan starta en scen men inte rita en bild.
// Läs in den före dörren: den sätter webbläsarens namn när filen läses.

/** Svarar på allt som three och trycket frågar grafiken om när en scen startar. */
const grafik: unknown = new Proxy({}, {
  get(_, namn: string) {
    if (namn === 'getParameter') return (vad: string) => (vad === 'VERSION' ? 'WebGL 2.0' : /BOX/.test(vad) ? [0, 0, 0, 0] : 16);
    if (namn === 'getShaderPrecisionFormat') return () => ({ precision: 23 });
    if (/^[A-Z]/.test(namn)) return namn;
    if (/^create|Attributes$|^measureText$/.test(namn)) return () => ({ width: 1 });
    return () => (/Info/.test(namn) ? '' : 0);
  },
  set: () => true,
});

export const yta = { clientWidth: 0, clientHeight: 0, addEventListener() {}, removeEventListener() {}, getContext: () => grafik };

Object.assign(globalThis, {
  self: globalThis,
  devicePixelRatio: 1,
  document: { createElement: () => yta },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: () => 1,
  cancelAnimationFrame() {},
});

/** Ytan har mått medan `gor` körs. Den påhittade grafiken kan inte rita, så resten av tiden syns den inte. */
export function medYta<T>(bredd: number, hojd: number, gor: () => T): T {
  Object.assign(yta, { clientWidth: bredd, clientHeight: hojd });
  try {
    return gor();
  } finally {
    Object.assign(yta, { clientWidth: 0, clientHeight: 0 });
  }
}
