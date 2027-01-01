// Filmar dockan med mask i en enda tagning och kapar den till klipp:
// node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot> [--docka <mapp med dockan>] [--filer <mapp med bord.glb>] [--grafikkort]
// Utan --docka filmas provdockan, och utan --filer vid provbordet: samma mappar som start.ts ska ha. Inget hämtas från nätet och
// ingen port används. Mappen skrivs hel eller inte alls, och Ctrl+C städar. Dör processen ändå mitt i tar nästa körning på samma
// plats bort den halva mappen. Den tillfälliga ligger då kvar i datorns egen mapp för sådant.
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { filmaDockan, type Filmpost, planeraTagning, type Ritare } from '@scout/tjanster-dealerworker/filma';
import { lasDockfiler } from '@scout/tjanster-dealerworker/jobb/dockan';
import { byggKod } from './provsida.ts';
import type { Filmstudio } from './sida/filma.ts';
import { skrivDockmapp } from './startprogram/dockmapp.ts';
import { BORDSFIL, oppnaFiler } from './startprogram/filerna.ts';
import { oppnaSida } from './webblasare.ts';

const KOMMANDO = 'Skriv: node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot> [--docka <mapp med dockan>] [--filer <mapp med bord.glb>] [--grafikkort]';
/** Repots rot, alltså mappen med rotens package.json. Inget läses där: den säger bara var filmen inte får ligga. */
const ROT = dirname(resolve(import.meta.dirname, '../../package.json'));
/** Ingen riktig adress: sidan når bara det som står i `svar`. */
const SIDAN = 'http://filma.invalid';
/** Så länge får sidan ladda, och rita en ruta. En ruta tar en bråkdel av en sekund, och den första mer: då byggs allt på grafiken. */
const LANGST = { start: 120_000, ruta: 120_000 } as const;
/** Så länge får FFmpeg vänta in hela tagningen, också på en lastad dator. */
const HELA_TAGNINGEN = 2 * 60 * 60_000;

/** Ett svar som aldrig kommer blir ett fel, så att kommandot alltid tar slut. */
async function inom<T>(ms: number, lofte: Promise<T>, mening: string): Promise<T> {
  let klocka: NodeJS.Timeout | undefined;
  const forLange = new Promise<never>((_, nekad) => {
    klocka = setTimeout(() => nekad(new Error(mening)), ms);
  });
  try {
    return await Promise.race([lofte, forLange]);
  } finally {
    clearTimeout(klocka);
  }
}

/** Datorns Chrome som ritare. Utan grafikkort räknar processorn bilden, och då blir den lika varje gång. `avbryt` stänger Chrome. */
export async function oppnaRitare(val: {
  docka: Uint8Array; bord: Uint8Array; bild: { readonly bredd: number; readonly hojd: number }; grafikkort?: boolean; avbryt?: AbortSignal;
}): Promise<{ rita: Ritare; stang(): Promise<void> }> {
  const { docka, bord, bild: { bredd, hojd }, grafikkort = false, avbryt } = val;
  const kod = await byggKod(join(import.meta.dirname, 'sida/filma.ts'));
  const html = `<!doctype html><html lang="sv"><meta charset="utf-8"><title>Filmar dockan</title><link rel="icon" href="data:,"><script type="module" src="/kod.js?bredd=${bredd}&hojd=${hojd}"></script>`;
  const svar: Readonly<Record<string, readonly [typ: string, innehall: string | Uint8Array]>> = {
    '/': ['text/html; charset=utf-8', html],
    '/kod.js': ['text/javascript; charset=utf-8', kod],
    '/docka.glb': ['model/gltf-binary', docka],
    '/bord.glb': ['model/gltf-binary', bord],
  };
  const { sida, stang } = await oppnaSida('about:blank', { grafikkort, egetAvbrott: avbryt !== undefined });
  // Allt som väntar på Chrome faller då på en gång, i stället för att vänta ut sin tid.
  avbryt?.addEventListener('abort', () => void stang().catch(() => {}), { once: true });
  try {
    avbryt?.throwIfAborted();
    await sida.route('**/*', async (vag) => {
      const { origin, pathname } = new URL(vag.request().url());
      const hittat = origin === SIDAN && Object.hasOwn(svar, pathname) ? svar[pathname] : undefined;
      if (!hittat) return vag.abort();
      const [contentType, innehall] = hittat;
      return vag.fulfill({ contentType, body: typeof innehall === 'string' ? innehall : Buffer.from(innehall) });
    });
    await sida.goto(`${SIDAN}/`);
    const fel = await inom(LANGST.start, sida.evaluate(async () => {
      try {
        await (globalThis as unknown as Filmstudio).inspelning;
        return null;
      } catch (orsak) {
        return orsak instanceof Error ? orsak.message : String(orsak);
      }
    }), 'Chrome blev inte klar med dockan och bordet i tid. Försök igen när datorn har mindre att göra.');
    if (fel !== null) throw new Error(fel);
    return {
      rita: (ruta) => inom(LANGST.ruta, sida.evaluate(async ({ stallning, kort }) =>
        (await (globalThis as unknown as Filmstudio).inspelning).ruta(stallning, kort), ruta), 'Chrome ritade inte en ruta i tid. Försök igen när datorn har mindre att göra.'),
      stang,
    };
  } catch (fel) {
    await stang();
    throw fel;
  }
}

/** Filmerna är medier och får aldrig hamna i Git. En länk in i repot räknas också. */
async function utanforRepot(ut: string): Promise<string> {
  const hel = resolve(ut);
  let finns = hel;
  while (!(await stat(finns).catch(() => null)) && dirname(finns) !== finns) finns = dirname(finns);
  const dit = relative(await realpath(ROT), join(await realpath(finns), relative(finns, hel)));
  if (!isAbsolute(dit) && !/^\.\.(?:[\\/]|$)/.test(dit)) throw new Error('Mappen i --ut ligger i repot. Välj en mapp utanför: filmer ligger aldrig i Git.');
  return hel;
}

type Filmval = { ut: string; docka?: string | undefined; filer?: string | undefined; grafikkort?: boolean | undefined };

export function lasVal(flaggor: string[]): Filmval {
  const { ut, ...val } = (() => {
    try {
      return parseArgs({
        args: flaggor, options: { ut: { type: 'string' }, docka: { type: 'string' }, filer: { type: 'string' }, grafikkort: { type: 'boolean' } },
      }).values;
    } catch (fel) {
      throw new Error(`Flaggorna går inte att läsa. ${KOMMANDO}`, { cause: fel });
    }
  })();
  if (!ut) throw new Error(`Säg var filmen ska ligga. ${KOMMANDO}`);
  return { ut, ...val };
}

/** Hela kommandot. Det som är tillfälligt ligger i en egen mapp, som tas bort också när något faller eller avbryts. */
export async function filma(val: Filmval, vidRuta: (klara: number, alla: number) => void, avbryt?: AbortSignal): Promise<Filmpost> {
  const ut = await utanforRepot(val.ut);
  const mapp = await mkdtemp(join(tmpdir(), 'scout-filma-'));
  try {
    if (val.docka === undefined) await skrivDockmapp(mapp);
    const docka = await lasDockfiler(val.docka ?? mapp);
    const bord = (await oppnaFiler({ filer: val.filer })).svar.get(BORDSFIL)!.innehall;
    const { uppgift: { bild } } = await planeraTagning(docka);
    const medAvbrott = avbryt && { avbryt };
    const { rita, stang } = await oppnaRitare({ docka: docka.docka.innehall, bord, bild, ...(val.grafikkort && { grafikkort: true }), ...medAvbrott });
    try {
      return await filmaDockan({ docka, ut, rita, korning: { mapp, tid: HELA_TAGNINGEN, ...medAvbrott }, vidRuta });
    } finally {
      await stang();
    }
  } finally {
    await rm(mapp, { recursive: true, force: true, maxRetries: 5 });
  }
}

const tal = (varde: number, decimaler = 1): string => varde.toFixed(decimaler).replace('.', ',');

if (import.meta.main) {
  const avbrott = new AbortController();
  // Lyssnarna ligger kvar: ett andra Ctrl+C får inte avbryta städningen.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (!avbrott.signal.aborted) console.log('Avbryter och städar …');
      avbrott.abort();
    });
  }
  try {
    const val = lasVal(process.argv.slice(2));
    const start = performance.now();
    let [forsta, sista, sagt] = [0, 0, 0];
    const post = await filma(val, (klara, alla) => {
      sista = performance.now();
      if (klara === 1) forsta = sista;
      const tiondel = Math.floor((klara / alla) * 10);
      if (tiondel === sagt) return;
      sagt = tiondel;
      console.log(`${tiondel * 10} %: ruta ${klara} av ${alla}`);
    }, avbrott.signal);
    const { klipp, uppgift: { rutor } } = post;
    const byte = await Promise.all(['tagning', ...klipp.map(({ namn }) => namn)].map(async (namn) => (await stat(join(val.ut, `${namn}.mp4`))).size));
    const [tagningen, ...klippen] = byte.map((ett) => ett / 1e6);
    const takten = (rutor - 1) / ((sista - forsta) / 1000);
    console.log(`Klart på ${tal((performance.now() - start) / 1000, 0)} s: ${klipp.length} klipp ur ${rutor} rutor, ${tal(takten)} rutor per sekund.`);
    console.log(`Klippen är ${tal(klippen.reduce((summa, ett) => summa + ett, 0), 2)} MB och hela tagningen ${tal(tagningen!, 2)} MB.`);
  } catch (fel) {
    console.error(avbrott.signal.aborted ? 'Filmningen avbröts. Ingen ny film är sparad.' : fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
