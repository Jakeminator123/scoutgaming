import { Klarikon, Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';

/** Vad kontrollen säger om en docka: grönt när inget saknas, annars en rad per brist. nekad: dockan togs inte emot. */
export function Dockbeskedet({ nekad, gron, meningar }: { nekad: boolean; gron: string; meningar: readonly string[] }) {
  const Ikon = meningar.length === 0 ? Klarikon : Varningsikon;
  return (
    <ul data-besked={nekad ? 'nekad' : meningar.length === 0 ? 'gron' : 'brist'} className="flex min-w-0 flex-col gap-2 text-md text-pretty">
      {(meningar.length === 0 ? [gron] : meningar).map((mening) => (
        <li key={mening} className="flex min-w-0 items-start gap-2">
          <Ikon
            aria-hidden
            className={klassnamn('mt-0.5 size-5 shrink-0', meningar.length === 0 ? 'text-godkant' : nekad ? 'text-fel' : 'text-varning')}
          />
          <span className="min-w-0">{mening}</span>
        </li>
      ))}
    </ul>
  );
}
