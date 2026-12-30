import { Sektion, Sida, Tomt } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { lasKalla } from '../../../delar/las.ts';
import { lobbylank } from '../../../delar/lobbylank.ts';
import { Lobbyrad } from '../../../delar/lobbyrad.tsx';
import { medBolag } from '../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../sida.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { Bolagsskal } from '../bolagsskal.tsx';
import { Bolagsspel } from '../bolagsspel.tsx';
import { kortet, lasRundor, lasSpelsidan, type Spelsidan } from './spelen.ts';

export const metadata: Metadata = { title: start.rubrik };

export default skyddadSida<'/spelbolag/[bolag]', Spelsidan>(
  '/spelbolag/[bolag]',
  async ({ aktor, delar, data: { bolag, harFlera, spelen } }) => {
    // Rundorna läses för sig, när sidans egen läsning är stängd. Går det inte står resten av sidan kvar.
    const rundor = spelen.length === 0
      ? null
      : await lasKalla('bolagets rundor', (tx) => medBolag('rapport.lasa', lasRundor(new Date()))(tx, aktor, { delar }));
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
        <Sida rubrik={start.rubrik} ingress={spelen.some(({ publicerat }) => publicerat !== null) ? start.demo : undefined}>
          <Sektion {...start.lobbyn}>
            <Lobbyrad adress={lobbylank(bolag)} />
          </Sektion>
          {spelen.length === 0 ? (
            <Tomt rubrik={start.tomt.rubrik}>{start.tomt.rad}</Tomt>
          ) : (
            <ul aria-label={start.rubrik} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-4">
              {spelen.map((spel) => (
                <li key={spel.id} className="min-w-0">
                  <Bolagsspel spel={kortet(spel, bolag, rundor)} />
                </li>
              ))}
            </ul>
          )}
        </Sida>
      </Bolagsskal>
    );
  },
  medBolag('spel.lasa', lasSpelsidan),
);
