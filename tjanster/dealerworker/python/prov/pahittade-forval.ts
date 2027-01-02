// Påhittade förval till steget mun, med samma nycklar och form som den riktiga filen. Den ligger utanför Git, se LAS-MIG.md.
//
// Talen är valda för hand och räknade ur en enkel formel. De är inte mätta, och inget är hämtat ur den riktiga filen. Ändras
// filens form i games ändras den här med.

/** Ansiktsmätningens punkter längs läpparna, från höger mungipa till vänster. En rad per varv, utifrån och in. */
const OVERLAPPEN = [
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291],
  [76, 184, 74, 73, 72, 11, 302, 303, 304, 408, 306],
  [62, 183, 42, 41, 38, 12, 268, 271, 272, 407, 292],
  [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308],
];
const UNDERLAPPEN = [
  [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291],
  [76, 77, 90, 180, 85, 16, 315, 404, 320, 307, 306],
  [62, 96, 89, 179, 86, 15, 316, 403, 319, 325, 292],
  [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],
];
const PUNKTER = 468;

/**
 * Ett leende i ögonavstånd: mungiporna går 0,08 utåt och 0,04 uppåt, och mitten av läpparna går isär med `glipa`. Alla andra
 * punkter står still.
 */
function leendet(glipa: number): number[][] {
  const falt = Array.from({ length: PUNKTER }, () => [0, 0, 0]);
  for (const [lappen, hall] of [[OVERLAPPEN, 0.5], [UNDERLAPPEN, -0.5]] as const) {
    for (const varv of lappen) {
      for (const [nr, punkt] of varv.entries()) {
        const sida = nr / 5 - 1;
        falt[punkt] = [0.08 * sida, 0.04 * sida ** 2 + hall * glipa * (1 - sida ** 2), 0];
      }
    }
  }
  return falt;
}

const bada = (tal: number): { Left: number; Right: number } => ({ Left: tal, Right: tal });
const blunda = { varde: 0.5, oppning_kvar: 0.2 };
const halvvags = { andel: 0.5 };
const isidled = { vag: 0.3 };
const uppNer = { vag: 0.1 };

export const PAHITTADE_FORVAL = {
  enhet: 'påhittade tal',
  matt: {
    leende_stangt: { falt: leendet(0), varde: bada(0.5), ogat_oppet: bada(1), blink: bada(0) },
    leende_tander: { falt: leendet(0.1), glipa: 0.1, lappvarde: 0.5, varde: bada(0.5), ogat_oppet: bada(1), blink: bada(0) },
    oppen_mun: { glipa_per_jawOpen: 0.5, mungipans_vikt: 0.5, glipa_i_bilden: 0.25, varde: 0.5 },
    bryn: { lyft: { inre: bada(0.1), yttre: bada(0.1) }, varde: { browInnerUp: 0.5, browOuterUpLeft: 0.5, browOuterUpRight: 0.5 } },
    blunda_Left: blunda,
    blunda_Right: blunda,
    blick_ner_lock_Left: halvvags,
    blick_ner_lock_Right: halvvags,
    blick_Up: uppNer,
    blick_Down: uppNer,
    blick_In: isidled,
    blick_Out: isidled,
  },
};
