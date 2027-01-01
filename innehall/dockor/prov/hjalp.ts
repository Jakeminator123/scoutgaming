// En docka som kontrollen godkänner, gjord i kod av provdockan. Hon är klossar och hör inte till någon.
import { medDokument } from '@scout/innehall-rigg/baka';
import { HANDPROFILER } from '@scout/innehall-rigg/format';
import { provdocka } from '@scout/prov-klick/provdocka';

/** Filens dokument. Proven ändrar i det fritt. */
export type Dokument = any;

/** Så skriver programmen prefixet framför en leds namn. Riggen stryker alla fyra. */
export const PREFIX = ['mixamorig:', 'mixamorig_', 'mixamorig', 'mixamorig1:'] as const;

/** Provdockans egna mått i meter: höjden, handled till knoge, knoge till yttersta leden i långfingret, och huden utanför den. */
const [HOJD, RYGG, FINGER, TOPP] = [1.72, 0.095, 0.075, 0.02];

/** Provdockan med fingrarna flyttade tills båda händerna har måtten, i millimeter för en person på 1 730. `andra` ändrar resten. */
export function docka({ handrygg, langd }: { handrygg: number; langd: number } = HANDPROFILER.profiler.man!, andra: (dok: Dokument) => void = () => {}): Uint8Array<ArrayBuffer> {
  const meter = HOJD / HANDPROFILER.referensMm;
  const skala = { knoge: (handrygg * meter) / RYGG, finger: ((langd - handrygg) * meter - TOPP) / FINGER };
  return medDokument(provdocka(), (dokument) => {
    const dok = dokument as Dokument;
    for (const nod of dok.nodes) {
      const [, finger, nr] = /^(?:Left|Right)Hand(Index|Middle|Ring|Pinky)(\d)$/.exec(nod.name) ?? [];
      if (!finger) continue;
      nod.translation[0] *= nr === '1' ? skala.knoge : skala.finger;
      // Långfingret ligger lite snett från handleden. Rakt fram är måtten exakta.
      if (finger === 'Middle') nod.translation[2] = 0;
    }
    andra(dok);
  });
}
