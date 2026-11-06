'use client';

// System › AI-agenter: gamla Admins OpenAI-kort (system-page.tsx) och modellväljare (connected-services.tsx),
// oförändrade i verktygsytan och med samma anrop. Sidan runt dem är nya Admins.
import { AgentModelsPanel } from '../../client/admin/components/studio/connected-services';
import { OpenAiCard } from '../../client/admin/components/studio/system-page';
import { Crumbs, Page } from '../portal/ui';
import { systemHref } from './admin-system.mjs';
import { ToolSurface } from './tool-surface';

export function SystemAgentsTool() {
  return <Page eyebrow={<Crumbs items={[{ label: 'System', href: systemHref }, { label: 'AI-agenter' }]} />} title="AI-agenter"
    intro="Vilken modell varje AI-agent använder, och om OpenAI-nyckeln finns i driften.">
    <ToolSurface><div className="grid gap-4"><OpenAiCard active /><AgentModelsPanel /></div></ToolSurface>
  </Page>;
}
