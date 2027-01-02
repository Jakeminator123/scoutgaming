import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { belopp } from '@scout/visning-utseende/belopp';
import { bildadress } from '../../delar/lager.ts';
import { Valrad } from '../../delar/valrad.tsx';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';

/** Insatsen och språket, det som skiljer två spelbord åt. */
export function bordsfakta(spel: Pick<LobbySpel, 'sprak' | 'valuta' | 'minMinor' | 'maxMinor'>, sprak: Sprak): string {
  const ord = lobby[sprak].kort;
  return `${ord.franTill(belopp(spel.minMinor, spel.valuta, sprak), belopp(spel.maxMinor, spel.valuta, sprak))} · ${ord.spraknamn[spel.sprak]}`;
}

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
    <ul aria-label={namn} className="border-t border-linje">
      {spelen.map((spel) => (
        <li key={spel.adress}>
          <Valrad
            ersatt
            href={vag(spel.adress)}
            rad={spel.adress}
            namn={spel.namn}
            fakta={bordsfakta(spel, sprak)}
            bild={bildadress(spel.stillbild)}
            valt={spel === valt ? lobby[sprak].kort.valt : undefined}
          />
        </li>
      ))}
    </ul>
  );
}
