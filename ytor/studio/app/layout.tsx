import { Rummet } from '@scout/visning-uppslag';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { studio } from '../texter/studio.ts';
import '@scout/visning-utseende/stil.css';

export const metadata: Metadata = { title: studio.titel, robots: { index: false, follow: false } };

/** Läser huvuden, så att varje sida ritas per anrop, också 404. Annars passar inte sidans skript ihop med säkerhetsregeln från proxy.ts. */
export default async function Layout({ children }: { children: ReactNode }) {
  await headers();
  return (
    <html lang="sv">
      <body className="flex flex-col">
        <Rummet />
        {children}
      </body>
    </html>
  );
}
