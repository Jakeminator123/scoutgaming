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
    <html lang={valjSprak(huvuden)}>
      <body className="flex flex-col">
        <Sidsprak onskat={webbsprak(huvuden)} />
        {children}
      </body>
    </html>
  );
}
