import { Lankknapp } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { finns } from '../../sidor.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { type Bordsval, spellank } from './katalog.ts';

/**
 * Det valda, längst ner på sidan. Det visas först när ett spelbord är valt, och ligger kvar medan man bläddrar om
 * skärmen är hög nog. På telefon går det från kant till kant, så att inget kort sticker fram under.
 * medBolag är för Scouts lobby. borjaOm är adressen utan val, och saknas när det inte finns något annat att välja.
 */
export function DittVal({ val, sprak, medBolag = false, borjaOm }: { val: Bordsval; sprak: Sprak; medBolag?: boolean; borjaOm?: string }) {
  const ord = lobby[sprak].dittVal;
  const { bolag, spel } = val;
  if (spel === null) return null;
  const lank = spellank(val, spel.id);
  return (
    <section
      aria-label={ord.rubrik}
      className={
        'flex flex-wrap items-center gap-x-8 gap-y-3 border-faltkant bg-bakgrund/95 py-4 backdrop-blur max-sm:-mx-kant max-sm:border-y max-sm:px-kant sm:rounded-xl sm:border sm:px-6 ' +
        '[@media(min-height:40rem)]:sticky [@media(min-height:40rem)]:bottom-0 sm:[@media(min-height:40rem)]:bottom-3'
      }
    >
      <h2 className="text-lg max-sm:sr-only">{ord.rubrik}</h2>
      <dl className="flex min-w-0 flex-1 flex-wrap gap-x-8 sm:basis-56 gap-y-2">
        {medBolag ? <Rad namn={ord.bolag} varde={bolag.namn} /> : null}
        <Rad namn={ord.bord} varde={spel.namn} />
      </dl>
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-between">
        {borjaOm ? (
          <Lankknapp href={borjaOm} slag="tyst" rund className="max-sm:-ml-4">
            {ord.borjaOm}
          </Lankknapp>
        ) : null}
        {/* Öppnas av sig själv när bordets sida finns i sidlistan. */}
        {lank ? (
          <Lankknapp href={lank} slag="primar" rund kommer={!finns('/[bolag]/[spel]/[spelbord]')} sprak={sprak} ikonEfter={<PilHoger aria-hidden />}>
            {ord.spela}
          </Lankknapp>
        ) : null}
      </div>
    </section>
  );
}

function Rad({ namn, varde }: { namn: string; varde: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-svag">{namn}</dt>
      <dd className="text-md font-medium wrap-anywhere">{varde}</dd>
    </div>
  );
}
