'use client';

// Verktygen är klientkod som läser location när de laddas, så de renderas aldrig på servern. Stilmallen hänger på
// den här filen och inte på verktygen: sidan får den som vanlig <link>, inte först när verktyget laddat klart.
import dynamic from 'next/dynamic';
import { Page } from '../portal/ui';
import './tool-surface';
import './admin-overview.css';

const loading = () => <Page title="Dealer" intro="Läser dealern…" />;

export const DealerOverviewLoader = dynamic(() => import('./dealer-clip-overview').then(mod => mod.DealerClipOverview), { ssr: false, loading });
export const DealerClipLoader = dynamic(() => import('./dealer-clip-tool').then(mod => mod.DealerClipTool), { ssr: false, loading });
export const DealerVoiceLoader = dynamic(() => import('./dealer-voice-tool').then(mod => mod.DealerVoiceTool), { ssr: false, loading });
