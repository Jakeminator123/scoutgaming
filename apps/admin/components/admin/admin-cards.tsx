// Korten i nya Admins listor: server-komponenter på portalens .room-grid och .room-card. Bilderna är dekoration,
// kortet säger namnet, och en bild som inte går att läsa lämnar bara ramen kvar.
import type { CSSProperties, ReactNode } from 'react';
import { DealerRestLayer, type DealerRestSource } from './dealer-rest';
import { DealerMedia } from '../portal/dealer-media';
import './admin-pages.css';

export function CardGrid({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="room-grid" aria-label={label}>{children}</ul>;
}

export type CardVersion = 'v2' | 'v3';
const VERSION_TITLE: Record<CardVersion, string> = { v2: 'Version 2: gjord här i Admin', v3: 'Version 3: uppmätt på dealerns sida' };

/** Versionens märke: texten V2 eller V3, och kortet frostat svagt rosa (V2) eller blått (V3). Färgen är bara stöd, texten säger det. */
export const VersionChip = ({ version }: { version: CardVersion }) =>
  <span className={`chip admin-version ${version}`} title={VERSION_TITLE[version]}>{version.toUpperCase()}</span>;

export function ListCard({ href, thumb, title, lines, badge, foot, version }: { href?: string; thumb: ReactNode; title: string; lines: (string | null)[]; badge?: ReactNode; foot?: ReactNode; version?: CardVersion }) {
  const body = <>{thumb}<div className="room-card-body">
    <div className="room-card-text"><span className="strong ellipsis" title={title}>{title}</span>{lines.filter(Boolean).map(line => <span key={line} className="small muted">{line}</span>)}</div>
    {badge || version ? <div className="room-card-chips">{version ? <VersionChip version={version} /> : null}{badge}</div> : null}
  </div></>;
  // sg-lift: rörelselagrets kortlyft (packages/ui/motion.css; kortets regler i components/portal/portal.css), bara på kort som är länkar.
  const frost = `${version ? ` admin-${version}` : ''}${href ? ' sg-lift' : ''}`;
  // Med en fot är kortet en ram runt länken och foten: en knapp får inte ligga i en länk, och inte utanför kortet.
  if (foot) return <li><div className={`room-card with-foot${frost}`}>{href ? <a href={href} className="room-card-link">{body}</a> : <div>{body}</div>}<div className="room-card-foot">{foot}</div></div></li>;
  return <li>{href ? <a href={href} className={`room-card${frost}`}>{body}</a> : <div className={`room-card${frost}`}>{body}</div>}</li>;
}

const Picture = ({ src, className, style }: { src: string; className?: string; style?: CSSProperties }) =>
  <img src={src} alt="" loading="lazy" decoding="async" className={className} style={style} />;

/** Dealerns lobbybild (vit bakgrund), annars initialerna. Med en loop spelar kortet den när pekaren vilar på det (dealer-media.tsx). */
export function DealerThumb({ image, initials, loop = null }: { image: string | null; initials: string; loop?: string | null }) {
  if (image) return <DealerMedia className="scene-thumb admin-portrait" mediaClassName="layer whole" still={image} loop={loop} />;
  return <div className="scene-thumb" aria-hidden="true"><span className="plate">{initials}</span></div>;
}

export function MaterialThumb({ image }: { image: string | null }) {
  return <div className="scene-thumb" aria-hidden="true">
    {image ? <Picture src={image} className="layer whole" /> : <span className="admin-cover-caption">Video</span>}
  </div>;
}

type Placed = { url: string; style?: CSSProperties | null };
export type SceneCoverData = { picture: string | null; caption: string | null; background: Placed | null;
  table: (Placed & { width?: number; height?: number; measured?: { canvas: number[]; transform: number[] } | null }) | null;
  /** Scenens detaljer (skon) i ritordning; under: före bordet (en detalj bakom dealern), annars efter. */
  details?: (Placed & { under: boolean })[];
  /** Dealerns vila (scene-list.mjs dealerRest) på sin plats; parts i ritordning, under: före bordet (kroppen vid en delning). */
  dealer?: { source: DealerRestSource; style: CSSProperties; parts: { under: boolean; clip: string | null }[] } | null };

/** Scenens bild: en färdig bild, eller bakgrund, bord och dealerns vila på sina platser. Ett uppmätt bord ritas med sin mätta matris. */
export function SceneCover({ cover: { picture, background, table, details = [], dealer = null, caption } }: { cover: SceneCoverData }) {
  const detailLayers = (under: boolean) => details.map((row, index) => row.under === under ? <Picture key={`${index}:${under}`} src={row.url} style={row.style ?? undefined} /> : null);
  const dealerLayers = (under: boolean) => dealer ? dealer.parts.map((part, index) => part.under === under
    ? <DealerRestLayer key={`dealer:${index}`} source={dealer.source} style={dealer.style} clip={part.clip} /> : null) : null;
  return <div className="scene-thumb admin-cover" aria-hidden="true">
    {picture ? <Picture src={picture} className="fill" /> : null}
    {background ? <Picture src={background.url} className={background.style ? undefined : 'fill'} style={background.style ?? undefined} /> : null}
    {detailLayers(true)}
    {dealerLayers(true)}
    {table?.measured
      ? <svg viewBox={`0 0 ${table.measured.canvas.join(' ')}`} preserveAspectRatio="xMidYMid slice"><image href={table.url} width={table.width} height={table.height} transform={`matrix(${table.measured.transform.join(' ')})`} /></svg>
      : table?.style ? <Picture src={table.url} style={table.style} /> : null}
    {detailLayers(false)}
    {dealerLayers(false)}
    {caption ? <span className="admin-cover-caption">{caption}</span> : null}
  </div>;
}
