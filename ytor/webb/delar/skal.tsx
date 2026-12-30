import type { Yta } from '@scout/grund-konton/regler';
import { type Menyval, Sidhuvud } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactNode } from 'react';
import { Utloggning } from './utloggning.tsx';

type Val = {
  /** Dit märket leder: ytans egen första sida. */
  hem: string;
  /** Vem sidan gäller: personen hos Scout, bolaget hos ett spelbolag. */
  vem?: string;
  /** Kontot som Logga ut stänger. */
  yta: Yta;
  meny?: readonly Menyval[];
  hoger?: ReactNode;
  children: ReactNode;
};

/**
 * Sidhuvudet på varje inloggad sida. Det ritar bara: sidan skickar in namnet och menyn.
 * På telefon, stående och på tvären, ryms bara Logga ut bredvid märket. Där står vem och hoger i stället på en egen rad
 * ovanför sidans rubrik.
 */
export function Skal({ hem, vem, yta, meny, hoger, children }: Val) {
  return (
    <>
      <Sidhuvud
        hem={hem}
        meny={meny}
        hoger={
          <>
            <div className="flex items-center gap-2 max-sm:hidden liggande:hidden">
              {vem ? <p className="max-w-64 truncate px-1 text-md text-svag">{vem}</p> : null}
              {hoger}
            </div>
            <Utloggning yta={yta} />
          </>
        }
      />
      {vem || hoger ? (
        // Ett namn ligger tätt över rubriken. En knapp behöver luft under sig, och en egen rad när texten är stor.
        <div className={klassnamn('hidden min-h-11 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 max-sm:flex sm:px-6 liggande:flex', !hoger && '-mb-6')}>
          {vem ? <p className="max-w-full truncate text-md text-svag">{vem}</p> : null}
          {hoger ? <div className="ml-auto min-w-0">{hoger}</div> : null}
        </div>
      ) : null}
      {children}
    </>
  );
}
