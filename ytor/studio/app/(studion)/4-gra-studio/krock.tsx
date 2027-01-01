'use client';

import { Bildval, Segment } from '@scout/visning-utseende';
import { useEffect, useId, useRef } from 'react';
import { Utkastbild } from '../../../delar/utkastbild.tsx';
import { graStudio } from '../../../texter/gra-studio.ts';
import { spara } from '../../../texter/spara.ts';
import type { Utbud } from '../../../utbud.ts';
import { egenFarg, type Scenval, VALEN } from '../../../valen.ts';
import type { Del, Utkast, Valda } from './utkast.ts';

const ord = spara.krock;
const SIDOR = ['mitt', 'sparat'] as const;

/** Det valda med sitt namn i listan. */
function namnet(vad: keyof Scenval, id: string, utbud: Utbud): string {
  if (vad === 'dealer' && (id === 'docka' || id === 'film')) return graStudio.dealrar[id];
  if (vad === 'bakgrund' && egenFarg(id) !== null) return graStudio.egenFarg;
  const lista = { dealer: utbud.filmdealrar, bakgrund: utbud.bakgrunder, bord: utbud.bord, sko: utbud.skor, slask: utbud.slaskar }[vad];
  return lista.find((rad) => rad.id === id)?.namn ?? ord.okant;
}

/** Krocken under raden Spara: ditt och det sparade bredvid varandra i varje del som båda har ändrat, och ett val i varje. */
export function Krock({ krockar, mitt, sparat, valda, onVal, utbud }: {
  krockar: readonly Del[]; mitt: Utkast; sparat: Utkast; valda: Valda; onVal: (nya: Valda) => void; utbud: Utbud;
}) {
  const id = useId();
  const rubrik = useRef<HTMLHeadingElement>(null);
  // Spara låstes just och tappade fokus.
  useEffect(() => rubrik.current?.focus(), []);
  const sidan = { mitt, sparat };
  // Bilden visar bara rummet och bordet. Raden säger allt som skiljer, också dealern, skon och slasken.
  const skiljer = VALEN.filter((vad) => mitt.val[vad] !== sparat.val[vad]);
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-6 rounded-xl border border-varning/40 bg-varning/10 p-4 sm:p-5">
      <div className="min-w-0">
        <h2 ref={rubrik} id={id} tabIndex={-1} className="text-xl">
          {ord.rubrik}
        </h2>
        <p className="mt-1 text-base text-svag">{ord.rad}</p>
      </div>
      {krockar.includes('namn') ? (
        <div className="max-w-3xl min-w-0">
          <Segment
            etikett={ord.delar.namn}
            val={SIDOR.map((varde) => ({ varde, namn: ord[varde], rad: sidan[varde].namn }))}
            valt={valda.namn ?? ''}
            onByt={(varde) => onVal({ namn: varde || undefined })}
          />
        </div>
      ) : null}
      {krockar.includes('utseende') ? (
        <fieldset className="max-w-3xl min-w-0">
          <legend className="mb-2 text-base font-medium">{ord.delar.utseende}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {SIDOR.map((varde) => (
              <Bildval
                key={varde}
                grupp={`${id}-utseende`}
                rubrik={ord[varde]}
                rad={skiljer.map((vad) => `${graStudio[vad]}: ${namnet(vad, sidan[varde].val[vad], utbud)}`).join(' · ')}
                bild={<Utkastbild utkast={sidan[varde].val} utbud={utbud} />}
                vald={valda.utseende === varde}
                onVal={() => onVal({ utseende: varde })}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
    </section>
  );
}
