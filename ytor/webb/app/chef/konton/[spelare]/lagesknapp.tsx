'use client';

import type { Spelarstatus } from '@scout/grund-planbok/konto';
import { Bekrafta, Falt, Knapp } from '@scout/visning-utseende';
import { useRef, useState, useSyncExternalStore } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { oklart } from '../../../../texter/chef/bolag.ts';
import { orsak as ord } from '../../../../texter/chef/konton.ts';
import { spelarkontofel } from '../../../../texter/fel/spelarkonto.ts';
import { type Atgard, atgarder, LANGSTA_ORSAK, lasOrsak } from '../atgarder.ts';

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = felmening(spelarkontofel);
const lasOm = (): void => location.reload();
/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};

/**
 * Knapparna för kontots läge. Ett tryck frågar och tar emot orsaken, och efter ett ja läses sidan om, så att den alltid visar
 * det som servern har sparat. Knapparna delar lås: efter ett oklart svar går inget att ändra förrän sidan är läst igen.
 */
export function Lagesknappar({ spelare, status }: { spelare: string; status: Spelarstatus }) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [lage, setLage] = useState(REDO);
  const [klart, setKlart] = useState(false);
  const [vald, setVald] = useState<Atgard | null>(null);
  const [orsak, setOrsak] = useState('');
  const [brist, setBrist] = useState(false);
  const falt = useRef<HTMLInputElement>(null);
  const [andring] = useState(() => skapaAndring<true>({
    visa: setLage,
    klar: () => {
      setKlart(true);
      lasOm();
    },
    las: lasJa,
  }));

  const val = atgarder(status);
  if (val.length === 0) return null;

  // Knappen laddar tills den nya sidan är framme.
  const arbetar = lage.laddar || klart;

  function oppna(atgard: Atgard) {
    if (!lage.last) setLage(REDO);
    setOrsak('');
    setBrist(false);
    setVald(atgard);
  }

  function ja() {
    if (lage.last) return lasOm();
    const skal = lasOrsak(orsak);
    setBrist(skal === null);
    if (skal === null || vald === null) return falt.current?.focus();
    void andring.gor('/api/chef/spelare', { spelare, lage: vald.lage, skal });
  }

  return (
    <div className="flex flex-wrap gap-2">
      {val.map((atgard) => (
        <Knapp key={atgard.lage} slag={slaget(atgard)} disabled={!levande} onClick={() => oppna(atgard)}>
          {atgard.knapp}
        </Knapp>
      ))}
      <Bekrafta
        oppen={vald !== null}
        rubrik={vald?.rubrik ?? ''}
        foljder={vald?.foljder}
        // Efter ett oklart svar blir samma knapp Läs in igen, så att den som använder tangentbord är kvar på den.
        knapp={lage.last ? oklart.knapp : (vald?.knapp ?? '')}
        slag={vald?.lage === 'closed' && !lage.last ? 'fara' : 'primar'}
        arbetar={arbetar}
        fel={lage.last ? oklart.besked : lage.fel ? mening(lage.fel) : undefined}
        onJa={ja}
        onAvbryt={() => setVald(null)}
      >
        {lage.last ? null : (
          <Falt
            ref={falt}
            etikett={ord.etikett}
            hjalp={ord.hjalp}
            fel={brist ? ord.fel : undefined}
            value={orsak}
            onChange={({ target }) => {
              setOrsak(target.value);
              setBrist(false);
            }}
            readOnly={arbetar}
            maxLength={LANGSTA_ORSAK}
            autoComplete="off"
            required
          />
        )}
      </Bekrafta>
    </div>
  );
}

/** Bara det som inte går att ångra är rött. */
const slaget = ({ lage }: Atgard) => (lage === 'closed' ? 'fara' : 'sekundar');
