'use client';

// Bolagslistan (/partner): samma skal och sidmall som bolagsvyn (partner-operator-workspace.jsx),
// med partner-portal.css och primitiverna i views/ui.tsx. Listan visar bara bolag ur servern.
import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { workspaceSurfacePath } from '../../../../packages/navigation/workspace-surfaces.mjs';
import { usePartnerPreferences } from './partner-copy.mjs';
import { PartnerSessionActions } from './partner-session-actions';
import { Badge, Empty, Page, PageEyebrow, PortalRoot, PreferencesMenu } from './views/ui';
import './partner-portal.css';

type Partner = { slug: string; name: string };

export function PartnerWorkspace({ user, operators, accessClass, apiBase = '/studio/api/partner/snapshot' }: {
  user: string; operators: Partner[]; accessClass: 'partner' | 'internal-admin'; apiBase?: string;
}) {
  const preferences = usePartnerPreferences(), { language, theme, copy } = preferences;
  const [query, setQuery] = useState('');
  const [portalRoot, setPortalRoot] = useState<HTMLDivElement | null>(null);
  const admin = accessClass === 'internal-admin';
  // Invalid destinations never become a fallback to another operator.
  const partners = operators.flatMap(operator => {
    const href = workspaceSurfacePath('partner', 'overview', operator.slug);
    return href ? [{ ...operator, href }] : [];
  });
  const matching = partners.filter(operator => `${operator.name} ${operator.slug}`.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const search = partners.length > 0 ? <input type="search" className="input directory-search" aria-label={copy.search} placeholder={copy.search} value={query} onChange={event => setQuery(event.target.value)} /> : null;
  return <div className="partner-portal" data-surface="partner" data-theme={theme} lang={language} ref={setPortalRoot}>
    <PortalRoot.Provider value={portalRoot}><PageEyebrow.Provider value={copy.level}>
      <div className="shell">
        <aside className="side">
          <div className="brand"><span className="mark" aria-hidden="true">S</span><div><div className="name">Scoutgaming</div><div className="sub">{copy.portal}</div></div></div>
          <nav aria-label={copy.menu}><a href="/partner" className="nav" aria-current="page"><Building2 size={16} aria-hidden="true" className="nav-icon" /><span className="label">{copy.partners}</span>{partners.length ? <span className="count">{partners.length}</span> : null}</a></nav>
          <div className="foot">
            <div className="who"><span className="avatar" aria-hidden="true">{user.slice(0, 2).toUpperCase()}</span><div><div><b>{user}</b></div><div className="small">{admin ? copy.admin : copy.member}</div></div>
              <PreferencesMenu copy={copy} preferences={preferences} /></div>
            <PartnerSessionActions apiBase={apiBase} accessClass={accessClass} language={language} returnTo="/partner" />
            {admin ? <nav className="prefs" aria-label={copy.sameLogin}><a href="/admin">{copy.control}<span aria-hidden="true"> ↗</span></a><a href="/lobby">{copy.player}<span aria-hidden="true"> ↗</span></a></nav> : null}
          </div>
        </aside>
        <main className="main">
          <Page title={copy.partners} intro={admin ? copy.directoryIntroAdmin : copy.directoryIntroMember} actions={search}>
            {matching.length ? <div className="room-grid" role="list" aria-label={copy.partners}>
              {matching.map(operator => <div role="listitem" key={operator.slug}><a className="card company-card" href={operator.href}>
                <Badge>{copy.company}</Badge><h2>{operator.name}</h2>
                <span className="link-quiet">{copy.open}<span aria-hidden="true"> →</span></span>
              </a></div>)}
            </div> : <div role="status"><Empty icon={<Building2 size={20} />} title={partners.length ? copy.noMatches : copy.noPartners} text={partners.length ? copy.noMatchesBody : copy.noPartnersBody} /></div>}
            <p className="small muted mt">{copy.directoryNote}</p>
          </Page>
        </main>
      </div>
    </PageEyebrow.Provider></PortalRoot.Provider>
  </div>;
}
