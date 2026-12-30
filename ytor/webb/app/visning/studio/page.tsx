import { Lankknapp, Listrad, Sektion, Sida } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { oppenSida } from '../../../sida.ts';
import { studio } from '../../../texter/visning/studio.ts';
import { avdelningar, stegadress } from './steg.ts';

export default oppenSida('/visning/studio', () => {
  return (
    <Sida rubrik={studio.rubrik} ingress={studio.ingress}>
      <div className="grid gap-10 md:grid-cols-2 md:gap-8">
        {avdelningar.map(({ id, steg }) => (
          <Sektion key={id} rubrik={studio.avdelningar[id].namn} rad={studio.avdelningar[id].rad}>
            <ol className="flex flex-col gap-2">
              {steg.map((ett) => (
                <Listrad
                  key={ett.id}
                  href={stegadress(ett.id)}
                  bild={<span className="grid size-10 place-items-center rounded-full border border-faltkant font-tal text-lg text-skrift">{ett.nr}</span>}
                  rubrik={studio.steg[ett.id].namn}
                  rad={studio.steg[ett.id].rad}
                />
              ))}
            </ol>
          </Sektion>
        ))}
      </div>
      <div>
        <Lankknapp href={stegadress('1-input')} slag="primar" storlek="stor" ikonEfter={<PilHoger aria-hidden />} className="max-sm:w-full">
          {studio.borja}
        </Lankknapp>
      </div>
    </Sida>
  );
});
