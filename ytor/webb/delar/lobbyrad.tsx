import { Kort } from '@scout/visning-utseende';
import { lobbyrad } from '../texter/spelbolag/start.ts';
import { Kopiera } from './kopiera.tsx';

/** Bolagets lobbyadress, hel, som länk och med Kopiera. null: adressen går inte att bygga, och då står det i stället. */
export function Lobbyrad({ adress }: { adress: string | null }) {
  if (adress === null) return <Kort className="text-base text-svag">{lobbyrad.saknas}</Kort>;
  return (
    <Kort className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <a href={adress} className="inline-flex min-h-11 max-w-full min-w-0 items-center rounded-md text-lg underline underline-offset-4 wrap-anywhere hover:text-accent">
        {adress}
      </a>
      <Kopiera text={adress} />
    </Kort>
  );
}
