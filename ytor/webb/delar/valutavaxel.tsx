import { rapportord } from '../texter/rapport.ts';
import { valvag } from './rapport.ts';
import type { Dagar } from './veckan.ts';

type Val = { vag: string; dagar: Dagar; valuta: string; valutor: readonly string[] };

/** Perioden, och valutan när det finns fler än en. Vanliga länkar: valet ligger i adressen, och servern räknar om. */
export function Valvaxel({ vag, dagar, valuta, valutor }: Val) {
  const flera = valutor.length > 1;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      <Lankar namn={rapportord.val.period} val={([7, 30] as const).map((en) => ({ namn: rapportord.val.dagar[en], href: valvag(vag, en, flera ? valuta : null), valt: en === dagar }))} />
      {flera ? <Lankar namn={rapportord.val.valuta} val={valutor.map((en) => ({ namn: en, href: valvag(vag, dagar, en), valt: en === valuta }))} /> : null}
    </div>
  );
}

/** Ser ut som Segment, men är länkar. */
function Lankar({ namn, val }: { namn: string; val: readonly { namn: string; href: string; valt: boolean }[] }) {
  return (
    <nav aria-label={namn} className="max-w-full">
      <ul className="flex flex-wrap gap-1 rounded-lg border border-faltkant bg-dampad p-1">
        {val.map((en) => (
          <li key={en.href}>
            <a
              href={en.href}
              aria-current={en.valt ? 'true' : undefined}
              className={
                'inline-flex min-h-11 items-center rounded-md border border-transparent px-4 text-md font-medium text-svag transition-colors duration-150 ' +
                'hover:bg-upphojd hover:text-skrift aria-[current=true]:border-accent aria-[current=true]:bg-accent/10 aria-[current=true]:text-accent'
              }
            >
              {en.namn}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
