import { lobbyrad } from '../texter/spelbolag/start.ts';
import { Kopiera } from './kopiera.tsx';

/** Bolagets lobbyadress, hel, som länk och med Kopiera. null: adressen går inte att bygga, och då står det i stället. */
export function Lobbyrad({ adress }: { adress: string | null }) {
  if (adress === null) return <p className="text-md text-svag">{lobbyrad.saknas}</p>;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a
        href={adress}
        className="inline-flex min-h-11 max-w-full min-w-0 items-center rounded-md border-x border-x-transparent text-md text-skrift/80 underline decoration-skrift/30 underline-offset-6 transition-colors duration-200 wrap-anywhere hover:text-skrift hover:decoration-skrift"
      >
        {adress}
      </a>
      <Kopiera text={adress} />
    </div>
  );
}
