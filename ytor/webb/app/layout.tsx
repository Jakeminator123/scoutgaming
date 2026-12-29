import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './stil.css';

export const metadata: Metadata = {
  title: 'Scout Gaming',
  description: 'Scout Gaming byggs om.',
  // Sökmotorer släpps in när lobbyn finns.
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="sv">
      <body>{children}</body>
    </html>
  );
}
