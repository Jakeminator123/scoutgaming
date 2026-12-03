// When the ball reaches the pockets and when it lies still, per round (Emil 3 Nov: "quiet a little before the number
// lands"). The shared table's path is fixed by the round alone: the page plans it towards a neutral pocket from the round's
// seed, the previous number and the throw clip (js/spel.mjs planeraDelad, js/fysik-worker.mjs), so the server plans the
// same path with the same physics (public/roulette/3d/roulette-fysik.mjs) and knows its times. The search takes 0.1-4 s of
// one core: it runs in a worker thread (never on the server's own thread), once per round, from the first poll on.
import { Worker } from "node:worker_threads";
import { pathToFileURL } from "node:url";

// fysik: the physics module's file; kast: per throw clip index, its json ({kontrakt, spel})
export function createLandning({ fysik, kast, log = () => {} }) {
  const cache = new Map(), vantar = new Map();
  let w = null, n = 0;
  function worker() {
    if (w) return w;
    w = new Worker(new URL("./roulette-landning-worker.mjs", import.meta.url), { workerData: { fysik: pathToFileURL(fysik).href } });
    w.unref();
    w.on("message", ({ id, info, fel }) => {
      const e = vantar.get(id); vantar.delete(id);
      if (!e) return;
      if (info) e.info = info; else { e.fel = fel ?? "?"; log(`roulette landning: ${e.fel}`); }
    });
    w.on("error", (e) => { log(`roulette landning: tråden: ${e.message}`); w = null; for (const v of vantar.values()) v.fel = e.message; vantar.clear(); });
    return w;
  }
  /** The round's {kontaktMs, vilaMs} (ms after its kastAt), or null while it is planned (the first call starts it). */
  return function landning(U) {
    const k = kast[U?.kast];
    if (!k?.kontrakt || U.seed == null || U.forra == null) return null;
    const nyckel = `${U.seed}:${U.forra}:${U.kast}`;
    const c = cache.get(nyckel);
    if (c) return c.info;
    const e = { info: null, fel: null };
    cache.set(nyckel, e);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    const id = ++n;
    vantar.set(id, e);
    try {
      worker().postMessage({ id, seed: U.seed, forra: U.forra, impulsMs: k.kontrakt.wheelImpulseMs, slappMs: k.kontrakt.ballReleaseMs,
        slappTheta: k.spel?.slappTheta, slappFart: k.spel?.slappFart, banFriktion: k.spel?.banFriktion });
    } catch (err) { vantar.delete(id); e.fel = err.message; }
    return null;
  };
}
