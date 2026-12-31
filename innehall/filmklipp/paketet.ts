// Känner igen en film ur ägarens rörelsepaket på filens avtryck. Listan är på omkring 250 kB, så webbläsaren hämtar den här filen
// först när någon väljer en film.
import { MATT } from '@scout/innehall-bord/matt';
import type { Kortfoljd, Rad } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Motesklipp } from './foljd.ts';
import type { Filmklipp } from './format.ts';

export type Paketklipp = Motesklipp &
  Pick<Filmklipp, 'handling' | 'riktning' | 'rutor' | 'bilderPerSekund' | 'bild' | 'utsnitt' | 'genomskinlighet'> & {
    /** Rutorna där ett kort syns, och var det togs eller lades. */
    readonly kortfoljder: readonly Kortfoljd[];
  };

/** Paketets filmer är tagna med kameran som bordets mått gäller för. */
const KAMERA = 'kamera-1';
/** Klipp ur två paket möts aldrig, för deras ställningar är inte desamma. */
const GENERATION = KVITTO.paket.slice(0, 16);

let rader: ReadonlyMap<string, Rad> | undefined;

/** `avtryck` är filens SHA-256 med små bokstäver. Null när filmen inte finns i listan, eller när listan inte vet vad den visar. */
export function klippUrPaketet(avtryck: string): Paketklipp | null {
  rader ??= new Map(LISTA.rader.map((rad) => [rad.avtryck, rad]));
  const rad = rader.get(avtryck);
  const [fran, till] = [rad && LISTA.poser[rad.fran], rad && LISTA.poser[rad.till]];
  if (!rad?.handling || !fran || !till) return null;
  return {
    handling: rad.handling,
    plats: rad.mal?.plats ?? null,
    hand: rad.mal?.hand ?? null,
    kort: rad.mal?.kort ?? null,
    riktning: rad.mal?.riktning ?? null,
    fran: { namn: fran.ankare, version: fran.version },
    till: { namn: till.ankare, version: till.version },
    rutor: rad.rutor,
    bilderPerSekund: LISTA.bilderPerSekund,
    bild: LISTA.bild,
    utsnitt: { x: 0, y: 0, ...MATT.kamera.bild },
    genomskinlighet: 'gron',
    generation: GENERATION,
    kamera: KAMERA,
    bordsform: MATT.form,
    kortfoljder: rad.kort ?? [],
  };
}
