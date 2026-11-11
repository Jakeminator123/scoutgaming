'use client';

// Kvittona (sonner) i portalens rot, en gång per skal: korta besked som "Länken är kopierad". Utseendet står i
// command-palette.css (.sg-toaster): bläck med en limestreck i båda lägena.
import { Toaster } from 'sonner';

export function PortalToaster({ theme }: { theme?: string }) {
  return <Toaster className="sg-toaster" theme={theme === 'light' ? 'light' : 'dark'} position="bottom-right" closeButton duration={3200} toastOptions={{ className: 'toast' }} />;
}
