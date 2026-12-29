import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { entre } from '../texter/spelare/entre.ts';
import '@scout/visning-utseende/stil.css';

export const metadata: Metadata = {
  title: entre.titel,
  description: entre.beskrivning,
  // Sökmotorer släpps in när lobbyn finns.
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="sv">
      <body className="flex flex-col">{children}</body>
    </html>
  );
}
