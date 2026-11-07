'use client';

// Bolagslistan (/partner): samma skal och sidmall som bolagsvyn (partner-operator-workspace.jsx),
// med PortalShell och primitiverna i components/portal. Listan visar bara bolag ur servern.
import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { workspaceSurfacePath } from '../../../../packages/navigation/workspace-surfaces.mjs';
import { usePartnerPreferences } from './partner-copy.mjs';
import { PartnerSessionActions } from './partner-session-actions';
import { Badge, Empty, Page, PreferencesMenu } from '../portal/ui';
import { PortalShell, PortalUser } from '../portal/portal-shell';

type Partner = { slug: string; name: string };

export function PartnerWorkspace({ user, operators, accessClass, apiBase = '/admin-app/api/partner/snapshot' }: {
  user: string; operators: Partner[]; accessClass: 'partner' | 'internal-admin'; apiBase?: string;
}) {
  const preferences = usePartnerPreferences(), { language, theme, copy } = preferences;
  const [query, setQuery] = useState('');
  const admin = accessClass === 'internal-admin';
  // Invalid destinations never become a fallback to another operator.
  const partners = operators.flatMap(operator => {
    const href = workspaceSurfacePath('partner', 'overview', operator.slug);
    return href ? [{ ...operator, href }] : [];
  });
  const matching = partners.filter(operator => `${operator.name} ${operator.slug}`.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const search = partners.length > 0 ? <input type="search" className="input directory-search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={event => setQuery(event.target.value)} /> : null;
  return <PortalShell surface="partner" theme={theme} language={language} eyebrow={copy.level} name="Scoutgaming" sub={copy.portal} navLabel={copy.menu}
    nav={[{ id: 'partners', href: '/partner', label: copy.partners, icon: Building2, count: partners.length, current: true }]}
    foot={<>
      <PortalUser user={user} role={admin ? copy.admin : copy.member}><PreferencesMenu copy={copy} preferences={preferences} /></PortalUser>
      <PartnerSessionActions apiBase={apiBase} accessClass={accessClass} language={language} returnTo="/partner" />
      {admin ? <nav className="prefs" aria-label={copy.sameLogin}><a href="/admin">{copy.control}<span aria-hidden="true"> ↗</span></a><a href="/lobby">{copy.player}<span aria-hidden="true"> ↗</span></a></nav> : null}
    </>}>
    <Page title={copy.partners} intro={admin ? copy.directoryIntroAdmin : copy.directoryIntroMember} actions={search}>
      {matching.length ? <div className="room-grid" role="list" aria-label={copy.partners}>
        {matching.map(operator => <div role="listitem" key={operator.slug}><a className="card company-card" href={operator.href}>
          <Badge>{copy.company}</Badge><h2>{operator.name}</h2>
          <span className="link-quiet">{copy.open}<span aria-hidden="true"> →</span></span>
        </a></div>)}
      </div> : <div role="status"><Empty icon={<Building2 size={20} />} title={partners.length ? copy.noMatches : copy.noPartners} text={partners.length ? copy.noMatchesBody : copy.noPartnersBody} /></div>}
      <p className="small muted mt">{copy.directoryNote}</p>
    </Page>
  </PortalShell>;
}
