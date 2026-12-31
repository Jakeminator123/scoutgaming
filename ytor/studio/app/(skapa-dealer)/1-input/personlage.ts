// Vad personens kort visar i varje läge. Ren kod. Läget räknas av servern, i innehall/personer.
import type { Kortlage } from '@scout/innehall-personer/format';
import { SAMTYCKESTEXT, UTKAST } from '@scout/innehall-personer/samtyckestext';
import type { Ton } from '@scout/visning-utseende';
import { personer as ord } from '../../../texter/personer.ts';

/** Ett ja till ett utkast sparas, men räknas aldrig. Regeln står i innehall/personer. */
export const arUtkast = SAMTYCKESTEXT.version.startsWith(UTKAST);

export type Kortvisning = {
  ton: Ton;
  ord: string;
  /** Texten går bara att läsa och säga ja till medan samtycket saknas. */
  lasTexten: boolean;
  /** Varför Ta emot är låst. null: kortet har inga knappar alls. */
  last: string | null;
  /** Det som står i stället för knapparna. */
  rad: string | null;
  /** Ta tillbaka samtycket. Ett ja till ett utkast syns inte i läget, så då finns knappen också när samtycket saknas. */
  taTillbaka: boolean;
};

const { lagen, taEmot, raderas, raderad } = ord;

const VISNING: Readonly<Record<Kortlage, Kortvisning>> = {
  'samtycke-saknas': { ton: 'varning', ord: lagen['samtycke-saknas'], lasTexten: true, last: taEmot.utanSamtycke, rad: null, taTillbaka: arUtkast },
  'bevis-saknas': { ton: 'varning', ord: lagen['bevis-saknas'], lasTexten: false, last: taEmot.utanBevis, rad: null, taTillbaka: true },
  // 6.3-3 låser upp Ta emot här.
  klar: { ton: 'godkant', ord: lagen.klar, lasTexten: false, last: taEmot.kommer, rad: null, taTillbaka: true },
  raderas: { ton: 'neutral', ord: lagen.raderas, lasTexten: false, last: null, rad: raderas, taTillbaka: false },
  raderad: { ton: 'neutral', ord: lagen.raderad, lasTexten: false, last: null, rad: raderad, taTillbaka: false },
};

export const kortvisning = (lage: Kortlage): Kortvisning => VISNING[lage];
