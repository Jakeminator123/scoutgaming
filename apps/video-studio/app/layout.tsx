import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Big_Shoulders, Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import '../scene/studio.css';

// Typsnitten hämtas vid bygget och serveras lokalt av Next (next/font); utan nät gäller systemreserverna i studio.css.
const display = Big_Shoulders({ subsets: ['latin', 'latin-ext'], axes: ['opsz'], variable: '--font-display', display: 'swap' });
const text = Geist({ subsets: ['latin', 'latin-ext'], variable: '--font-text', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = { title: 'Dealer Studio · Scoutgaming', description: 'Videostudio för dealerklipp och scener' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="sv" className={`${display.variable} ${text.variable} ${mono.variable}`}>
    <body>{children}</body>
  </html>;
}
