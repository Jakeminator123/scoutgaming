'use client';

// Systems verktyg är klientkod som läser sessionen när de laddas, så de renderas aldrig på servern. Stilmallen
// hänger på den här filen, som i dealer-tool-loader.tsx.
import dynamic from 'next/dynamic';
import { Page } from '../portal/ui';
import './tool-surface';

const loading = () => <Page title="System" intro="Läser…" />;

export const SystemAgentsLoader = dynamic(() => import('./system-agents-tool').then(mod => mod.SystemAgentsTool), { ssr: false, loading });
