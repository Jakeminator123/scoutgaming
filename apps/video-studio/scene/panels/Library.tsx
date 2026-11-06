'use client';
// Biblioteket: en skena med Bakgrund, Bord, Stol, Dealer och Paket (scener) och ett kontaktark med stora bilder.
// Dealern visas nycklad och ett paket som den färdiga scenen. Statusen står bara där något är fel.
import type { ReactNode } from 'react';
import type { CoordinateLists, DealerDoc, MediaIndex } from '../../lib/coordinates/types.mjs';
import { mediaEntries } from '../../lib/coordinates/validate.mjs';
import { mediaUrl } from '../barrier';
import { DealerCutout } from '../Cutout';
import { ScenePoster } from '../ScenePoster';
import { dealerStill, docsOf, find, mediaStatus, STATUS_LABEL, type MediaStatus, type PartIds, type StudioSceneDoc } from '../model';

export type LibraryTab = 'background' | 'table' | 'chair' | 'dealer' | 'scene';
const icon = (path: ReactNode) => <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{path}</svg>;
const TABS: { id: LibraryTab; label: string; empty: string; icon: ReactNode }[] = [
  { id: 'scene', label: 'Paket', empty: 'Inga scener i coordinates/scenes.', icon: icon(<><path d="M3 9h18v11H3z" /><path d="M3 9l2-5 16 0-2 5M9 4 7 9M15 4l-2 5" /></>) },
  { id: 'dealer', label: 'Dealer', empty: 'Inga dealers i coordinates/dealers.', icon: icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></>) },
  { id: 'table', label: 'Bord', empty: 'Inga bord i coordinates/tables.', icon: icon(<><path d="M3 9h18c0 5.5-4 9-9 9s-9-3.5-9-9z" /><path d="M8 13h.01M12 14h.01M16 13h.01" /></>) },
  { id: 'chair', label: 'Stol', empty: 'Inga stolar i coordinates/chairs.', icon: icon(<><path d="M7 3h10l1 10H6z" /><path d="M5 13h14v4H5zM7 17v4M17 17v4" /></>) },
  { id: 'background', label: 'Bakgrund', empty: 'Inga bakgrunder i coordinates/backgrounds.', icon: icon(<><path d="M3 5h18v14H3z" /><path d="m3 16 5-5 4 4 3-3 6 6" /><circle cx="16" cy="9" r="1.4" /></>) },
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
  // Det stora i kortet: dealern nycklad, paketet som färdig scen, annars filens bild.
  const picture = (card: Card) => {
    if (tab === 'dealer') {
      const dealer = find(docsOf(lists, 'dealer'), card.id) as DealerDoc | null;
      return dealer && <DealerCutout name={card.title} still={dealerStill(dealer, index)} chroma={dealer.chroma} body={dealer.body} plane={dealer.plane} />;
    }
    if (tab === 'scene') {
      const scene = find(docsOf(lists, 'scene'), card.id) as StudioSceneDoc | null;
      return scene && <ScenePoster scene={scene} index={index} parts={{ background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table), chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(docsOf(lists, 'dealer'), scene.dealer) }} />;
    }
    // eslint-disable-next-line @next/next/no-img-element
    return card.thumb && <img src={card.thumb} alt="" loading="lazy" decoding="async" />;
  };
  return <aside className="vs-library" aria-label="Bibliotek">
    <div className="vs-tabs" role="tablist" aria-label="Materialtyp" aria-orientation="vertical">
      {TABS.map(item => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className="vs-tab" onClick={() => onTab(item.id)}>{item.icon}{item.label}</button>)}
    </div>
    <div className="vs-shelf">
    <div className="vs-shelf-head"><span className="vs-shelf-title">{info.label}</span><span className="vs-faint vs-mono vs-small-text">{list.length}</span></div>
    <div className="vs-cards" role="list">
      {optional && <button type="button" role="listitem" className="vs-card vs-card-none" aria-pressed={ids[tab] === null} onClick={() => onPick(tab, null)}>
        <span className="vs-card-title">{tab === 'chair' ? 'Ingen stol' : 'Ingen dealer'}</span>
      </button>}
      {list.map(card => <button key={card.id} type="button" role="listitem" className="vs-card" aria-pressed={selected(card.id)} disabled={card.status === 'error'} title={`${card.title} · ${card.meta}`} onClick={() => pick(card.id)}>
        <span className="vs-thumb" data-kind={tab} aria-hidden="true">{picture(card)}</span>
        <span className="vs-card-body">
          <span className="vs-card-title">{card.title}</span>
          <span className="vs-card-meta">{card.meta}</span>
          {card.status !== 'ok' && tab !== 'scene' && <span className="vs-card-status" data-status={card.status}>{card.statusText}</span>}
        </span>
      </button>)}
      {!list.length && <p className="vs-empty">{info.empty}</p>}
      {tab !== 'scene' && (onNew
        ? <button type="button" className="vs-new" onClick={() => onNew(tab)}>+ {({ background: 'Ny bakgrund', table: 'Nytt bord', chair: 'Ny stol', dealer: 'Nytt dealerklipp' } as const)[tab]}</button>
        : newHref && <a className="vs-new" href={newHref}>+ {({ background: 'Ny bakgrund', table: 'Nytt bord', chair: 'Ny stol', dealer: 'Ny dealer' } as const)[tab]}</a>)}
    </div>
    </div>
  </aside>;
}
