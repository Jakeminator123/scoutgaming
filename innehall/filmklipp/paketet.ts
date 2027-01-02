// Känner igen en film ur ägarens rörelsepaket på filens avtryck. Listan är på omkring 250 kB, så webbläsaren hämtar den här filen
// först när någon väljer en film.
import { MATT } from '@scout/innehall-bord/matt';
import { sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import type { Kortfoljd, Lista } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Motesklipp } from './foljd.ts';
import type { Filmklipp } from './format.ts';

export type Paketklipp = Motesklipp &
  Pick<Filmklipp, 'handling' | 'franHand' | 'riktning' | 'rutor' | 'bilderPerSekund' | 'bild' | 'utsnitt' | 'genomskinlighet'> & {
    /** Rutorna där ett kort syns, och var det togs eller lades. */
    readonly kortfoljder: readonly Kortfoljd[];
  };

/** Paketets filmer är tagna med kameran som bordets mått gäller för. */
const KAMERA = 'kamera-1';
/** Klipp ur två paket möts aldrig, för deras ställningar är inte desamma. */
const GENERATION = KVITTO.paket.slice(0, 16);

/** `avtryck` är filens SHA-256 med små bokstäver. Null när filmen inte finns i listan, eller när listan inte vet vad den visar. */
export function klippUrPaketet(avtryck: string, lista: Lista = LISTA): Paketklipp | null {
  const rad = lista.rader.find((ett) => ett.avtryck === avtryck);
  const [fran, till] = [rad && lista.poser[rad.fran], rad && lista.poser[rad.till]];
  if (!rad?.handling || !fran || !till) return null;
  const franHand = sparadKallhand(rad.mal ?? {});
  return {
    handling: rad.handling,
    plats: rad.mal?.plats ?? null,
    hand: rad.mal?.hand ?? null,
    ...(franHand !== null && { franHand }),
    kort: rad.mal?.kort ?? null,
    riktning: rad.mal?.riktning ?? null,
    fran: { namn: fran.ankare, version: fran.version },
    till: { namn: till.ankare, version: till.version },
    rutor: rad.rutor,
    bilderPerSekund: lista.bilderPerSekund,
    bild: lista.bild,
    utsnitt: { x: 0, y: 0, ...MATT.kamera.bild },
    genomskinlighet: 'gron',
    generation: GENERATION,
    kamera: KAMERA,
    bordsform: MATT.form,
    kortfoljder: rad.kort ?? [],
  };
}
