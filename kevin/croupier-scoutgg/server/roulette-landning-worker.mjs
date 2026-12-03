// The worker thread of roulette-landning.mjs: plans a round's path exactly as the page does (js/fysik-worker.mjs: the
// neutral pocket from the seed, the rotor from the previous number, six seeds at most) and answers its times.
import { parentPort, workerData } from "node:worker_threads";

const { planera, WHEEL, STEG, UPPHAMT } = await import(workerData.fysik);

parentPort.on("message", (a) => {
  let p = null, fel = null, seed = a.seed;
  const mal = WHEEL[a.seed % 37];
  for (let i = 0; i < 6 && !p; i++, seed += 7919) {
    try {
      p = planera({ mal, rotorStart: UPPHAMT - WHEEL.indexOf(a.forra) * STEG, impulsMs: a.impulsMs, slappMs: a.slappMs,
        slappTheta: a.slappTheta, slappFart: a.slappFart, banFriktion: a.banFriktion, seed });
    } catch (e) { fel = e.message; }
  }
  if (!p) { parentPort.postMessage({ id: a.id, fel }); return; }
  parentPort.postMessage({ id: a.id, info: { kontaktMs: p.info.kontaktMs, vilaMs: p.info.vilaMs, stoppMs: p.info.stoppMs } });
});
