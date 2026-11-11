// Musik i spelkonsolen (Jakob 7 november 2026): tio svaga, loopande spår med kasinokänsla som spelaren väljer bredvid
// Utseende. Musiken görs i webbläsaren (table-music.mjs, inga ljudfiler) och är spelarens eget val: den sparas i den här
// webbläsaren, startar aldrig utan ett tryck och rör varken dealerns ljud, spelet eller servern.
// Utseende (player-choices.mjs mountAppearanceChoices, med panelClass 'tc-popover') och Musik bildar en grupp: två
// ikonknappar längst till höger i konsolen på datorn, där båda öppnas som en panel ovanför konsolen (table-console.css),
// så den blir aldrig högre när en av dem öppnas, och två rader i menyn Mer på telefon (shared-room-view.mjs placeSettings).
import { DEFAULT_MUSIC_VOLUME, MUSIC_TRACKS, createTableMusic, isMusicTrack } from './table-music.mjs';

export const MUSIC_STORAGE_KEY = 'croupier.table-music';
const OFF = Object.freeze({ id: '', label: 'Av', about: 'Ingen musik' });

/** The default track when the player turns music on without having chosen one. */
export const FIRST_MUSIC_TRACK = 'lounge';
/** The stored choice: a known track or none, the last track played (for the on/off button) and a volume 0..1. */
export function parseMusicChoice(raw) {
  let value = null;
  if (typeof raw === 'string' && raw.length <= 400) { try { value = JSON.parse(raw); } catch { value = null; } }
  const volume = Number.isFinite(value?.volume) ? Math.min(1, Math.max(0, value.volume)) : DEFAULT_MUSIC_VOLUME;
  const track = isMusicTrack(value?.track) ? value.track : null;
  return { track, last: track ?? (isMusicTrack(value?.last) ? value.last : null), volume };
}
function readChoice(storage) { try { return parseMusicChoice(storage?.getItem?.(MUSIC_STORAGE_KEY) ?? null); } catch { return parseMusicChoice(null); } }
function writeChoice(storage, choice) {
  try { storage?.setItem?.(MUSIC_STORAGE_KEY, JSON.stringify({ track: choice.track, last: choice.last ?? null, volume: Math.round(choice.volume * 100) / 100 })); }
  catch { /* A private window keeps the choice for this visit only. */ }
}

// One player per page: a republished package mounts the console anew while the music plays on.
let shared = null;
export function sharedTableMusic(create = createTableMusic) { return shared ??= create(); }

function trackButton(document, track, pressed, onChoose) {
  const button = document.createElement('button'); button.type = 'button'; button.dataset.track = track.id;
  button.setAttribute('aria-pressed', String(pressed));
  button.setAttribute('aria-label', track.id ? `${track.label}: ${track.about}` : 'Ingen musik');
  const name = document.createElement('span'); name.className = 'tc-music-track-name'; name.textContent = track.label;
  const about = document.createElement('span'); about.className = 'tc-music-track-about'; about.textContent = track.about;
  const bars = document.createElement('span'); bars.className = 'tc-music-bars'; bars.setAttribute('aria-hidden', 'true');
  bars.append(...[0, 1, 2].map(() => document.createElement('i')));
  button.append(name, about, bars); button.addEventListener('click', () => onChoose(track.id)); return button;
}

// The on/off button's icon: a note, a slash while the music is off and three bars that move while it plays.
const NOTE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M9 18.5a2.5 2.5 0 1 1-2.5-2.5c.5 0 1 .1 1.5.4V5.6l11-2.4v12.3a2.5 2.5 0 1 1-2.5-2.5c.5 0 1 .1 1.5.4V7.4l-9 2v9.1Z" fill="currentColor"/></svg>';
function toggleButton(document) {
  const button = document.createElement('button'); button.type = 'button'; button.id = 'table-music-toggle';
  button.className = 'shared-room-button tc-music-toggle'; button.setAttribute('aria-label', 'Musik');
  const icon = document.createElement('span'); icon.className = 'tc-music-toggle-note'; icon.innerHTML = NOTE;
  const bars = document.createElement('span'); bars.className = 'tc-music-bars'; bars.setAttribute('aria-hidden', 'true');
  bars.append(...[0, 1, 2].map(() => document.createElement('i')));
  button.append(icon, bars); return button;
}

/**
 * Mounts Musik: the settings group in the bottom controls (Utseende, when the table has one, and the Musik panel with
 * the ten loops and the volume) and an on/off button in the top bar beside the chat, which shows in every phase. The
 * button starts the last loop played (the first one before any choice) and stops it. `storage` keeps the player's
 * track and volume; `music` is the page's player (sharedTableMusic). Returns a function that removes both and their
 * listeners; the music itself plays on until the player turns it off or leaves the page.
 */
export function mountConsoleSettings(document, { storage = null, music = null, tracks = MUSIC_TRACKS } = {}) {
  const hud = document.getElementById?.('hud-bottom');
  if (!hud || !music) return () => {};
  const cleanups = [];
  const on = (target, type, handler, options) => { target?.addEventListener?.(type, handler, options); cleanups.push(() => target?.removeEventListener?.(type, handler, options)); };
  const group = document.createElement('div'); group.className = 'tc-settings';
  const appearance = [...(hud.children ?? [])].find(node => node.classList?.contains('appearance-controls'));
  // In the console both are icons, so each summary also carries its word as a tooltip.
  if (appearance) { const word = [...(appearance.children ?? [])].find(node => node.tagName === 'SUMMARY'); if (word && !word.title) word.title = 'Utseende'; group.append(appearance); }

  const choice = readChoice(storage);
  music.setVolume(choice.volume);
  const details = document.createElement('details'); details.id = 'table-music'; details.className = 'appearance-controls tc-music';
  const summary = document.createElement('summary'); summary.setAttribute('aria-label', 'Musik');
  const word = document.createElement('span'); word.textContent = 'Musik';
  const now = document.createElement('span'); now.className = 'tc-music-now'; summary.append(word, now);
  const panel = document.createElement('div'); panel.className = 'tc-popover';
  const row = document.createElement('div'); row.className = 'choice-row tc-music-tracks'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Musik');
  const label = document.createElement('span'); label.className = 'choice-label'; label.textContent = 'Musik'; row.append(label);
  const buttons = [OFF, ...tracks].map(track => trackButton(document, track, false, choose));
  row.append(...buttons);
  const volumeRow = document.createElement('label'); volumeRow.className = 'choice-row tc-music-volume';
  const volumeWord = document.createElement('span'); volumeWord.textContent = 'Volym';
  const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.step = '5';
  volume.value = String(Math.round(choice.volume * 100)); volume.setAttribute('aria-label', 'Musikens volym');
  volumeRow.append(volumeWord, volume);
  const note = document.createElement('p'); note.className = 'tc-music-note'; note.textContent = 'Musiken spelas svagt och sparas i den här webbläsaren.';
  panel.append(row, volumeRow, note); details.append(summary, panel); group.append(details);
  hud.append(group);
  // The top bar's on/off button stands just before the chat (shared-room-view.mjs puts the bar's controls there).
  const bar = document.getElementById?.('shared-room-controls'), toggle = bar ? toggleButton(document) : null;
  if (toggle) { const chat = [...(bar.children ?? [])].find(node => node.classList?.contains('room-chat'));
    if (chat && typeof bar.insertBefore === 'function') bar.insertBefore(toggle, chat); else bar.append(toggle);
    on(toggle, 'click', () => choose(music.current ? '' : last ?? tracks[0]?.id ?? FIRST_MUSIC_TRACK)); }

  // Only the track that plays is pressed, and the summary and the button name it; a stored track that waits for a tap
  // shows as Av until it starts.
  let wanted = choice.track, last = choice.last;
  function paint() {
    const current = music.current ?? '';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.track === current));
    now.textContent = tracks.find(track => track.id === current)?.label ?? 'Av';
    summary.setAttribute('aria-label', `Musik: ${now.textContent}`); summary.title = `Musik: ${now.textContent}`;
    if (toggle) { toggle.setAttribute('aria-pressed', String(Boolean(current)));
      toggle.title = current ? `Musik: ${now.textContent}. Stäng av musiken.` : 'Slå på musiken'; }
  }
  const save = () => writeChoice(storage, { track: wanted, last, volume: Number(volume.value) / 100 });
  function choose(id) {
    wanted = id || null; if (id) last = id;
    if (id) music.play(id); else music.stop();
    save(); paint();
  }
  on(volume, 'input', () => { music.setVolume(Number(volume.value) / 100); save(); });
  // A stored track starts with the player's first tap or key on the page: a browser plays sound only after one. A tap
  // on the on/off button or a track decides itself, so the first tap never starts the music only for the button to stop it.
  if (wanted && music.current !== wanted) {
    const start = event => { if (toggle?.contains?.(event?.target) || row.contains?.(event?.target)) return; if (wanted && music.current !== wanted) music.play(wanted); paint(); for (const type of ['click', 'keydown']) document.removeEventListener?.(type, start, true); };
    for (const type of ['click', 'keydown']) on(document, type, start, true);
  }
  // A hidden tab is silent; the music comes back with the tab.
  on(document, 'visibilitychange', () => { if (document.hidden) music.pause(); else music.resume(); });
  // One panel at a time; Escape and a press outside the group close it.
  const panels = () => [...group.children].filter(node => node.tagName === 'DETAILS');
  on(group, 'toggle', event => { if (event.target?.open) for (const other of panels()) if (other !== event.target) other.open = false; }, true);
  on(document, 'keydown', event => {
    const open = panels().find(node => node.open);
    if (event.key !== 'Escape' || event.defaultPrevented || !open) return;
    event.preventDefault(); open.open = false; open.querySelector?.('summary')?.focus?.();
  });
  on(document, 'pointerdown', event => { if (!group.contains?.(event.target)) for (const node of panels()) node.open = false; }, true);
  paint();
  return () => { for (const cleanup of cleanups.splice(0)) cleanup(); group.remove(); toggle?.remove(); };
}
