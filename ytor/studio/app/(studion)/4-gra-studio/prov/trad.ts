// Kör en av webbarbetarna i en egen tråd i Node, till egen-docka.test.ts och eget-bord.test.ts.
import { Worker as Trad } from 'node:worker_threads';

/** Den riktiga arbetaren, med de två namn som webbläsaren ger den. Det som skickas kopieras som i webbläsaren. */
export function tradarbetare(fil: URL): Worker {
  const trad = new Trad(
    `const { parentPort, workerData } = require('node:worker_threads');
    globalThis.addEventListener = (slag, gor, { once } = {}) => parentPort[once ? 'once' : 'on'](slag, (data) => gor({ data }));
    globalThis.postMessage = (data, { transfer } = {}) => parentPort.postMessage(data, transfer);
    import(workerData);`,
    { eval: true, workerData: fil.href },
  );
  return {
    addEventListener: (slag: string, gor: (handelse: { data: unknown }) => void) => void trad.on(slag, (data) => gor({ data })),
    postMessage: (data: unknown) => trad.postMessage(data),
    terminate: () => void trad.terminate(),
  } as unknown as Worker;
}
