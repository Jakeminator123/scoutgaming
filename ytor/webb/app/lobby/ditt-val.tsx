import { Lankknapp, knappklass } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import Link from 'next/link';
import { finns } from '../../sidor.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { type Bordsval, spellank } from './katalog.ts';
import { bordsfakta } from './spelbordslista.tsx';

/**
 * Det valda, under bordet i rummet. Det visas först när ett spelbord är valt, och ligger kvar medan man bläddrar om skärmen är hög nog.
 * På en telefon går det från kant till kant längst ned.
 * medBolag är för Scouts lobby. borjaOm är adressen utan val, och saknas när det inte finns något annat att välja.
 */
export function DittVal({ val, sprak, medBolag = false, borjaOm }: { val: Bordsval; sprak: Sprak; medBolag?: boolean; borjaOm?: string | undefined }) {
  const ord = lobby[sprak].dittVal;
  const { bolag, spel } = val;
  if (spel === null) return null;
  const lank = spellank(val, spel.id);
  const oppen = finns('/[bolag]/[spel]/[spelbord]');
  const pil = <PilHoger aria-hidden />;
  return (
    <section
      aria-label={ord.rubrik}
      className={
        'glas z-10 flex animate-upp-in flex-wrap items-center gap-x-6 gap-y-3 p-4 pl-6 ' +
        'absolute right-kant bottom-8 left-[calc(var(--spacing-kant)+var(--text)+2.5rem)] [@media(min-height:40rem)]:fixed ' +
        'staende:sticky staende:inset-auto staende:bottom-0 staende:order-last staende:rounded-none staende:border-x-0 staende:border-b-0 staende:px-5'
      }
    >
      <div className="min-w-0 flex-1 basis-44">
        <p className="font-rubrik text-xl leading-tight font-medium wrap-anywhere">{spel.namn}</p>
        <p className="mt-1 text-base text-pretty text-skrift/75">
          {medBolag ? <><span>{bolag.namn}</span> · </> : null}
          {bordsfakta(spel, sprak)}
        </p>
      </div>
      <div className="flex items-center gap-1 staende:w-full staende:justify-between">
        {borjaOm ? (
          <Lankknapp href={borjaOm} slag="tyst" className="staende:-ml-4">
            {ord.borjaOm}
          </Lankknapp>
        ) : null}
        {lank && oppen ? (
          <Link href={lank} prefetch={false} transitionTypes={['framat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
            {ord.spela}
            {pil}
          </Link>
        ) : null}
        {lank && !oppen ? (
          <Lankknapp href={lank} slag="primar" storlek="stor" kommer sprak={sprak} ikonEfter={pil}>
            {ord.spela}
          </Lankknapp>
        ) : null}
      </div>
    </section>
  );
}
