import { Lankknapp, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { lasKalla } from '../../../delar/las.ts';
import { lobbylank } from '../../../delar/lobbylank.ts';
import { Lobbyrad } from '../../../delar/lobbyrad.tsx';
import { medBolag } from '../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../sida.ts';
import { start } from '../../../texter/spelbolag/start.ts';
import { Bolagsskal } from '../bolagsskal.tsx';
import { Bolagsspel } from '../bolagsspel.tsx';
import { bolagetsAdress } from '../bolagsval.ts';
import { knapparna, kortet, lasRundor, lasSpelsidan, sparat, type Spelsidan, utlagt } from './spelen.ts';

export const metadata: Metadata = { title: start.rubrik };

export default skyddadSida<'/spelbolag/[bolag]', Spelsidan>(
  '/spelbolag/[bolag]',
  async ({ aktor, delar, sok, data: { bolag, harFlera, spelen, farSkapa } }) => {
    // Rundorna läses för sig, när sidans egen läsning är stängd. Går det inte står resten av sidan kvar.
    const rundor = spelen.length === 0
      ? null
      : await lasKalla('bolagets rundor', (tx) => medBolag('rapport.lasa', lasRundor(new Date()))(tx, aktor, { delar }));
    const nytt = utlagt(spelen, bolag, sok.get('utlagt'));
    const andrat = sparat(spelen, sok.get('sparat'));
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
        <Sida
          rubrik={start.rubrik}
          ingress={spelen.some(({ publicerat }) => publicerat !== null) ? start.demo : undefined}
          atgarder={farSkapa ? <Lankknapp href={`${bolagetsAdress(bolag.slug)}/nytt`} slag="primar">{start.nytt}</Lankknapp> : undefined}
        >
          {nytt ? (
            <Besked text={start.utlagt.rad(nytt.namn)}>
              <Lankknapp href={nytt.href}>{start.utlagt.lank}</Lankknapp>
            </Besked>
          ) : null}
          {andrat ? <Besked text={start.sparat[andrat.pausat ? 'pausat' : 'oppet'](andrat.namn)} /> : null}
          <Sektion {...start.lobbyn}>
            <Lobbyrad adress={lobbylank(bolag)} />
          </Sektion>
          {spelen.length === 0 ? (
            <Tomt rubrik={start.tomt.rubrik}>{start.tomt.rad}</Tomt>
          ) : (
            <ul aria-label={start.rubrik} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-4">
              {spelen.map((spel) => (
                <li key={spel.id} className="min-w-0">
                  <Bolagsspel spel={kortet(spel, bolag, rundor)} knappar={knapparna(spel, bolag.slug, farSkapa)} bolag={bolag.slug} />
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

/** Det som just blev gjort, överst på sidan. */
function Besked({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <output className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-godkant/40 bg-godkant/10 p-3 text-base sm:px-4">
      <span className="flex min-w-0 flex-1 basis-56 items-start gap-2.5 wrap-anywhere">
        <Bock aria-hidden className="mt-0.5 size-5 shrink-0 text-godkant" />
        {text}
      </span>
      {children}
    </output>
  );
}
