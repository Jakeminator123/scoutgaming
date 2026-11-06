'use client';
// Biblioteket: flikarna Bakgrund, Bord, Stol, Dealer och Paket (scener). Kort med miniatyr, V3-märke och mediastatus.
import type { CoordinateLists, MediaIndex } from '../../lib/coordinates/types.mjs';
import { mediaEntries } from '../../lib/coordinates/validate.mjs';
import { mediaUrl } from '../barrier';
import { mediaStatus, STATUS_LABEL, type MediaStatus, type PartIds } from '../model';

export type LibraryTab = 'background' | 'table' | 'chair' | 'dealer' | 'scene';
const TABS: { id: LibraryTab; label: string; empty: string }[] = [
  { id: 'background', label: 'Bakgrund', empty: 'Inga bakgrunder i coordinates/backgrounds.' }, { id: 'table', label: 'Bord', empty: 'Inga bord i coordinates/tables.' },
  { id: 'chair', label: 'Stol', empty: 'Inga stolar i coordinates/chairs.' }, { id: 'dealer', label: 'Dealer', empty: 'Inga dealers i coordinates/dealers.' },
  { id: 'scene', label: 'Paket', empty: 'Inga scener i coordinates/scenes.' },
];
type Card = { id: string; title: string; meta: string; thumb: string | null; status: MediaStatus | 'error'; statusText: string };

function aggregate(index: MediaIndex | null, doc: unknown): { status: MediaStatus; text: string } {
  const entries = mediaEntries(doc);
  if (!entries.length) return { status: 'unknown', text: 'Ingen media' };
  const bad = entries.map(({ entry }) => mediaStatus(index, entry.path, entry.sha256)).filter(status => status !== 'ok');
  if (!bad.length) return { status: 'ok', text: STATUS_LABEL.ok };
  return { status: bad[0], text: entries.length === 1 ? STATUS_LABEL[bad[0]] : `${bad.length} av ${entries.length} saknas` };
}

function cards(lists: CoordinateLists, tab: LibraryTab, index: MediaIndex | null): Card[] {
  const background = (id: string | null | undefined) => lists.background.find(item => item.id === id)?.doc ?? null;
  return lists[tab].map(item => {
    const raw = item.doc as Record<string, any> | null;
    if (!raw) return { id: item.id, title: item.id, meta: 'Ogiltig fil', thumb: null, status: 'error', statusText: item.error ?? 'Fel' };
    const { status, text } = aggregate(index, raw);
    const ok = (ref?: { path?: string; sha256?: string } | null) => (ref?.path && mediaStatus(index, ref.path) === 'ok' ? mediaUrl(ref.path, ref.sha256) : null);
    let meta = '', thumb: string | null = null;
    if (tab === 'background') {
      const anchors = Object.keys(raw.anchors ?? {}).length;
      meta = raw.renderer === 'three' ? `3D · ${raw.roomModel?.dimensions?.width ?? '?'} × ${raw.roomModel?.dimensions?.depth ?? '?'} m · projektor, gardiner` : `${anchors ? '2,5D' : 'Foto'} · ${raw.frame.width}×${raw.frame.height}${anchors ? ' · klickytor' : ''}`;
      thumb = ok(raw.media);
    } else if (tab === 'table') {
      meta = `${raw.media.width}×${raw.media.height} · ${raw.filmTemplate ? 'filmmall' : raw.calibration?.status === 'uncalibrated' ? 'ej kalibrerad' : raw.calibration?.status ?? ''}`;
      thumb = ok(raw.media);
    } else if (tab === 'chair') {
      meta = `Alfa · ${raw.media.width}×${raw.media.height}${raw.transform ? '' : ' · transform saknas'}`;
      thumb = ok(raw.media);
    } else if (tab === 'dealer') {
      const clips = raw.clips as { slot: string }[], speech = clips.filter(clip => clip.slot.startsWith('speak.')).length;
      meta = `${clips.length} klipp${speech ? ` · ${speech} repliker` : ''}`;
      thumb = ok(raw.reference);
    } else {
      meta = [raw.dealer, raw.table, raw.chair].filter(Boolean).join(' · ');
      thumb = ok(background(raw.background)?.media);
    }
    return { id: item.id, title: raw.label ?? item.id, meta, thumb, status, statusText: text };
  });
}

export function Library({ lists, index, ids, sceneId, onPick, onScene, tab, onTab, newHref, onNew }: {
  lists: CoordinateLists; index: MediaIndex | null; ids: PartIds; sceneId: string | null;
  onPick: (kind: Exclude<LibraryTab, 'scene'>, id: string | null) => void; onScene: (id: string) => void;
  tab: LibraryTab; onTab: (tab: LibraryTab) => void; newHref?: string | null;
  /** Öppnar genereringen dockad för fliken (i stället för länken till /generera). */
  onNew?: (kind: Exclude<LibraryTab, 'scene'>) => void;
}) {
  const list = cards(lists, tab, index), optional = tab === 'chair' || tab === 'dealer';
  const selected = (id: string) => (tab === 'scene' ? sceneId === id : ids[tab] === id);
  const pick = (id: string) => (tab === 'scene' ? onScene(id) : onPick(tab, id));
  const info = TABS.find(item => item.id === tab)!;
  return <aside className="vs-library" aria-label="Bibliotek">
    <div className="vs-eyebrow">Bibliotek</div>
    <div className="vs-tabs" role="tablist" aria-label="Materialtyp">
      {TABS.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className="vs-tab" onClick={() => onTab(item.id)}>{item.label}</button>)}
    </div>
    <div className="vs-cards" role="list">
      {optional && <button type="button" role="listitem" className="vs-card vs-card-none" aria-pressed={ids[tab] === null} onClick={() => onPick(tab, null)}>
        <span className="vs-card-title">{tab === 'chair' ? 'Ingen stol' : 'Ingen dealer'}</span>
      </button>}
      {list.map(card => <button key={card.id} type="button" role="listitem" className="vs-card" aria-pressed={selected(card.id)} disabled={card.status === 'error'} onClick={() => pick(card.id)}>
        <span className="vs-thumb" aria-hidden="true">{card.thumb && <img src={card.thumb} alt="" loading="lazy" decoding="async" />}</span>
        <span className="vs-card-body">
          <span className="vs-card-title">{card.title}</span>
          <span className="vs-card-meta">{card.meta}</span>
          <span className="vs-card-tags"><span className="vs-v3">V3</span><span className="vs-card-status" data-status={card.status}>{card.statusText}</span></span>
        </span>
      </button>)}
      {!list.length && <p className="vs-empty">{info.empty}</p>}
      {tab !== 'scene' && (onNew
        ? <button type="button" className="vs-new" onClick={() => onNew(tab)}>+ {({ background: 'Ny bakgrund', table: 'Nytt bord', chair: 'Ny stol', dealer: 'Nytt dealerklipp' } as const)[tab]}</button>
        : newHref && <a className="vs-new" href={newHref}>+ {({ background: 'Ny bakgrund', table: 'Nytt bord', chair: 'Ny stol', dealer: 'Ny dealer' } as const)[tab]}</a>)}
    </div>
  </aside>;
}
