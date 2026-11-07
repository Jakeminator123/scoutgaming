import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { JetBrains_Mono, Manrope, Playfair_Display } from 'next/font/google';
import './globals.css';
import '../scene/studio.css';

// Rotlayouten för /studio: typsnitt och tokens (scene/studio.css, --vs-*). Typsnitten hämtas vid bygget och
// serveras lokalt av Next (next/font); utan nät gäller systemreserverna i studio.css.
const manrope = Manrope({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700'], variable: '--font-manrope', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], weight: ['400', '500'], variable: '--font-jetbrains', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin', 'latin-ext'], weight: ['600', '700'], variable: '--font-playfair', display: 'swap' });

export const metadata: Metadata = { title: 'Studio · Scoutgaming', description: 'Ny dealer ur ett foto eller en beskrivning' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="sv" className={`${manrope.variable} ${mono.variable} ${playfair.variable}`}>
    <body>{children}</body>
  </html>;
}
