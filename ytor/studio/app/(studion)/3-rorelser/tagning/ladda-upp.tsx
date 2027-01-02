'use client';

import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { Knapp, Segment } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Filmottagning } from '../../../../delar/filmottagning.tsx';
import type { Tagningsfraga } from '../../../../tagningsrutter.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { flyttaFokus } from './fokus.tsx';
import type { Foljdrad } from './foljden.ts';
import { Foljden } from './foljden-val.tsx';
import { begarInlasning, type Inlasningsfel, lasningsadress, provaFilmen } from './inlasning.ts';

type Svar = Pick<Tagningsfraga, 'kort' | 'genererad'> & { foljd: readonly Foljdrad[] };
const JA_NEJ = [{ varde: 'ja', namn: ord.ja }, { varde: 'nej', namn: ord.nej }] as const;

/**
 * Frågorna om filmen, och uppladdningen. person är dealerns, null när ingen hör till dealern: då ställs frågan om en verklig person,
 * och bara Nej går att skicka. När filen är uppe börjar den läsas, och förloppet står i adressen.
 */
export function LaddaUpp({ dealer, person, filmer }: { dealer: string; person: string | null; filmer: readonly Filmval[] }) {
  const router = useRouter();
  const [svar, setSvar] = useState<Svar>({ kort: person === null, genererad: false, foljd: [] });
  /** Filen som är uppladdad, medan servern frågas och om det inte gick. */
  const [uppe, setUppe] = useState<{ fil: string; fel: Inlasningsfel | null } | null>(null);
  const igen = useRef<HTMLButtonElement>(null);
  // Svaren går att ändra medan filen skickas. Det som står på skärmen när den är uppe är det som gäller.
  const senaste = useRef(svar);
  useEffect(() => {
    senaste.current = svar;
  }, [svar]);

  const las = async (fil: string) => {
    setUppe({ fil, fel: null });
    const { kort, genererad, foljd } = senaste.current;
    const utfall = await begarInlasning({ dealer, fil, kort, genererad, foljd: foljd.map(({ film }) => film.id) });
    if (utfall.lage === 'fel') {
      setUppe({ fil, fel: utfall.fel });
      return;
    }
    flyttaFokus();
    router.push(lasningsadress(dealer, utfall));
  };

  useEffect(() => {
    if (uppe?.fel) igen.current?.focus();
  }, [uppe]);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-20 gap-y-12 lg:grid-cols-2">
      <section className="flex min-w-0 flex-col gap-5">
        <div>
          <h2 className="text-2xl">{ord.omFilmen.rubrik}</h2>
          <p className="mt-2 text-md text-svag">{ord.omFilmen.rad}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Segment etikett={ord.kort} val={JA_NEJ} valt={svar.kort ? 'ja' : 'nej'} onByt={(nytt) => setSvar({ ...svar, kort: nytt === 'ja' })} />
          <output className="block text-base text-pretty text-varning empty:hidden">{svar.kort ? ord.kortHindrar : null}</output>
        </div>
        {person === null ? (
          <Segment
            etikett={ord.hur}
            val={[{ varde: 'docka', namn: ord.docka }, { varde: 'ai', namn: ord.ai }]}
            valt={svar.genererad ? 'ai' : 'docka'}
            onByt={(nytt) => setSvar({ ...svar, genererad: nytt === 'ai' })}
          />
        ) : null}
        <Foljden filmer={filmer} rader={svar.foljd} onAndra={(foljd) => setSvar({ ...svar, foljd })} />
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        <Filmottagning
          slag="filmklipp"
          rubrik={ord.filmen}
          personer={[]}
          sort={ord.sort}
          {...(person !== null && { person })}
          prova={provaFilmen}
          onKlar={({ id }) => void las(id)}
        />
        <div className="flex min-w-0 flex-col gap-2 text-base text-pretty text-svag">
          <p>{ord.kraven}</p>
          <p>{ord.kravenForKlipp}</p>
        </div>
        {/* Finns från början, så att skärmläsaren läser det som kommer. */}
        <output className="block text-md text-pretty empty:hidden">{uppe && uppe.fel === null ? ord.startar : null}</output>
        {uppe?.fel ? (
          <div className="flex min-w-0 flex-col items-start gap-3">
            <p role="alert" className="flex min-w-0 items-start gap-2 text-md text-pretty text-fel">
              <Varningsikon aria-hidden className="mt-0.5 size-5 shrink-0" />
              <span className="min-w-0">{ord.fel[uppe.fel]}</span>
            </p>
            <Knapp ref={igen} onClick={() => void las(uppe.fil)}>{ord.igen}</Knapp>
          </div>
        ) : null}
      </div>
    </div>
  );
}
