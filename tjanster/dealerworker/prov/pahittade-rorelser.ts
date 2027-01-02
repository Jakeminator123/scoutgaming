// Två helt påhittade rörelselistor av olika form, och deras rörelser. De visar att jobbet inte är låst till ett visst pakets handlingar,
// platser, ankare, takt eller antal. Avtryck, versioner och namn är påhittade, och rörelserna är bara ett kort som glider rakt fram.
import type { Ruta, Spar } from '@scout/innehall-rorelser/format';
import type { Lista, Mal, Pos, Rad } from '@scout/innehall-rorelser/paket/format';

/** Avtrycket för påhittad film nummer `nr`, 1 till 255. */
export const avtryck = (nr: number): string => nr.toString(16).padStart(2, '0').repeat(32);

function film(nr: number, fran: string, till: string, rutor: number, uppgift: Pick<Rad, 'handling' | 'mal' | 'kort'>): Rad {
  return { avtryck: avtryck(nr), kategori: 'prov', mapp: 'L1', niva: 1, fran, till, rutor, segment: [String(nr).padStart(12, '0')], ...uppgift };
}
const pos = (ankare: string, version: string, mal?: Mal): Pos => ({ ankare, version: version.repeat(16), ...(mal ? { mal } : {}) });

/** Hela givar: kortet landar i filmen, och handen är tillbaka när den slutar. */
export const HELA: Lista = {
  bilderPerSekund: 30,
  bild: { bredd: 640, hojd: 360 },
  poser: { vilar: pos('vilar', 'a'), greppet: pos('greppet', 'c') },
  rader: [
    film(1, 'vilar', 'greppet', 11, { handling: 'hamta' }),
    film(3, 'greppet', 'greppet', 21, { handling: 'lagg', mal: { plats: 2, hand: 1, kort: 1 }, kort: [{ rutor: [0, 12], lagger: 'P2H1C1' }] }),
    film(4, 'greppet', 'greppet', 25, { handling: 'lagg', mal: { plats: 5, hand: 1, kort: 1 }, kort: [{ rutor: [0, 14], lagger: 'P5H1C1' }] }),
    film(5, 'greppet', 'vilar', 31, { handling: 'lagg', mal: { kort: 1 }, kort: [{ rutor: [0, 10], lagger: 'DC1' }] }),
  ],
};

const [TREDJE, FJARDE]: readonly [Mal, Mal] = [{ plats: 3, hand: 2, kort: 3 }, { plats: 3, hand: 2, kort: 4 }];
/** Kapade led: kortet läggs i en film, och handen går hem i nästa. Där syns inget kort. */
export const KAPADE: Lista = {
  bilderPerSekund: 25,
  bild: { bredd: 360, hojd: 640 },
  poser: { norr: pos('norr', '1'), soder: pos('soder', '3'), 'mal-tre': pos('over-filten', '4', TREDJE), 'mal-fyra': pos('over-filten', '5', FJARDE) },
  rader: [
    film(17, 'norr', 'soder', 9, { handling: 'strack' }),
    film(19, 'soder', 'mal-tre', 14, { handling: 'kort-ut', mal: TREDJE, kort: [{ rutor: [0, 11], lagger: 'P3H2C3' }] }),
    film(20, 'mal-tre', 'soder', 8, { handling: 'kort-hem', mal: TREDJE }),
    film(21, 'soder', 'mal-fyra', 14, { handling: 'kort-ut', mal: FJARDE, kort: [{ rutor: [0, 11], lagger: 'P3H2C4' }] }),
  ],
};

/** Rörelsen som filmen visar: kortet glider fram till landningen och ligger sedan still. Utan kort i raden syns inget. */
export function rorelseUr({ rutor, kort }: Rad): Spar {
  const landar = kort?.[0]?.rutor[1];
  const kortet = (ruta: number): Ruta['card'] =>
    (landar === undefined ? null : { c: [0.02 * Math.min(ruta, landar) - 0.2, 0.0123456789, -1.2], l: [0, 0, -1], n: [0, 1, 0] });
  // Kortspåret läser bara kortet i rutan.
  const frames = Array.from({ length: rutor }, (_, ruta) => ({ card: kortet(ruta) }) as Ruta);
  return { hip: [0, 0, 0], frames, synligt: frames.map(({ card }) => card !== null), ...(landar === undefined ? {} : { rests: landar }) };
}
