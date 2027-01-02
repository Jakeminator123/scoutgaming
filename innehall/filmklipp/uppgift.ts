// Ett filmklipps uppgift, i den form som klippvalen prövar mot ett kort. Ren kod, så skärmen kan läsa den.
import { sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import type { Klippuppgift } from '@scout/innehall-rorelsescheman/format';
import type { Filmklipp } from './format.ts';

type Klippfalt = Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor' | 'bilderPerSekund' | 'kamera'
  | 'bordsform' | 'rattighet'>;

/** Ett tomt mål utelämnas, som i ett schema. Källhanden utelämnas också när det är handen närmast före. */
export const somUppgift = ({
  handling, plats, hand, franHand, kort, riktning, fran, till, rutor, bilderPerSekund, kamera, bordsform, rattighet,
}: Klippfalt): Klippuppgift => ({
  slag: 'film', handling,
  mal: {
    ...(plats === null ? {} : { plats }), ...(hand === null ? {} : { hand }), ...(kort === null ? {} : { kort }), ...(riktning === null ? {} : { riktning }),
    ...(sparadKallhand({ hand, franHand }) === null ? {} : { franHand }),
  },
  fran, till, rutor, bilderPerSekund, bordsform, kamera, rattighet,
});
