// Webbläsarens start: läser vad servern valde, startar scenen och säger på sidan hur det gick.
import type { Provsida, Sidansprov, StartaScen } from '../kontrakt.ts';
import type { ScenId } from './lista.ts';
import { fonster } from './webbtyper.ts';

/** Hämtas först när scenen startar, så att ett fel i scenens fil också hamnar på sidan. */
const STARTA: Readonly<Record<ScenId, () => Promise<StartaScen>>> = {
  bordet: async () => (await import('./bordet.ts')).startaBordet,
  korten: async () => (await import('./korten.ts')).startaKorten,
  provdockan: async () => (await import('./provdockan.ts')).startaProvdockan,
  paketfilmen: async () => (await import('./paketfilmen.ts')).startaPaketfilmen,
  jamfor: async () => (await import('./jamfor.ts')).startaJamfor,
  dealern: async () => (await import('./dealern.ts')).startaDealern,
  handen: async () => (await import('./handen.ts')).startaHanden,
};

const { document } = fonster;
const { dataset } = document.body;
const yta = document.getElementById('yta');

function visaFel(fel: unknown): void {
  const ruta = document.getElementById('fel');
  if (ruta && dataset.lage !== 'fel') ruta.textContent = fel instanceof Error ? fel.message : String(fel);
  dataset.lage = 'fel';
}

async function starta(): Promise<Provsida> {
  const val = JSON.parse(dataset.val ?? '{}') as Record<string, string>;
  return (await STARTA[dataset.scen as ScenId]())(yta, val);
}

fonster.addEventListener('error', ({ error }) => visaFel(error));
fonster.addEventListener('unhandledrejection', ({ reason }) => visaFel(reason));
// Telefoner tar tillbaka grafiken när minnet är slut.
yta?.addEventListener('webglcontextlost', () => visaFel('Bilden försvann. Ladda om sidan.'));

const klar = starta();
Object.assign(globalThis, { provsida: { klar, starta } satisfies Sidansprov });
klar.then(() => {
  // Ett fel under laddningen står kvar, också när scenen sedan blir klar.
  if (dataset.lage === 'laddar') dataset.lage = 'klar';
}, visaFel);
