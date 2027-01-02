import { Rummet } from '@scout/visning-uppslag';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Sidsprak } from '../delar/sidsprak.tsx';
import { entre } from '../texter/spelare/entre.ts';
import { valjSprak, webbsprak } from '../texter/sprak.ts';
import '@scout/visning-utseende/stil.css';

export async function generateMetadata(): Promise<Metadata> {
  const { titel, beskrivning } = entre[valjSprak(await headers())];
  // Stängd för sökmotorer tills ägaren öppnar den.
  return { title: titel, description: beskrivning, robots: { index: false, follow: false } };
}

/** Läser huvuden, så att varje sida ritas per anrop, också 404. Annars passar inte sidans skript ihop med säkerhetsreglerna från proxy.ts. */
export default async function Layout({ children }: { children: ReactNode }) {
  const huvuden = await headers();
  return (
    // Startsidan rullar mjukt mellan sina delar. data-scroll-behavior säger till Next att ett sidbyte ändå hoppar direkt till toppen.
    <html lang={valjSprak(huvuden)} data-scroll-behavior="smooth">
      <body className="flex flex-col">
        <Rummet />
        <Sidsprak onskat={webbsprak(huvuden)} />
        {children}
      </body>
    </html>
  );
}
