import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Big_Shoulders, Geist_Mono, Inter } from 'next/font/google';
import './globals.css';
import '../scene/studio.css';

// Rotlayouten för /studio: typsnitt och tema. Färgerna är produktens standardtema (packages/ui/tokens.css via
// globals.css; Studios namn --vs-* i scene/studio.css). Text i Inter och siffror i Geist Mono som resten av produkten
// (tokenfilens --sg-next-*), rubriker i Big Shoulders. Typsnitten hämtas vid bygget och serveras lokalt av Next
// (next/font); utan nät gäller systemreserverna. Big Shoulders saknar Nexts mått för reservtypsnittet, därav adjustFontFallback: false.
const body = Inter({ subsets: ['latin', 'latin-ext'], variable: '--sg-next-body', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--sg-next-mono', display: 'swap' });
const display = Big_Shoulders({ subsets: ['latin', 'latin-ext'], variable: '--font-display', display: 'swap', adjustFontFallback: false });

export const metadata: Metadata = { title: 'Studio · Scoutgaming', description: 'Ny dealer ur ett foto eller en beskrivning' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="sv" className={`${body.variable} ${mono.variable} ${display.variable}`}>
    <body>{children}</body>
  </html>;
}
