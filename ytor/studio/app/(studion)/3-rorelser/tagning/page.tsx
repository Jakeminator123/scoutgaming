import { Lankknapp, Listrad, Marke, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import { Film } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { arSlut } from '../../../../delar/jobblage.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { studioadress } from '../../../../steg.ts';
import { lasTagningssidan, type Tagningsrad, type Tagningssida } from '../../../../tagningen.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { Besked } from './fokus.tsx';
import { Forloppet } from './forloppet.tsx';
import { tagningslank } from './inlasning.ts';
import { LaddaUpp } from './ladda-upp.tsx';
import { Tagningen } from './oppnad.tsx';

export const metadata: Metadata = { title: ord.rubrik };

/** Servern avgör vad som visas: dealern, filmen som läses, tagningen eller uppladdningen. */
export default skyddadSida<Tagningssida>('/3-rorelser/tagning', ({ aktor, data }) => (
  <Skal aktor={aktor} aktuellt={3}>
    <Sida rubrik={ord.rubrik} ingress={ord.ingress} className="gap-8 py-6 sm:py-10">
      <Dealrarna {...data} />
      <Innehallet {...data} />
    </Sida>
  </Skal>
), (tx, _aktor, sok) => lasTagningssidan(tx, sok));

/** Dealern väljs med en länk, så att en skickad adress visar samma sida. */
function Dealrarna({ dealrar, vald }: Pick<Tagningssida, 'dealrar' | 'vald'>) {
  if (dealrar.length === 0) return null;
  const valdId = vald === 'saknas' ? null : vald?.id;
  return (
    <nav aria-label={ord.valj}>
      <ul className="flex flex-wrap gap-2">
        {dealrar.map(({ id, namn }) => (
          <li key={id} className="min-w-0 max-w-full">
            <Lankknapp
              href={tagningslank({ dealer: id })}
              aria-current={id === valdId ? 'page' : undefined}
              className="aria-[current=page]:border-accent aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent"
            >
              <span className="min-w-0 wrap-break-word">{namn}</span>
            </Lankknapp>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const ikon = <Film aria-hidden />;

function Innehallet({ dealrar, vald, person, jobb, tagningar, oppnad, filmer }: Tagningssida) {
  if (dealrar.length === 0) {
    return <Tomt rubrik={ord.ingenDealer.rubrik} ikon={ikon} atgard={<Lankknapp href={studioadress('/1-input')}>{ord.ingenDealer.knapp}</Lankknapp>}>{ord.ingenDealer.rad}</Tomt>;
  }
  if (vald === null) return <Tomt rubrik={ord.valjForst.rubrik} ikon={ikon}>{ord.valjForst.rad}</Tomt>;
  if (vald === 'saknas' || person === null) return <Tomt rubrik={ord.saknas.rubrik} ikon={ikon}>{ord.saknas.rad}</Tomt>;

  const visas = oppnad === null || oppnad === 'saknas' ? null : oppnad;
  const laser = visas === null && jobb !== null && jobb.lage !== 'succeeded' ? jobb : null;
  const uppladdning = person.lage === 'stangd' || person.lage === 'ja-saknas' ? (
    <Tomt rubrik={ord[person.lage].rubrik} ikon={ikon}>{ord[person.lage].rad}</Tomt>
  ) : (
    <LaddaUpp key={vald.id} dealer={vald.id} person={person.lage === 'klar' ? person.id : null} filmer={filmer} />
  );
  return (
    <>
      <Besked key={visas?.id ?? 'ingen'} />
      {visas ? <Tagningen dealer={vald.id} tagning={visas} filmer={filmer} /> : null}
      {oppnad === 'saknas' ? <Tomt rubrik={ord.borttagen.rubrik} ikon={ikon}>{ord.borttagen.rad}</Tomt> : null}
      {laser ? <Forloppet jobb={laser} /> : null}
      {/* En film i taget. Medan den läses, och medan en tagning visas, står inget formulär i vägen. */}
      {visas || (laser && !arSlut(laser.lage)) ? null : uppladdning}
      <Lista dealer={vald.id} tagningar={tagningar} visas={visas?.id ?? null} />
    </>
  );
}

function Lista({ dealer, tagningar, visas }: { dealer: string; tagningar: readonly Tagningsrad[]; visas: string | null }) {
  if (tagningar.length === 0) return null;
  return (
    <Sektion rubrik={ord.alla}>
      <ul className="flex flex-col gap-2">
        {tagningar.map(({ id, skapad, rutor, bilderPerSekund, bild }) => (
          <Listrad
            key={id}
            href={tagningslank({ dealer, tagning: id })}
            rubrik={ord.nar(skapad)}
            rad={`${ord.sekunder(rutor, bilderPerSekund)} · ${ord.storleken(bild)}`}
            atgarder={id === visas ? <Marke ton="accent">{ord.visas}</Marke> : undefined}
          />
        ))}
      </ul>
    </Sektion>
  );
}
