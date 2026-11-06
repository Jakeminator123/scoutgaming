'use client';
// Genereringen dockad i studion (Generate.dc.html): högerpanel på breda skärmar, ark över
// inspektören annars. Panelen förifylls ur sammanhanget (scene/dock-context.mjs); Esc och Stäng
// lämnar fokus tillbaka till knappen Generera.
import { useEffect, useRef } from 'react';
import { GenerationPanel, type GenerationPanelProps } from '../../app/generera/generation-panel';
import type { DockContext } from '../dock-context.mjs';
import { Segmented } from './fields';

const FROM = { background: 'bakgrunden', table: 'bordet', chair: 'stolen', dealer: 'dealern' } as const;

export function GenerateDock({ context, bgMode, onBgMode, dealerMethod, onDealerMethod, onClose, onUse, standalone, web = false }: {
  context: DockContext; bgMode: 'image' | 'loop'; onBgMode: (mode: 'image' | 'loop') => void;
  dealerMethod: 'v2v' | 'i2v'; onDealerMethod: (method: 'v2v' | 'i2v') => void;
  onClose: () => void; onUse: GenerationPanelProps['onUse']; standalone?: string | null; web?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const k = context.keyframes;
  return <aside className="vs-dock vs-sg" id="vs-generate-dock" aria-labelledby="vs-dock-title" data-recipe={context.recipeId}
    onKeyDown={event => { if (event.key === 'Escape' && !(event.target as HTMLElement).closest('dialog')) { event.stopPropagation(); onClose(); } }}>
    <header className="vs-dock-head">
      <div className="vs-dock-heading">
        <h2 id="vs-dock-title" ref={heading} tabIndex={-1}>Generera med Runway</h2>
        <span className="vs-muted vs-small-text">Planera först. Inget skickas förrän du bekräftar.</span>
      </div>
      <button type="button" className="vs-dock-close" aria-label="Stäng genereringen" onClick={onClose}>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>
    <section className="vs-dock-context" aria-label="Förval ur studion" data-kind={context.kind}>
      <div className="vs-eyebrow">Förifyllt från {FROM[context.kind]}</div>
      <div className="vs-dock-title">{context.title}</div>
      <div className="vs-mono vs-muted vs-small-text">{context.detail}</div>
      {context.kind === 'background' && <Segmented label="Bakgrundens recept" value={bgMode} onChange={onBgMode} options={[{ value: 'image', label: 'Bild' }, { value: 'loop', label: 'Loop' }]} />}
      {context.kind === 'dealer' && <Segmented label="Metod för dealerklippet" value={dealerMethod} onChange={onDealerMethod} options={[{ value: 'v2v', label: 'Video till video' }, { value: 'i2v', label: 'Bild till video' }]} />}
      {k && <ul className="vs-dock-keyframes" aria-label="Nyckelbilder efter poskedjan">
        <li data-missing={!k.first || undefined}><span>Första · {k.poses.start}</span><span className="vs-mono">{k.first ?? `saknas (${k.field[k.poses.start]})`}</span></li>
        {context.recipeId === 'dealer-clip-i2v' && <li data-missing={!k.last || undefined}><span>Sista · {k.poses.end}</span><span className="vs-mono">{k.last ?? `saknas (${k.field[k.poses.end]})`}</span></li>}
      </ul>}
      {context.notes.map(note => <p key={note.text} className="vs-note" data-error={note.tone === 'warn' || undefined} role={note.tone === 'warn' ? 'status' : undefined}>{note.tone === 'warn' && <strong>Obs: </strong>}{note.text}</p>)}
      {standalone && <a className="vs-small-text" href={standalone}>Öppna genereringen som egen sida</a>}
    </section>
    <GenerationPanel compact {...context.props} onUse={onUse} web={web} />
  </aside>;
}
