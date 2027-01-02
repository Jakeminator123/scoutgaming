import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { Lankknapp } from '@scout/visning-utseende';
import type { Oppnad } from '../../../../tagningen.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { Rubrik } from './fokus.tsx';
import { filadress, tagningslank } from './inlasning.ts';
import { Mer } from './radera.tsx';
import { Remsan } from './snitt.tsx';

/** En sparad tagning: fakta, filmen, remsan med strecken, hur filmen är delad, och raderingen. */
export function Tagningen({ dealer, tagning, filmer }: { dealer: string; tagning: Oppnad; filmer: readonly Filmval[] }) {
  const { id, rutor, bilderPerSekund: takt, bild, kort, gron, metod, skapad, film, snitt, klipp } = tagning;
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
        <video
          controls muted playsInline preload="metadata" src={filadress(film)} aria-label={ord.filmen}
          // Platsen är rätt från början, så att en länk till strecken inte flyttas när filmen kommer.
          style={{ aspectRatio: `${bild.bredd} / ${bild.hojd}` }}
          className="max-h-[70svh] w-full max-w-4xl rounded-lg border border-linje bg-dampad"
        />
      </section>
      <Remsan key={tagning.id} dealer={dealer} tagning={tagning} filmer={filmer} />
      {snitt === null ? null : (
        <section className="min-w-0">
          <h3 className="text-lg">{ord.delad.rubrik}</h3>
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
        </section>
      )}
      <Mer dealer={dealer} id={id} klipp={klipp} />
    </div>
  );
}
