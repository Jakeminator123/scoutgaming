// Mäter scenen Dealern med datorns grafikkort:
// node prov/klick/mat-dealern.ts --docka <mapp med den lätta dockan och de bakade filerna> [--filer <mapp med bord.glb>] [--port <nr>]
// Skriver tid per bild, trianglar, ritanrop, minne och lästider för varje läge, och handens lägsta höjd i varje rad i listan.
import type { Dealersida } from './kontrakt.ts';
import { lasFlaggor, type Provsidesval, startaProvsida } from './provsida.ts';
import { oppnaSida, type Sidval } from './webblasare.ts';

type Sidan = {
  provsida: { klar: Promise<Dealersida> };
  document: {
    body: { dataset: Record<string, string> };
    getElementById(id: string): { getContext(slag: 'webgl2'): Grafik; textContent: string };
  };
};
type Grafik = {
  RGBA: number;
  UNSIGNED_BYTE: number;
  RENDERER: number;
  getParameter(vad: number): string;
  getExtension(namn: 'WEBGL_debug_renderer_info'): { UNMASKED_RENDERER_WEBGL: number } | null;
  readPixels(x: number, y: number, bredd: number, hojd: number, form: number, typ: number, till: Uint8Array): void;
};

const FORMAT: readonly (Sidval & { namn: string; broms: number })[] = [
  { namn: 'På dator, 1366 × 768', bredd: 1366, hojd: 768, broms: 1 },
  { namn: 'I telefonens format, 390 × 844 med tre bildpunkter per punkt och processorn bromsad fyra gånger', bredd: 390, hojd: 844, tathet: 3, broms: 4 },
];
const LAGEN = ['dator', 'telefon', 'enkel'] as const;

const tal = (varde: number, decimaler = 1): string => varde.toFixed(decimaler).replace('.', ',');
const andelen = (tider: readonly number[], andel: number): number =>
  tider.toSorted((a, b) => a - b)[Math.min(tider.length - 1, Math.floor(tider.length * andel))] ?? Number.NaN;

/**
 * Körs i sidan: mäter skärmens takt medan raden med flest led spelas, och ritar sedan sextio rutor ur den så fort det går.
 * Enkel ritar inte om i varje bild på skärmen, så där är det bara den andra tiden som säger vad en bild kostar.
 */
async function matLaget(): Promise<{
  kort: string;
  mellan: number[];
  arbete: number[];
  ritning: { trianglar: number; ritanrop: number };
  minne: number;
  mb: number;
  las: Record<string, number[]>;
}> {
  const { document, provsida } = globalThis as unknown as Sidan;
  const scen = await provsida.klar;
  const { rader } = JSON.parse(document.body.dataset.dealer!) as { rader: { led: unknown[] }[] };
  const langst = rader.reduce((basta, { led }, i) => (led.length > rader[basta]!.led.length ? i : basta), 0);
  const nastaBild = (): Promise<number> =>
    new Promise((klar) => (globalThis as unknown as { requestAnimationFrame(svara: (nu: number) => void): void }).requestAnimationFrame(klar));

  await scen.spela(langst);
  const mellan: number[] = [];
  let fore = await nastaBild();
  while (scen.ruta() < scen.rutor - 1) {
    const nu = await nastaBild();
    mellan.push(nu - fore);
    fore = nu;
  }

  const gl = document.getElementById('yta').getContext('webgl2');
  const punkt = new Uint8Array(4);
  const arbete: number[] = [];
  for (let i = 0; i < 60; i++) {
    const start = performance.now();
    scen.stall(Math.floor((i / 60) * scen.rutor));
    // Läsningen väntar tills grafikkortet har ritat klart.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punkt);
    arbete.push(performance.now() - start);
  }
  const las: Record<string, number[]> = {};
  for (const { name, duration } of performance.getEntriesByType('measure')) (las[name] ??= []).push(duration);
  // Kortets namn finns bara i Chrome med tillägget, annars står webbläsarens eget.
  const tillagg = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    kort: gl.getParameter(tillagg?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    mellan,
    arbete,
    ritning: scen.ritning(),
    minne: scen.minne(),
    mb: (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1e6,
    las,
  };
}

/** Körs i sidan: handens lägsta höjd i raden, var fjärdedels ruta med övergångarna medräknade. Null om raden inte gick att spela. */
async function matHanden(nr: number): Promise<{ lagst: number; ruta: number; rutor: number } | null> {
  const { document, provsida } = globalThis as unknown as Sidan;
  const scen = await provsida.klar;
  await scen.spela(nr);
  if (document.getElementById('besked').textContent) return null;
  let [lagst, ruta] = [Number.POSITIVE_INFINITY, 0];
  for (let nu = 0; nu <= scen.rutor - 1; nu += 0.25) {
    scen.stall(nu);
    const hojd = scen.handhojd();
    if (hojd < lagst) [lagst, ruta] = [hojd, nu];
  }
  return { lagst, ruta, rutor: scen.rutor };
}

async function mat(val: Provsidesval): Promise<void> {
  const server = await startaProvsida(val);
  try {
    let kort = '';
    for (const { namn, broms, ...format } of FORMAT) {
      console.log(`\n${namn}`);
      for (const lage of LAGEN) {
        const { sida, stang } = await oppnaSida('about:blank', { ...format, grafikkort: true });
        try {
          await (await sida.context().newCDPSession(sida)).send('Emulation.setCPUThrottlingRate', { rate: broms });
          await sida.goto(`${server.adress}/?scen=dealern&lage=${lage}`);
          const { mellan, arbete, ritning, minne, mb, las, ...resten } = await sida.evaluate(matLaget);
          kort = resten.kort;
          const last = (vad: string): string => `${tal(andelen(las[vad] ?? [], 0.5))} ms`;
          console.log(
            `  ${lage}: ${tal(andelen(mellan, 0.5))} ms mellan skärmens bilder (längst ${tal(Math.max(...mellan))}), ` +
              `${tal(andelen(arbete, 0.5))} ms att rita en bild (nittiofem av hundra under ${tal(andelen(arbete, 0.95))}), ` +
              `${ritning.trianglar} trianglar, ${ritning.ritanrop} ritanrop, ${minne} delar i grafikminnet, ${tal(mb)} MB i sidan`,
          );
          console.log(`    dockan lästes på ${last('dockan')}, en rörelse på ${last('rörelsen')}, och starten med övergångar tog ${last('starten')}`);
        } finally {
          await stang();
        }
      }
    }
    console.log(`\nRitat av: ${kort}`);

    console.log('\nHandens lägsta höjd över filten');
    const { sida, stang } = await oppnaSida(`${server.adress}/?scen=dealern&lage=enkel`, { bredd: 480, hojd: 320, grafikkort: true });
    try {
      const rader = await sida.evaluate(() => {
        const { dataset } = (globalThis as unknown as Sidan).document.body;
        return (JSON.parse(dataset.dealer!) as { rader: { namn: string }[] }).rader.map((rad) => rad.namn);
      });
      for (const [nr, rad] of rader.entries()) {
        const matt = await sida.evaluate(matHanden, nr);
        const under = !matt || matt.lagst < 0;
        if (under) process.exitCode = 1;
        console.log(`  ${rad}: ${matt ? `${tal(matt.lagst * 1000, 3)} mm i ruta ${tal(matt.ruta, 2)} av ${matt.rutor}${under ? ', UNDER FILTEN' : ''}` : 'gick inte att spela'}`);
      }
    } finally {
      await stang();
    }
  } finally {
    await server.stang();
  }
}

try {
  const val = lasFlaggor(process.argv.slice(2));
  if (val.docka === undefined) throw new Error('Skriv: node prov/klick/mat-dealern.ts --docka <mapp med den lätta dockan och de bakade filerna>');
  await mat(val);
} catch (fel) {
  console.error(fel instanceof Error ? fel.message : fel);
  process.exitCode = 1;
}
