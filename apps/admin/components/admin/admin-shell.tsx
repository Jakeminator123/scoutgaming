'use client';

// Nya Admins skal: Partnerportalens layout (components/portal) med Admins meny. Länkarna är vanliga <a href>,
// så varje sida laddas och behörighetsprövas av servern. docs/plans/ADMIN-NY.md.
import type { ReactNode } from 'react';
import { Building2, Clapperboard, Images, LayoutDashboard, Settings, UserRound, UsersRound } from 'lucide-react';
import { PortalShell, PortalUser } from '../portal/portal-shell';
import { PartnerSessionActions } from '../partner/partner-session-actions';
import { adminCurrent, adminMenu } from './admin-menu.mjs';
import { CleanupRunner } from './pending-deletions';

const ICONS = { overview: LayoutDashboard, dealers: UserRound, scenes: Clapperboard, material: Images, companies: Building2, accounts: UsersRound, system: Settings };

export function AdminShell({ user, path, children }: { user: string; path: string; children: ReactNode }) {
  const current = adminCurrent(path);
  const nav = adminMenu.map(item => ({ ...item, icon: ICONS[item.id as keyof typeof ICONS], current: item.id === current }));
  return <PortalShell surface="admin" name="Scoutgaming" sub="Admin" eyebrow="Admin" navLabel="Admin" nav={nav} foot={<>
    <PortalUser user={user} role="Scoutgamings personal" />
    <PartnerSessionActions apiBase="/admin-app/api/partner/snapshot" accessClass="internal-admin" language="sv" returnTo={path} />
    <nav className="prefs" aria-label="Andra ytor"><a href="/partner">Partnerportalen<span aria-hidden="true"> ↗</span></a><a href="/lobby">Lobbyn<span aria-hidden="true"> ↗</span></a></nav>
  </>}><CleanupRunner />{children}</PortalShell>;
}
