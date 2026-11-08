import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import './globals.css';
import '../scene/studio.css';

// Rotlayouten för /studio: typsnitt och tema. Färgerna är produktens standardtema (packages/ui/tokens.css via
// globals.css; Studios namn --vs-* i scene/studio.css). Typsnitten laddas som i Admin (apps/admin/app/layout.tsx):
// lokala variabla filer i app/fonts (README där) i tokenfilens --sg-next-*, så att bygget inte beror på
// fonts.googleapis.com. Text i Inter och siffror i JetBrains Mono, samma filer som Admin; rubriker i Big Shoulders,
// Studios rubriktypsnitt, genom samma --sg-next-display som Admins Space Grotesk.
const display = localFont({ src: './fonts/big-shoulders-latin-wght-normal.woff2', weight: '100 900', variable: '--sg-next-display', display: 'swap', adjustFontFallback: false });
const body = localFont({ src: './fonts/inter-latin-wght-normal.woff2', weight: '100 900', variable: '--sg-next-body', display: 'swap' });
const mono = localFont({ src: './fonts/jetbrains-mono-latin-wght-normal.woff2', weight: '100 800', variable: '--sg-next-mono', display: 'swap' });

export const metadata: Metadata = { title: 'Studio · Scoutgaming', description: 'Ny dealer ur ett foto eller en beskrivning' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="sv" className={`${display.variable} ${body.variable} ${mono.variable}`}>
    <body>{children}</body>
  </html>;
}
