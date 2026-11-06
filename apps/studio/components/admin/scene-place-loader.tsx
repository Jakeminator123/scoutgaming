'use client';

// Bordets plats laddas bara i webbläsaren, som dealerns verktyg (dealer-tool-loader.tsx): gamla Admins delar läser
// location när de laddas. Stilmallen hänger på den här filen, så att sidan får den som vanlig <link>.
import dynamic from 'next/dynamic';
import { Page } from '../portal/ui';
import './tool-surface';

export const ScenePlaceLoader = dynamic(() => import('./scene-place-tool').then(mod => mod.ScenePlaceTool),
  { ssr: false, loading: () => <Page title="Bordets plats" intro="Läser scenen…" /> });
