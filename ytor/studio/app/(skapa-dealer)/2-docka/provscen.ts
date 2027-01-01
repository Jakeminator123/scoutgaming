// Rörelseprovet utan React: hämtar dockan och provets rörelser, spelar dem i följd, spelar igen och städar.
//
// Provet är till för att granska rörelserna, så till skillnad från kartans dockscen räcker det att en enda saknas för att det ska
// bli ett fel. Inget här skickar något till servern.
import type { KortId } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Dockdel, Granskning, Provrorelse } from '@scout/innehall-dockor/format';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import type { Bordskort, Docka, Dockled, Niva, Uppspelare } from '@scout/visning-scen3d';
import { valoren } from '../../../spelplan.ts';
import { studioadress } from '../../../steg.ts';
import { rorelseprovet as ord } from '../../../texter/granska.ts';
import type { Bordet } from './dockan.tsx';
import { narbilder, type Ruta } from './narbilder.ts';

/** `docka` är den lätta filens id. `rutor` läses före varje bild: var på ytan varje del ska synas nu. */
export type Provunderlag = {
  readonly docka: string;
  readonly rorelser: NonNullable<Granskning['rorelser']>;
  readonly bordet: Omit<Bordet, 'bordsfil'> & { readonly bordsfil: string };
  rutor(): readonly { readonly del: Dockdel; readonly ruta: Ruta }[];
};

/** `vilar` är före den första spelningen, och `klar` efter den. Ett fel stänger scenen: börja om med en ny yta. */
export type Provlage =
  | { readonly slag: 'laddar' }
  | { readonly slag: 'klar'; readonly prov: 'vilar' | 'spelar' | 'klar' }
  | { readonly slag: 'fel'; readonly mening: string };

export type Provscen = {
  /** Från början med ett tomt bord, också mitt i. Gör inget förrän dockan syns. */
  spela(): void;
  stang(): void;
};

/** Med skugga och full skärpa: den som granskar tittar på pupiller och på händer mot filten. */
const NIVA: Niva = 'telefon';
/** Så länge får en rörelse hämtas, svaret och innehållet tillsammans, i ms. Samma gränser som i 3-rorelser/dockscen.ts. */
const LANGSTA_HAMTNING = 15_000;
/** Så länge får 3D-koden hämtas, i ms. */
const LANGSTA_KOD = 30_000;

/** Nekas när tiden är ute. En import går inte att avbryta, och kan annars vänta för alltid. */
function inom<T>(ms: number, vad: Promise<T>): Promise<T> {
  const { promise: forSent, reject } = Promise.withResolvers<never>();
  const klocka = setTimeout(() => reject(new Error(ord.gickInte)), ms);
  return Promise.race([vad, forSent]).finally(() => clearTimeout(klocka));
}

const filen = (id: string): string => studioadress(`/api/fil/${id}`);

/** Kortet som rörelsen lägger, med en påhittad valör. */
function kortet({ plats, hand, kort }: Provrorelse): Bordskort | null {
  if (kort === null) return null;
  const id = `P${plats}H${hand}C${kort}` as KortId;
  return { id, motiv: valoren(id) };
}

/** Börjar hämta genast. Med `sjalv` spelas provet en gång så fort dockan syns. `hamta` och `ladda` är till för provet: nätet och 3D-koden. */
export function skapaProvscen(
  yta: HTMLCanvasElement,
  { docka: dockfil, rorelser, bordet: { bordsfil, bord, sko, slask }, rutor }: Provunderlag,
  sjalv: boolean,
  vidLage: (lage: Provlage) => void,
  { hamta = fetch, ladda = () => import('@scout/visning-scen3d') }: {
    hamta?: typeof fetch;
    ladda?: () => Promise<Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare'>>;
  } = {},
): Provscen {
  const stangning = new AbortController();
  let uppspelare: Uppspelare | null = null;
  let dockan: Docka | null = null;
  let led: readonly Dockled[] = [];

  const stang = (): void => {
    dockan = null;
    stangning.abort();
    uppspelare?.stang();
    uppspelare = null;
  };
  /** En stängd scen säger inget mer. */
  const visa = (prov: 'vilar' | 'spelar' | 'klar'): void => {
    if (!stangning.signal.aborted) vidLage({ slag: 'klar', prov });
  };
  const faller = (mening: string): void => {
    if (stangning.signal.aborted) return;
    stang();
    vidLage({ slag: 'fel', mening });
  };
  /** Scenens egna fel går att visa som de är. */
  const meningen = (fel: unknown): string => (fel instanceof Error && fel.message ? fel.message : ord.gickInte);

  const las = async ({ fil }: { fil: string }): Promise<Bakning> => {
    try {
      const signal = AbortSignal.any([stangning.signal, AbortSignal.timeout(LANGSTA_HAMTNING)]);
      const [{ lasBakning }, svar] = await Promise.all([inom(LANGSTA_HAMTNING, import('@scout/innehall-rigg/bakfil')), hamta(filen(fil), { signal })]);
      const innehall = new Uint8Array(await svar.arrayBuffer());
      if (svar.ok) return await lasBakning(innehall);
    } catch {
      // Webbläsarens och filens egna fel är inte skrivna för den som läser sidan.
    }
    throw new Error(ord.gickInte);
  };

  const spela = (): void => {
    if (!dockan) return;
    try {
      dockan.spela(led, { bord: { kort: [] }, klar: () => visa('klar') });
      visa('spelar');
    } catch (fel) {
      faller(meningen(fel));
    }
  };

  const oppna = async (): Promise<void> => {
    const [dorr, bakningar] = await Promise.all([
      inom(LANGSTA_KOD, ladda()).catch(() => Promise.reject(new Error(ord.gickInte))),
      Promise.all(rorelser.map(las)),
    ]);
    if (stangning.signal.aborted) return;
    const denna = dorr.skapaUppspelare({
      yta,
      scen: {
        sceneId: 'provet', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
        bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
      },
      filer: { bord: bordsfil },
      niva: NIVA,
      fel: faller,
    });
    uppspelare = denna;
    denna.bytTillbehor({ sko, slask });
    // Tom tills dockan finns: ytan ligger bakom hela provet, och bordets kamera hade synts mellan rutorna.
    denna.narbilder(() => (dockan ? narbilder(dockan.punkt, rutor()) : []));
    await denna.klar;
    // Den sista rörelsen slutar i vilan.
    const ny = await denna.docka({ fil: filen(dockfil), vila: bakningar.at(-1) ?? null });
    if (stangning.signal.aborted) return;
    dockan = ny;
    led = rorelser.map((rorelse, nr) => ({ bakning: bakningar[nr]!, lagger: kortet(rorelse) }));
    denna.rita();
    visa('vilar');
    if (sjalv) spela();
  };
  oppna().catch((fel: unknown) => faller(meningen(fel)));

  return { spela, stang };
}
