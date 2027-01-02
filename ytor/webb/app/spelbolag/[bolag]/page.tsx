import { knappklass } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Listbesked, Radlista } from '../../../delar/arbetsrad.tsx';
import { Arbetssida } from '../../../delar/arbetssida.tsx';
import { dukningen } from '../../../delar/dukning.ts';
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
        <Arbetssida
          vy="plats"
          rader={Object.fromEntries(spelen.map(({ adress }) => [adress, { ...dukningen(adress), bild: null }]))}
          rubrik={start.rubrik}
          ingress={spelen.some(({ publicerat }) => publicerat !== null) ? start.demo : undefined}
        >
          {nytt ? (
            <Besked text={start.utlagt.rad(nytt.namn)}>
              <Link href={nytt.href} prefetch={false} transitionTypes={['framat']} className={knappklass()}>{start.utlagt.lank}</Link>
            </Besked>
          ) : null}
          {andrat ? <Besked text={start.sparat[andrat.pausat ? 'pausat' : 'oppet'](andrat.namn)} /> : null}
          <section aria-label={start.lobbyn.rubrik}>
            <Lobbyrad adress={lobbylank(bolag)} />
            <p className="text-base text-pretty text-svag">{start.lobbyn.rad}</p>
          </section>
          {farSkapa ? (
            <Link
              href={`${bolagetsAdress(bolag.slug)}/nytt`}
              prefetch={false}
              transitionTypes={['framat']}
              className={knappklass({ slag: 'primar', storlek: 'stor', className: 'self-start' })}
            >
              {start.nytt}
            </Link>
          ) : null}
          {spelen.length === 0 ? (
            <Listbesked rubrik={start.tomt.rubrik}>{start.tomt.rad}</Listbesked>
          ) : (
            <Radlista namn={start.rubrik}>
              {spelen.map((spel) => (
                <Bolagsspel key={spel.id} spel={kortet(spel, bolag, rundor)} knappar={knapparna(spel, bolag.slug, farSkapa)} bolag={bolag.slug} />
              ))}
            </Radlista>
          )}
        </Arbetssida>
      </Bolagsskal>
    );
  },
  medBolag('spel.lasa', lasSpelsidan),
);

/** Det som just blev gjort, överst på sidan. */
function Besked({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <output className="flex flex-wrap items-center gap-x-4 gap-y-3 text-lg">
      <span className="flex min-w-0 flex-1 basis-56 items-start gap-2.5 wrap-anywhere">
        <Bock aria-hidden className="mt-1 size-5 shrink-0 text-godkant" />
        {text}
      </span>
      {children}
    </output>
  );
}
