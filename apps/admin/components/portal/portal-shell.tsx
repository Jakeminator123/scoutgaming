'use client';

// Portalens skal: rot, sidomeny (brand, navigationslista, fot) och main, med portal.css och tokens
// ur packages/ui/tokens.css. Partnerportalen använder det för bolagslistan och bolagsvyn, nya
// Admin-sidor med egna menyval och egen undertext. Bara presentation: historik, lämna-vakt, sök och
// preferenser ligger hos anroparen och kommer in via props. Menyvalen är vanliga <a href>. Skalet monterar ⌘K-paletten
// (command-palette.tsx) när anroparen ger dess innehåll, rörelsen (motion.tsx) och kvittona (portal-toaster.tsx).
import React, { type ComponentType, type MouseEventHandler, type ReactNode } from 'react';
import { PageEyebrow, PortalRoot } from './ui';
import { CommandPalette, type PortalPalette } from './command-palette';
import { usePageMotion } from './motion';
import { PortalToaster } from './portal-toaster';
import './portal.css';

export type PortalNavItem = {
  /** Nyckel i listan: stabil när adressen byter frågeparametrar, så att fokus stannar på länken. */
  id: string;
  href?: string | null;
  label: ReactNode;
  icon?: ComponentType<{ size?: number; className?: string; 'aria-hidden'?: 'true' }>;
  /** Siffran till höger; 0 och tomt visas inte. */
  count?: ReactNode;
  current?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  /** Rubriken länken står under. Länkar i följd med samma rubrik bildar en grupp; utan rubrik står länken direkt i menyn. */
  group?: string;
};

function navSections(nav: PortalNavItem[]) {
  const sections: { group?: string; items: PortalNavItem[] }[] = [];
  for (const item of nav) {
    const last = sections.at(-1);
    if (item.group && last?.group === item.group) last.items.push(item); else sections.push({ group: item.group, items: [item] });
  }
  return sections;
}

export type PortalShellProps = {
  /** `data-surface` på roten. */
  surface: string;
  /** Namnet i sidomenyn; dess första bokstav blir märket. */
  name: string;
  /** Undertexten under namnet. */
  sub: ReactNode;
  /** Sidmallens eyebrow för alla sidor i skalet. */
  eyebrow?: ReactNode;
  navLabel: string;
  nav: PortalNavItem[];
  /** Mellan brand och meny (bolagsvyns tilldelning och sökknapp). */
  beforeNav?: ReactNode;
  foot?: ReactNode;
  /** Efter `.shell` i roten: dialoger och toasts. */
  overlays?: ReactNode;
  theme?: string;
  language?: string;
  /** Klick på roten, för anropare som fångar länkar. */
  onClick?: MouseEventHandler<HTMLDivElement>;
  /** ⌘K-paletten (command-palette.tsx): knappen under menyns överdel, Ctrl/⌘+K och dialogen. */
  palette?: PortalPalette;
  /** Byts när innehållet byts utan sidladdning (Partnerportalens vyer): innehållet glider in (motion.tsx). */
  pageKey?: string;
  /** Sidans innehåll i `main`. */
  children?: ReactNode;
};

const link = ({ id, href, label, icon: Icon, count, current, onClick: follow }: PortalNavItem) => <a href={href ?? undefined} key={id} className="nav" aria-current={current ? 'page' : undefined} onClick={follow}>
  {Icon ? <Icon size={16} aria-hidden="true" className="nav-icon" /> : null}<span className="label">{label}</span>{count ? <span className="count">{count}</span> : null}</a>;

export function PortalShell({ surface, name, sub, eyebrow = null, navLabel, nav, beforeNav, foot, overlays, theme, language, onClick, palette, pageKey, children }: PortalShellProps) {
  const [portalRoot, setPortalRoot] = React.useState<HTMLDivElement | null>(null);
  const stage = usePageMotion(pageKey);
  return <div className="partner-portal" onClick={onClick} data-surface={surface} data-theme={theme} lang={language} ref={setPortalRoot}>
    <PortalRoot.Provider value={portalRoot}><PageEyebrow.Provider value={eyebrow}>
      <div className="shell">
        <aside className="side">
          {/* Märket vänds till ett ess (packages/ui/motion.css); hela märket är dekor, namnet står i texten bredvid. */}
          <div className="brand sg-flip-host"><span className="sg-flip sg-flip--filled" aria-hidden="true"><span className="sg-flip__card">
            <span className="mark sg-flip__face">{name.slice(0, 1).toUpperCase()}</span>
            <span className="sg-flip__back sg-card-back"><span className="sg-card-back__rank">A</span><span className="sg-card-back__suit">♠</span></span>
          </span></span><div><div className="name">{name}</div><div className="sub">{sub}</div></div></div>
          {beforeNav}
          {palette ? <CommandPalette palette={palette} /> : null}
          <nav aria-label={navLabel}>{navSections(nav).map(({ group, items }, index) => group
            ? <div className="nav-group" role="group" aria-labelledby={`nav-group-${index}`} key={`group-${index}`}><p className="nav-heading" id={`nav-group-${index}`}>{group}</p>{items.map(link)}</div>
            : items.map(link))}</nav>
          <div className="foot">{foot}</div>
        </aside>
        <main className="main" ref={stage}>{children}</main>
      </div>
      {overlays}
      <PortalToaster theme={theme} />
    </PageEyebrow.Provider></PortalRoot.Provider>
  </div>;
}

/** Kontoraden i foten: initialer, namn och roll; `children` står till höger (preferenser). */
export function PortalUser({ user, role, children }: { user: string; role: ReactNode; children?: ReactNode }) {
  return <div className="who"><span className="avatar" aria-hidden="true">{user.slice(0, 2).toUpperCase()}</span><div><div><b>{user}</b></div><div className="small">{role}</div></div>
    {children}</div>;
}
