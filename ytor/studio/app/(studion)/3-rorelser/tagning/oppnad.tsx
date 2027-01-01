import { Lankknapp, Marke } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Image from 'next/image';
import { studioadress } from '../../../../steg.ts';
import type { Oppnad } from '../../../../tagningen.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { Rubrik } from './fokus.tsx';
import { tagningslank } from './inlasning.ts';

const filen = (id: string): string => studioadress(`/api/fil/${encodeURIComponent(id)}`);

/** En sparad tagning: fakta, filmen, bilderna ur den och hur den är delad. Bara läsning. */
export function Tagningen({ dealer, tagning }: { dealer: string; tagning: Oppnad }) {
  const { rutor, bilderPerSekund: takt, bild, kort, gron, metod, skapad, film, snitt } = tagning;
  const fakta = [
    [ord.langd, ord.sekunder(rutor, takt)], [ord.takt, ord.takten(takt)], [ord.storlek, ord.storleken(bild)],
    [ord.korten, ord.syns[kort]], [ord.bakgrund, ord.gron(gron)], [ord.gjord, ord.metoder[metod]],
  ] as const;
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <Rubrik>{ord.tagningen}</Rubrik>
          <p className="mt-1 text-base text-svag">{ord.nar(skapad)}</p>
        </div>
        <Lankknapp href={tagningslank({ dealer })}>{ord.nyFilm}</Lankknapp>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-6 gap-y-4">
        {fakta.map(([namn, varde]) => (
          <div key={namn} className="min-w-0 border-t border-faltkant pt-2">
            <dt className="text-sm text-svag">{namn}</dt>
            <dd className="text-lg wrap-break-word">{varde}</dd>
          </div>
        ))}
      </dl>
      <section className="min-w-0">
        <h3 className="mb-3 text-lg">{ord.filmen}</h3>
        {/* Filmen har inget tal att texta: dealern delar bara kort. */}
        <video controls muted playsInline preload="metadata" src={filen(film)} aria-label={ord.filmen} className="max-h-[70svh] w-full max-w-4xl rounded-lg border border-linje bg-dampad" />
      </section>
      <Remsan tagning={tagning} />
      <section className="min-w-0">
        <h3 className="text-lg">{ord.delad.rubrik}</h3>
        {snitt === null ? <p className="mt-1 max-w-2xl text-base text-pretty text-svag">{ord.odelad}</p> : (
          <>
            <p className="mt-1 text-base text-svag">{ord.delad.rad}</p>
            <ol className="mt-3 max-w-2xl divide-y divide-linje">
              {snitt.map((led, plats) => (
                <li key={led.forsta} className="flex gap-3 py-3">
                  <span className="w-6 shrink-0 font-tal text-base text-svag">{plats + 1}</span>
                  <div className="min-w-0 flex-1 wrap-break-word">
                    <p className="text-md font-medium">{ord.ledet(led)}</p>
                    <p className="text-sm text-svag">{ord.franTill(led.forsta, led.sista, takt)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

/** Stillbilderna i filmens ordning. Remsan rullar i sidled i sin egen ram, och med piltangenterna när den har fokus. */
function Remsan({ tagning: { stillbilder, snitt, bilderPerSekund: takt, bild } }: { tagning: Oppnad }) {
  const snitten = new Set(snitt?.flatMap(({ forsta, sista }) => [forsta, sista]));
  const hojd = 144;
  // En bred film får en bred bild och en hög en smal, men platsen är lika stor innan bilden har kommit.
  const bredd = Math.round(Math.min(Math.max((hojd * bild.bredd) / bild.hojd, 64), 320));
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.remsan.rubrik}</h3>
      {stillbilder.length === 0 ? <p className="mt-1 text-base text-svag">{ord.ingaBilder}</p> : (
        <>
          <p className="mt-1 text-base text-svag">{ord.remsan.rad}</p>
          {/* Det som rullar måste gå att nå med Tab. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <section aria-label={ord.remsan.rubrik} tabIndex={0} data-remsan className="mt-3 overflow-x-auto rounded-lg border border-linje bg-dampad p-2">
            <ol className="flex w-max gap-2">
              {stillbilder.map(({ ruta, filId }) => {
                const arSnitt = snitten.has(ruta);
                return (
                  <li key={ruta} data-ruta={ruta} data-snitt={arSnitt || undefined} style={{ width: bredd }} className="shrink-0">
                    {/* unoptimized: filen lämnas bara ut till den som är inloggad, så Next kan inte hämta den själv. */}
                    <Image
                      src={filen(filId)} alt={ord.bilden(ruta, takt, arSnitt)} width={bredd} height={hojd} unoptimized
                      className={klassnamn('w-full rounded-md border-2 border-transparent bg-upphojd object-contain', arSnitt && 'border-accent')}
                      style={{ height: hojd }}
                    />
                    {/* Tiden står redan i bildens text. */}
                    <p aria-hidden className="mt-1 flex min-h-6 flex-wrap items-center justify-between gap-1 font-tal text-xs text-svag">
                      {ord.tiden(ruta, takt)}
                      {arSnitt ? <Marke ton="accent">{ord.snitt}</Marke> : null}
                    </p>
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}
    </section>
  );
}
