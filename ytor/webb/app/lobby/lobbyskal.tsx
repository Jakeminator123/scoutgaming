import { ENSKARM } from '@scout/visning-uppslag';
import { knappklass, Lankknapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { Felstatus } from '../../delar/felstatus.ts';
import type { Huvudlage } from '../../delar/spelare.ts';
import { Spelarram } from '../../delar/spelarram.tsx';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import type { Bolag } from './katalog.ts';
import { Lobbyrum } from './lobbyrum.tsx';
import { efterUtloggning } from './lobbyval.ts';

/**
 * Det som varje läge i lobbyn delar. tillbaka är sidans egen adress med valet.
 * egen är ledet i adressen till bolagets egen lobby. Den behövs när bolaget inte gick att läsa: annars är hemmet Scouts startsida.
 */
export type Skalval = { sprak: Sprak; spelare: Huvudlage; tillbaka: string; bolag?: Bolag; egen?: string };

function Ram({ egen, ...ram }: Skalval & { steg: string; children: ReactNode }) {
  const hem = efterUtloggning(ram.bolag, egen);
  return <Spelarram {...ram} hem={hem} efter={hem} />;
}

/** En lobby att välja i: stegen, rubriken, ett besked om länken är trasig, raderna, och det valda under bordet. */
export function Lobbyskal({
  rubrik,
  ingress,
  steg,
  trasig,
  children,
  vy,
  rader,
  valt,
  under,
  ...ram
}: Skalval & { rubrik: readonly [string, string]; steg?: ReactNode; trasig: boolean } & Pick<
    ComponentProps<typeof Lobbyrum>,
    'ingress' | 'children' | 'vy' | 'rader' | 'valt' | 'under'
  >) {
  return (
    <Ram {...ram} steg={rubrik.join(' ')}>
      <Lobbyrum {...ENSKARM} vy={vy} rubrik={rubrik.join(' ')} ingress={ingress} ovan={steg} rader={rader} valt={valt} under={under}>
        {trasig ? (
          <p className="flex items-center gap-3 text-md">
            <Varningsikon aria-hidden className="size-5 shrink-0 text-varning" />
            {lobby[ram.sprak].trasig}
          </p>
        ) : null}
        {children}
      </Lobbyrum>
    </Ram>
  );
}

/** Lobbyn utan något att välja: tom, inte öppen än, eller ett fel, som svarar 500. byt är adressen till de andra spelbolagen. */
export function Lobbybesked({ slag, byt, ...ram }: Skalval & { slag: 'tomt' | 'fel' | 'stangd'; byt?: string | undefined }) {
  const ord = lobby[ram.sprak];
  const { rubrik, ingress } = ord[slag];
  const sidan = (
    <Ram {...ram} steg={slag}>
      <Lobbyrum {...ENSKARM} vy="sida" rubrik={rubrik} ingress={ingress}>
        <div className="flex flex-wrap gap-3">
          {slag === 'fel' ? (
            // En hel sidladdning: då läses lobbyn om.
            <Lankknapp href={ram.tillbaka} slag="primar" storlek="stor">
              {ord.fel.igen}
            </Lankknapp>
          ) : null}
          {byt ? (
            <Link href={byt} prefetch={false} transitionTypes={['bakat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
              {ord.steg.bytBolag}
            </Link>
          ) : null}
          {/* I bolagets egen lobby finns ingen väg till Scouts startsida, inte heller när bolaget inte gick att läsa. */}
          {efterUtloggning(ram.bolag, ram.egen) === '/' ? (
            <Link href="/" transitionTypes={['bakat']} className={knappklass({ storlek: 'stor' })}>
              {ord.hem}
            </Link>
          ) : null}
        </div>
      </Lobbyrum>
    </Ram>
  );
  return slag === 'fel' ? <Felstatus>{sidan}</Felstatus> : sidan;
}
