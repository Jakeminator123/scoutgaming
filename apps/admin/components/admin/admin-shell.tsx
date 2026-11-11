'use client';

// Nya Admins skal: Partnerportalens layout (components/portal) med Admins meny. Länkarna är vanliga <a href>,
// så varje sida laddas och behörighetsprövas av servern. docs/plans/ADMIN-NY.md.
import type { ReactNode } from 'react';
import { Building2, Clapperboard, Images, LayoutDashboard, Settings, UserRound, UsersRound } from 'lucide-react';
import { PortalShell, PortalUser } from '../portal/portal-shell';
import { PartnerSessionActions } from '../partner/partner-session-actions';
import { adminCurrent, adminMenu } from './admin-menu.mjs';
import { CleanupRunner } from './pending-deletions';
import type { PaletteGroup, PortalPalette } from '../portal/command-palette';
import { adminPaletteGroups, adminPaletteStatic } from '../portal/palette-items.mjs';

const ICONS = { overview: LayoutDashboard, dealers: UserRound, scenes: Clapperboard, material: Images, companies: Building2, accounts: UsersRound, system: Settings };

// ⌘K-palettens data läses först när den öppnas: katalogen och det sparade projektet, samma GET-vägar som Admins
// verktyg läser (lib/admin-client.mjs). Går projektet inte att läsa visas bolag, spelbord och dealers ändå, utan bilder.
async function readJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' } });
  if (!response.ok) throw Object.assign(new Error('admin_palette_read_failed'), { statusCode: response.status });
  return await response.json();
}
async function loadPalette(signal: AbortSignal): Promise<PaletteGroup[]> {
  const [catalog, saved] = await Promise.allSettled([readJson('/admin/_data/catalog', signal), readJson('/admin-app/api/project', signal)]);
  if (catalog.status === 'rejected') throw catalog.reason;
  return adminPaletteGroups({ administration: catalog.value?.administration, project: saved.status === 'fulfilled' ? saved.value?.project ?? null : null, origin: window.location.origin }) as PaletteGroup[];
}
const PALETTE: PortalPalette = {
  label: 'Sök bolag, spelbord, dealers och material', button: 'Sök', groups: adminPaletteStatic(adminMenu) as PaletteGroup[], load: loadPalette, searchOnly: ['scenes', 'material', 'new-table'],
  words: { empty: 'Inget matchar. Prova ett annat namn.', loading: 'Hämtar bolag, spelbord och dealers…', failed: 'Bolag, spelbord och dealers kunde inte hämtas. Stäng och öppna igen.',
    open: 'öppna', copy: 'kopiera länk', close: 'stäng', copied: 'Länken är kopierad', copyFailed: 'Länken kunde inte kopieras' },
};

export function AdminShell({ user, path, children }: { user: string; path: string; children: ReactNode }) {
  const current = adminCurrent(path);
  const nav = adminMenu.map(item => ({ ...item, icon: ICONS[item.id as keyof typeof ICONS], current: item.id === current }));
  return <PortalShell surface="admin" name="Scoutgaming" sub="Admin" eyebrow="Admin" navLabel="Admin" nav={nav} palette={PALETTE} foot={<>
    <PortalUser user={user} role="Scoutgamings personal" />
    <PartnerSessionActions apiBase="/admin-app/api/partner/snapshot" accessClass="internal-admin" language="sv" returnTo={path} />
    <nav className="prefs" aria-label="Andra ytor"><a href="/partner">Partnerportalen<span aria-hidden="true"> ↗</span></a><a href="/lobby">Lobbyn<span aria-hidden="true"> ↗</span></a></nav>
  </>}><CleanupRunner />{children}</PortalShell>;
}
