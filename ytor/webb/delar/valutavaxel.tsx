import { MENYORD } from '@scout/visning-utseende';
import Link from 'next/link';
import { rapportord } from '../texter/rapport.ts';
import { valvag } from './rapport.ts';
import type { Dagar } from './veckan.ts';

type Val = { vag: string; dagar: Dagar; valuta: string; valutor: readonly string[] };

/** Perioden, och valutan när det finns fler än en. Vanliga länkar: valet ligger i adressen, och servern räknar om. Talen byts på plats. */
export function Valvaxel({ vag, dagar, valuta, valutor }: Val) {
  const flera = valutor.length > 1;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1">
      <Lankar namn={rapportord.val.period} val={([7, 30] as const).map((en) => ({ namn: rapportord.val.dagar[en], href: valvag(vag, en, flera ? valuta : null), valt: en === dagar }))} />
      {flera ? <Lankar namn={rapportord.val.valuta} val={valutor.map((en) => ({ namn: en, href: valvag(vag, dagar, en), valt: en === valuta }))} /> : null}
    </div>
  );
}

/** En rad ord som menyn i huvudet: det valda ligger på ett ljust piller. */
function Lankar({ namn, val }: { namn: string; val: readonly { namn: string; href: string; valt: boolean }[] }) {
  return (
    <nav aria-label={namn} className="max-w-full">
      <ul className="flex flex-wrap gap-1">
        {val.map((en) => (
          <li key={en.href}>
            <Link href={en.href} prefetch={false} scroll={false} aria-current={en.valt ? 'true' : undefined} className={`${MENYORD} aria-[current=true]:bg-skrift/14 aria-[current=true]:text-skrift`}>
              {en.namn}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
