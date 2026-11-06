// Studions gemensamma ram: märket, sidhuvudet och scenens ljus. Ingen status: fungerar på server och klient.
import type { ReactNode } from 'react';
import { skapaUrl } from '../lib/base-path.mjs';

/** Märket: en spelmark med startknapp. */
export function Mark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="15.5" fill="currentColor" />
    <circle cx="16" cy="16" r="13.5" fill="none" stroke="var(--vs-bg)" strokeWidth="3" strokeDasharray="5.3 5.3" />
    <circle cx="16" cy="16" r="9.5" fill="var(--vs-bg)" />
    <path d="M13 10.8 22 16l-9 5.2z" fill="currentColor" />
  </svg>;
}

export function Logo() {
  return <a className="vs-logo" href={skapaUrl('/')}><Mark /><span>Dealer Studio</span></a>;
}

export type Place = 'studio' | 'katalog' | 'generera' | 'export' | 'snabb';
const PLACES: { id: Place; label: string; path: string; webOnly?: boolean }[] = [
  { id: 'studio', label: 'Studion', path: '/scen' }, { id: 'katalog', label: 'Katalog', path: '/katalog' }, { id: 'generera', label: 'Generera', path: '/generera' },
  { id: 'export', label: 'Export', path: '/export' }, { id: 'snabb', label: 'Ny dealer', path: '/snabb', webOnly: true },
];

/** Sidornas meny. Ny dealer går mot Admins jobbkö och visas bara där den finns, på webben (R3). */
export function SiteNav({ current, web }: { current?: Place; web: boolean }) {
  return <nav className="vs-nav" aria-label="Studion">
    {PLACES.filter(place => web || !place.webOnly).map(place => <a key={place.id} href={skapaUrl(place.path)} aria-current={current === place.id ? 'page' : undefined}>{place.label}</a>)}
  </nav>;
}

/** Sidhuvudet på sidorna runt studion. `children` står längst till höger. */
export function SiteBar({ current, web, children }: { current?: Place; web: boolean; children?: ReactNode }) {
  return <header className="vs-topbar"><Logo /><SiteNav current={current} web={web} /><span className="vs-grow" />{children}</header>;
}

export function Status({ children, off = false, title }: { children: ReactNode; off?: boolean; title?: string }) {
  return <span className="vs-status" title={title}><span className="vs-dot" data-off={off || undefined} aria-hidden="true" />{children}</span>;
}

/** Scenens ljus bakom sidan. Utan bild står rummets eget ljus kvar. */
export function Ambient({ src }: { src?: string | null }) {
  return <div className="vs-ambient" aria-hidden="true">{src && <div key={src} className="vs-ambient-image" style={{ backgroundImage: `url("${src}")` }} />}</div>;
}
