import type { Dealerslag } from '@scout/innehall-dockor/format';
import { Bildkort, Listrad, Sektion, Tomt, type Ton } from '@scout/visning-utseende';
import { Skanna } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Arbetssida } from '../../../../delar/arbetssida.tsx';
import { BILDNAT } from '../../../../delar/bildnat.ts';
import { Dockbild } from '../../../../delar/dockbild.tsx';
import { Scenbild } from '../../../../delar/scenbild.tsx';
import { Skal } from '../../../../delar/skal.tsx';
import { lasFiler } from '../../../../filer.ts';
import { skyddadSida } from '../../../../sida.ts';
import { dealrar as ord } from '../../../../texter/dealrar.ts';
import { type Dealerkort, dealerkorten } from './dealerkort.ts';
import { Beskedet, Egenbild, Lagesknapp, Raderaknapp } from './knapparna.tsx';
import { type Dealerunderlag, lasDealrarna } from './dealerunderlag.ts';

export const metadata: Metadata = { title: ord.rubrik };

export default skyddadSida<Dealerunderlag>('/bibliotek/dealrar', ({ aktor, data }) => {
  const { raderas, farRadera } = data;
  const korten = dealerkorten(data, lasFiler().film);
  const framme = korten.filter(({ lage }) => lage !== 'ur-listan');
  const undan = korten.filter(({ lage }) => lage === 'ur-listan');
  return (
    <Skal aktor={aktor} aktuellt="dealrar">
      <Arbetssida rubrik={ord.rubrik} ingress={ord.ingress}>
        <Beskedet korten={`${framme.length} ${undan.length} ${raderas.length}`}>
          {korten.length === 0 ? <Tomt rubrik={ord.tomt} ikon={<Skanna aria-hidden />} /> : null}
          {framme.length === 0 ? null : (
            <section>
              <h2 className="sr-only">{ord.framme}</h2>
              <Korten namn={ord.framme} korten={framme} farRadera={farRadera} />
            </section>
          )}
          {undan.length === 0 ? null : (
            <Sektion rubrik={ord.urListan}>
              <Korten namn={ord.urListan} korten={undan} farRadera={farRadera} />
            </Sektion>
          )}
          {raderas.length === 0 ? null : (
            <Sektion rubrik={ord.raderas.rubrik} rad={ord.raderas.rad}>
              <ul aria-label={ord.raderas.rubrik} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {raderas.map(({ id, slag, totalt, kvar }) => (
                  <Listrad key={id} rubrik={ord.raderas.slag[slag]} rad={ord.raderas.filer(totalt - kvar, totalt)} />
                ))}
              </ul>
            </Sektion>
          )}
        </Beskedet>
      </Arbetssida>
    </Skal>
  );
}, lasDealrarna);

const TON: Readonly<Record<Dealerkort['lage'], Ton>> = { utkast: 'neutral', klar: 'godkant', 'ur-listan': 'varning' };

function Korten({ namn: listan, korten, farRadera }: { namn: string; korten: readonly Dealerkort[]; farRadera: boolean }) {
  return (
    <ul aria-label={listan} className={BILDNAT}>
      {korten.map(({ id, namn, slag, lage, rad, bild, fragarForst, enda, hinder, utkast }) => (
        // Texten överst och knapparna nederst, så att korten i samma rad linjerar.
        <li key={id} className="min-w-0 [&>article>div]:content-between">
          <Bildkort
            bild={<Dealerbild slag={slag} bild={bild} />}
            rubrik={namn}
            rad={rad}
            lage={{ ord: ord.lagen[lage], ton: TON[lage] }}
            atgard={
              <div className="flex w-full flex-wrap gap-2">
                <Lagesknapp id={id} namn={namn} lage={lage} fragarForst={fragarForst} enda={enda} />
                {/* Hindret bär spelens namn, och följer bara med till den som får radera. */}
                {farRadera ? <Raderaknapp id={id} namn={namn} lage={lage} hinder={hinder} utkast={utkast} /> : null}
              </div>
            }
          />
        </li>
      ))}
    </ul>
  );
}

/** Dealerns egen bild, annars en ritad. Den är bara till för ögat: namnet och slaget står i texten under. */
function Dealerbild({ slag, bild }: { slag: Dealerslag; bild: string | null }) {
  const ritad = (
    // Den ritade dockan är högre än rutan. Uppifrån syns ansiktet.
    <div aria-hidden className="overflow-hidden [&>svg]:h-auto [&>svg]:w-full">
      {slag === 'docka' ? <Dockbild namn={ord.slag.docka} /> : <Scenbild namn={ord.slag.film} />}
    </div>
  );
  return bild === null ? ritad : <Egenbild adress={bild}>{ritad}</Egenbild>;
}
