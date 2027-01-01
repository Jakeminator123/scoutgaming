import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { bildadress } from '../../delar/lager.ts';
import { Spelkort } from '../../delar/spelkort.tsx';
import type { Sprak } from '../../texter/sprak.ts';

/** Ett bolags spelbord att välja bland. vag ger lobbyns adress med bordet valt. */
export function Spelbordslista({
  namn,
  spelen,
  valt,
  sprak,
  vag,
}: {
  namn: string;
  spelen: readonly LobbySpel[];
  valt: LobbySpel | null;
  sprak: Sprak;
  vag: (bord: string) => string;
}) {
  return (
    <ul aria-label={namn} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3 sm:gap-4">
      {spelen.map((spel) => (
        <li key={spel.adress} className="min-w-0">
          <Spelkort spel={spel} sprak={sprak} bild={bildadress(spel.stillbild)} href={vag(spel.adress)} vald={spel === valt} />
        </li>
      ))}
    </ul>
  );
}
