import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { StudioShell } from '../studio-shell';

// /studio/snabb (kort adress /snabb): Studios ram (app/studio-shell.tsx) med sidans namn. Rotlayouten ger typsnitt och färger.
export const metadata: Metadata = { title: 'Ny dealer · Studio', description: 'Skapa en dealer ur ett foto eller en beskrivning.' };

export default function SnabbLayout({ children }: { children: ReactNode }) {
  return <StudioShell note="Ny dealer">{children}</StudioShell>;
}
