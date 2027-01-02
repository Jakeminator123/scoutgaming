import { Sidbyte } from '@scout/visning-uppslag';
import { Sidfot } from '@scout/visning-utseende';
import Link from 'next/link';
import { Filmen } from '../entre/filmen.tsx';
import { Entrehuvud } from '../entre/huvudet.tsx';
import { Kortdel } from '../entre/kortdel.tsx';
import { Roulettedel } from '../entre/roulettedel.tsx';
import { Slutdel } from '../entre/slutdel.tsx';
import { Studiodel } from '../entre/studiodel.tsx';
import { oppenSida } from '../sida.ts';
import { entre } from '../texter/spelare/entre.ts';
import '../entre/entre.css';

// Varje del står på en egen plats i rummet, och kameran flyger mellan dem när man rullar. Delarna ligger i entre/.
export default oppenSida('/', ({ sprak }) => {
  const ord = entre[sprak];
  return (
    <>
      <Entrehuvud sprak={sprak} />
      <Sidbyte>
        <main>
          <Filmen sprak={sprak} />
          <Kortdel spel="blackjack" sprak={sprak} />
          <Roulettedel sprak={sprak} />
          <Kortdel spel="baccarat" sprak={sprak} />
          <Kortdel spel="trekort" sprak={sprak} />
          <Studiodel sprak={sprak} />
          <Slutdel sprak={sprak} />
        </main>
      </Sidbyte>
      <Sidfot bred>
        <span className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <span>{ord.sidfot}</span>
          <a href="https://www.stodlinjen.se" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-skrift">
            {ord.stod}
          </a>
          <Link href="/visning" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-skrift">
            {ord.visningen}
          </Link>
        </span>
      </Sidfot>
    </>
  );
});
