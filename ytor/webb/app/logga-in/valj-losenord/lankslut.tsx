import { Kort, Lankknapp } from '@scout/visning-utseende';
import type { Ref } from 'react';
import { valj } from '../../../texter/spelare/nytt-losenord.ts';
import type { Sprak } from '../../../texter/sprak.ts';
import { glomtvag } from '../lank.ts';

/** Ett enda besked för en använd, en för gammal och en påhittad länk, och när sidan öppnas utan länk. */
export function Lankslut({ sprak, rubrik }: { sprak: Sprak; rubrik?: Ref<HTMLHeadingElement> }) {
  const ord = valj[sprak].slut;
  return (
    <Kort className="grid w-full gap-4 p-5 sm:p-8">
      <h2 ref={rubrik} tabIndex={-1} className="text-2xl">{ord.rubrik}</h2>
      <p className="text-lg text-pretty">{ord.text}</p>
      <Lankknapp href={glomtvag(null)} slag="primar" storlek="stor" rund className="mt-1 w-full">
        {ord.ny}
      </Lankknapp>
      {/* En inbjudan går inte att be om själv: det finns inget lösenord att byta än. */}
      <p className="text-base text-pretty text-svag">{ord.inbjudan}</p>
    </Kort>
  );
}
