// Höjderna i en hög av kort. Ett lager är lite högre än ett kort är tjockt, och i springan ligger skuggan från kortet ovanför.
import { MATT } from '@scout/innehall-bord/matt';

export const LYFT = {
  /** Från ett kort till nästa. */
  steg: MATT.kort.tjocklek + 0.00016,
  /** Skuggan över ytan, och kortets undersida över ytan. Djupet räcker till på två meters håll så länge det skiljer 0,05 mm. */
  skugga: 0.00008,
  kort: 0.00016,
} as const;

/** Höjden för ytan under ett kort i lagret, där 0 är filten. */
export const lageryta = (lager: number): number => lager * LYFT.steg;
/** Höjden för kortets mitt när det ligger i lagret. */
export const vilohojd = (lager: number): number => lageryta(lager) + LYFT.kort + MATT.kort.tjocklek / 2;
