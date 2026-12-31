import { Lankknapp, Sida, Sidfot } from '@scout/visning-utseende';
import type { ReactElement, ReactNode } from 'react';
import { hemmet, type Spelaruppgifter } from '../app/profil/spelaruppgifter.ts';
import { bordet } from '../texter/spelare/bordet.ts';
import { lobby } from '../texter/spelare/lobby.ts';
import { Sidsprak } from './sidsprak.tsx';
import { Spelarhuvud } from './spelarhuvud.tsx';
import type { Menyvag } from './spelarmeny.ts';
import { Utloggning } from './utloggning.tsx';

/** Ramen för spelarens egna sidor: samma huvud som i lobbyn, rubriken, vägen till lobbyn och sidfoten. Allt på profilens språk. */
export function Spelarsida({
  har,
  rubrik,
  ingress,
  uppgifter: { spelare, bolag },
  children,
}: {
  /** Sidan man är på. Den märks i menyn. */
  har: Menyvag;
  rubrik: string;
  ingress?: string;
  uppgifter: Spelaruppgifter;
  children: ReactNode;
}): ReactElement {
  const { sprak } = spelare;
  const hem = hemmet(bolag);
  return (
    <div lang={sprak} className="flex flex-1 flex-col">
      {/* Efter layoutens, som bara vet webbläsarens språk. */}
      <Sidsprak onskat={sprak} />
      <Spelarhuvud
        sprak={sprak}
        spelare={{ lage: 'inne', ...spelare }}
        tillbaka={har}
        bolag={bolag ?? undefined}
        har={har}
        loggaUt={<Utloggning yta="player" till={hem.efterUtloggning} sprak={sprak} />}
      />
      <Sida bred rubrik={rubrik} ingress={ingress} atgarder={<Lankknapp href={hem.lobby}>{bordet[sprak].lobby}</Lankknapp>}>
        {children}
      </Sida>
      <Sidfot bred>{lobby[sprak].sidfot}</Sidfot>
    </div>
  );
}
