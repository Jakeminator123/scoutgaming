'use client';

import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { useEffect, useId, useRef } from 'react';
import type { Bolagsrad, Forkontrollsvar, Spelrad } from '../../../scenrutter.ts';
import { laggUt as ord } from '../../../texter/lagg-ut.ts';
import { perBolag } from './laggforsok.ts';

/** Spelen som byter, samlade på sitt bolag. Många spel tar då lika få rader som bolagen är. */
export function Spellista({ spel }: { spel: readonly Spelrad[] }) {
  return (
    <ul className="flex flex-col gap-3 text-md">
      {perBolag(spel).map(({ bolag, spel: namnen, nyttBord }) => (
        <li key={bolag} className="min-w-0 wrap-anywhere">
          <span className="block font-medium">{bolag}</span>
          <span className="block text-svag">{ord.spelen(namnen)}</span>
          {nyttBord.length > 0 ? <span className="block text-varning">{ord.nyttBord(nyttBord)}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Det som saknas i scenen, i ord. `fokus` när listan kom efter ett tryck: då låstes knappen och tappade fokus. */
export function Brister({ brister, fokus }: { brister: readonly string[]; fokus: boolean }) {
  const id = useId();
  const rubrik = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (fokus) rubrik.current?.focus();
  }, [fokus]);
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-varning/40 bg-varning/10 p-4 sm:p-5">
      <h2 ref={rubrik} id={id} tabIndex={-1} className="text-xl">
        {ord.saknas}
      </h2>
      <p className="mt-1 text-base text-svag">{ord.saknasRad}</p>
      <ul className="mt-4 flex flex-col gap-2 text-md text-pretty">
        {brister.map((brist) => (
          <li key={brist} className="flex gap-2">
            <Varningsikon aria-hidden className="mt-1 size-4 shrink-0 text-varning" />
            <span className="min-w-0 wrap-anywhere">{brist}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Vad trycket gör, före trycket. Raderna om bolagen följer kryssen. */
export function Foljder({ svar: { andrad, nyttNamn, anmarkningar, spel }, valda }: { svar: Forkontrollsvar; valda: readonly Bolagsrad[] }) {
  const id = useId();
  const scout = valda.some((bolag) => bolag.scout);
  const andra = valda.filter((bolag) => !bolag.scout).map(({ namn }) => namn);
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="text-xl">
        {ord.foljder}
      </h2>
      <div className="mt-3 flex flex-col gap-3 text-md text-pretty wrap-anywhere">
        {spel.length > 0 ? (
          <>
            <p>{ord.byter}</p>
            <Spellista spel={spel} />
          </>
        ) : null}
        {spel.length === 0 && !andrad && !nyttNamn ? <p>{ord.oforandrad}</p> : null}
        {spel.length === 0 && andrad && !scout ? <p>{ord.ingaSpel}</p> : null}
        {nyttNamn ? <p>{ord.nyttNamn}</p> : null}
        {scout ? <p>{ord.nyttSpel}</p> : null}
        {andra.length > 0 ? <p>{ord.farValja(andra)}</p> : null}
        {anmarkningar.map((en) => (
          <p key={en} className="flex gap-2 text-varning">
            <Varningsikon aria-hidden className="mt-1 size-4 shrink-0" />
            <span className="min-w-0">{en}</span>
          </p>
        ))}
      </div>
    </section>
  );
}
