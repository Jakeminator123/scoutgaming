'use client';

// Systems verktyg är klientkod som läser sessionen när de laddas, så de renderas aldrig på servern.
import dynamic from 'next/dynamic';
import { Page } from '../portal/ui';

const loading = () => <Page title="System" intro="Läser…" />;

export const SystemAgentsLoader = dynamic(() => import('./system-agents-tool').then(mod => mod.SystemAgentsTool), { ssr: false, loading });
