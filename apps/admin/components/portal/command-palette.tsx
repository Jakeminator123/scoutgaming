'use client';

// ⌘K-paletten i portalens skal (portal-shell.tsx monterar den när anroparen ger `palette`): sidor, genvägar och det man
// letar efter, med en liten bild där en finns. cmdk ger tangentbordet (upp, ned, enter, esc); sökningen är
// palette-items.mjs paletteScore (tolerant mot å/ä/ö och ett skrivfel). Det som behöver läsas laddas först när paletten
// öppnas, en gång per sida, med anroparens befintliga GET-vägar. En rad navigerar eller kopierar en länk, inget annat.
// Ctrl/⌘+K öppnar och stänger, knappen i sidomenyn och knappen överst på telefonen öppnar.
import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { toast } from 'sonner';
import { ArrowRight, Building2, Clapperboard, Copy, CornerDownLeft, Image as ImageIcon, LayoutDashboard, LoaderCircle, Plus, Search, Settings, Spade, Upload, UserPlus,
  UserRound, UsersRound, type LucideIcon } from 'lucide-react';
import { PortalRoot } from './ui';
import { motion, useLiteMotion } from './motion';
import { paletteScore } from './palette-items.mjs';
import './command-palette.css';

export type PaletteItem = {
  id: string; label: string; hint?: string; keywords: string[];
  /** Ett ikonnamn ur ICONS (palette-items.mjs) eller en ikonkomponent (menyns). */
  icon?: string | React.ComponentType<{ size?: number; 'aria-hidden'?: 'true' }>;
  /** En liten bild (scenens eller dealerns); `portrait` är en lobbybild på ljus botten. */
  image?: string | null; portrait?: boolean;
  /** Öppet eller pausat spelbord: en prick före namnet. */
  state?: 'open' | 'paused';
  href?: string;
  /** Anroparens eget mål (Partnerportalens vy); `onNavigate` tar det. */
  target?: unknown;
  /** Länken som Skift+Enter eller kopieringsknappen kopierar. */
  copy?: string;
};
export type PaletteGroup = { id: string; heading: string; items: PaletteItem[] };
export type PortalPalette = {
  /** Sökrutans text och dialogens namn. */
  label: string;
  /** Knappens ord i sidomenyn ("Sök"). */
  button: string;
  groups: PaletteGroup[];
  /** Läses en gång, när paletten öppnas första gången; grupperna läggs efter `groups`. */
  load?: (signal: AbortSignal) => Promise<PaletteGroup[]>;
  /** Grupper som bara visas när man skriver något (långa listor som material). */
  searchOnly?: string[];
  /** Tar raden själv och svarar true (Partnerportalens vyer); annars öppnas `href`. */
  onNavigate?: (item: PaletteItem) => boolean;
  words: { empty: string; loading: string; failed: string; open: string; copy: string; close: string; copied: string; copyFailed: string };
};

const ICONS: Record<string, LucideIcon> = {
  overview: LayoutDashboard, 'layout-dashboard': LayoutDashboard, dealers: UserRound, user: UserRound, 'user-round': UserRound, 'user-plus': UserPlus,
  scenes: Clapperboard, clapperboard: Clapperboard, material: ImageIcon, image: ImageIcon, companies: Building2, building: Building2,
  accounts: UsersRound, 'users-round': UsersRound, users: UsersRound, system: Settings, spade: Spade, plus: Plus, upload: Upload,
};

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function Thumb({ item }: { item: PaletteItem }) {
  const [broken, setBroken] = React.useState(false);
  const Icon = typeof item.icon === 'string' ? ICONS[item.icon] : item.icon;
  if (item.image && !broken) return <span className={item.portrait ? 'cmd-thumb portrait' : 'cmd-thumb'} aria-hidden="true">
    <img src={item.image} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /></span>;
  return <span className="cmd-thumb icon" aria-hidden="true">{Icon ? <Icon size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}</span>;
}

async function copyText(text: string, words: PortalPalette['words']) {
  try { await navigator.clipboard.writeText(text); toast.success(words.copied, { description: text.length > 80 ? text.slice(0, 77) + '…' : text }); }
  catch { toast.error(words.copyFailed); }
}

export function CommandPalette({ palette }: { palette: PortalPalette }) {
  const container = React.useContext(PortalRoot) ?? undefined;
  const lite = useLiteMotion();
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [selected, setSelected] = React.useState('');
  const [loaded, setLoaded] = React.useState<{ state: 'idle' | 'loading' | 'ready' | 'failed'; groups: PaletteGroup[] }>({ state: 'idle', groups: [] });
  const [mac, setMac] = React.useState(false);
  const loadRef = React.useRef(palette.load);
  loadRef.current = palette.load;

  React.useEffect(() => { setMac(isMac()); }, []);
  React.useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); setOpen(value => !value); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // Läs först när paletten öppnas, en gång. Ett misslyckande försöks igen nästa gång den öppnas.
  React.useEffect(() => {
    const load = loadRef.current;
    if (!open || !load || loaded.state === 'loading' || loaded.state === 'ready') return;
    const controller = new AbortController();
    setLoaded(current => ({ ...current, state: 'loading' }));
    load(controller.signal).then(groups => setLoaded({ state: 'ready', groups }), () => { if (!controller.signal.aborted) setLoaded({ state: 'failed', groups: [] }); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  React.useEffect(() => { if (!open) { setSearch(''); if (loaded.state === 'loading') setLoaded({ state: 'idle', groups: [] }); } }, [open, loaded.state]);

  // Urvalet görs här och inte i cmdk: bästa träffen först i varje grupp och gruppen med bästa träffen först (paletteScore).
  const groups = React.useMemo(() => {
    const all = [...palette.groups, ...loaded.groups];
    if (!search.trim()) { const hidden = new Set(palette.searchOnly ?? []); return all.filter(group => group.items.length && !hidden.has(group.id)); }
    return all.map(group => {
      const scored = group.items.map((item, at) => ({ item, at, score: paletteScore(item.id, search, item.keywords) })).filter(row => row.score > 0)
        .sort((a, b) => b.score - a.score || a.at - b.at);
      return { group: { ...group, items: scored.map(row => row.item) }, best: scored[0]?.score ?? 0 };
    }).filter(row => row.best > 0).map((row, at) => ({ ...row, at })).sort((a, b) => b.best - a.best || a.at - b.at).map(row => row.group);
  }, [palette.groups, palette.searchOnly, loaded.groups, search]);
  // Ny sökning: den bästa träffen är markerad, så att Enter öppnar den.
  const first = groups[0]?.items[0]?.id ?? '';
  React.useEffect(() => { setSelected(first); }, [search, loaded.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = new Map(groups.flatMap(group => group.items.map(item => [item.id, item] as const)));

  const choose = (item: PaletteItem) => {
    setOpen(false);
    if (palette.onNavigate?.(item)) return;
    if (item.href) window.location.assign(item.href);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' || !event.shiftKey) return;
    const item = items.get(selected);
    if (!item?.copy) return;
    event.preventDefault();
    void copyText(item.copy, palette.words);
  };

  return <>
    <button type="button" className="find cmd-trigger" onClick={() => setOpen(true)} aria-keyshortcuts="Control+K Meta+K" aria-haspopup="dialog">
      <Search size={15} aria-hidden="true" /><span className="cmd-trigger-word">{palette.button}</span><kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
    <Command.Dialog open={open} onOpenChange={setOpen} label={palette.label} container={container} overlayClassName="dialog-overlay cmd-overlay" contentClassName="palette cmd-palette"
      shouldFilter={false} value={selected} onValueChange={setSelected} onKeyDown={onKeyDown} loop>
      <Dialog.Title className="sr-only">{palette.label}</Dialog.Title>
      <div className="cmd-search"><Search size={17} aria-hidden="true" />
        <Command.Input placeholder={palette.label} aria-label={palette.label} value={search} onValueChange={setSearch} />
        {loaded.state === 'loading' ? <LoaderCircle size={16} className="cmd-spin" aria-hidden="true" /> : null}
      </div>
      <Command.List>
        {loaded.state === 'failed' ? <p className="cmd-note" role="status">{palette.words.failed}</p> : null}
        {loaded.state === 'loading' ? <Command.Loading><span className="cmd-note">{palette.words.loading}</span></Command.Loading> : null}
        {loaded.state !== 'loading' && !groups.length ? <Command.Empty>{palette.words.empty}</Command.Empty> : null}
        {groups.map(group => <Command.Group key={group.id} heading={group.heading}>
          {group.items.map(item => <Command.Item key={item.id} value={item.id} onSelect={() => choose(item)} className="cmd-item">
            {selected === item.id ? lite ? <span className="cmd-hl" aria-hidden="true" />
              : <motion.span layoutId="cmd-hl" className="cmd-hl" aria-hidden="true" transition={{ type: 'spring', stiffness: 600, damping: 44, mass: 0.6 }} /> : null}
            <Thumb item={item} />
            <span className="cmd-text">
              <span className="cmd-label">{item.state ? <span className={`cmd-state ${item.state}`} aria-hidden="true" /> : null}{item.label}</span>
              {item.hint ? <span className="cmd-hint">{item.hint}</span> : null}
            </span>
            {item.copy ? <button type="button" className="cmd-copy" tabIndex={-1} title={palette.words.copy} aria-label={`${palette.words.copy}: ${item.label}`}
              onPointerDown={event => event.preventDefault()} onClick={event => { event.stopPropagation(); void copyText(item.copy!, palette.words); }}><Copy size={14} aria-hidden="true" /></button> : null}
            <CornerDownLeft size={14} className="cmd-enter" aria-hidden="true" />
          </Command.Item>)}
        </Command.Group>)}
      </Command.List>
      <div className="cmd-foot" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>↵</kbd> {palette.words.open}</span>
        {items.get(selected)?.copy ? <span><kbd>⇧</kbd><kbd>↵</kbd> {palette.words.copy}</span> : null}
        <span className="cmd-foot-end"><kbd>esc</kbd> {palette.words.close}</span>
      </div>
    </Command.Dialog>
  </>;
}
