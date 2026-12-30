// Insatsnivåerna som en människa läser dem: ett namn och talen ur granser.ts, som aldrig kopieras hit.
// En nivå är bara insatser, marker och påfyllning. Den har ingen plats och ingen bild; bilden är scenens.
// Talen är hela marker och är till för att visas. Ören kommer bara ur spelgranser().
import { ROOM_LIMIT_PRESETS } from './granser.ts';
import type { Gransniva } from './granser.ts';

export type RoomLimitProfile = {
  id: Gransniva; label: string; min: number; max: number; sideMax: number; chips: number[]; refill: number; stakes: string;
};

// En ny nivå utan namn här är ett typfel. Nyckeln sparas och visas aldrig; namnet visas och sparas aldrig.
const NAMN: Readonly<Record<Gransniva, string>> = Object.freeze({ casual: 'Låg', prive: 'Mellan', high: 'Hög' });

export const roomLimitProfileNote: string =
  'Samma spel och regler. Skillnaden är insatsnivå, marker och påfyllning av spelpengar.';

/** Svensk tusentalsavgränsning, som är ett hårt mellanslag: 25 000. */
export function formatAmount(value: number): string {
  return value.toLocaleString('sv-SE');
}

/** Nivåerna i kontraktets ordning. Varje anrop ger egna objekt, så att anroparen aldrig når kontraktets listor. */
export function roomLimitProfiles(): RoomLimitProfile[] {
  return (Object.keys(ROOM_LIMIT_PRESETS) as Gransniva[]).map((id) => {
    const { min, max, sideMax, chips, refill } = ROOM_LIMIT_PRESETS[id];
    return { id, label: NAMN[id], min, max, sideMax, chips: [...chips], refill, stakes: `${formatAmount(min)}–${formatAmount(max)}` };
  });
}
