// Det enda villkoret för om ett spel går att spela. Lobbyn, uppslaget, spelstarten, oppet och chefens lista läser det.
import { SPELTYPER } from '../adress.ts';

/** I frågan heter identity.operators o och publish.games g. En återkallad scen ändrar inte svaret. */
export const SPELBART = `o.status = 'active' AND g.status = 'live' AND g.current_version IS NOT NULL
  AND g.kind IN (${SPELTYPER.map((spel) => `'${spel}'`).join(', ')})`;
