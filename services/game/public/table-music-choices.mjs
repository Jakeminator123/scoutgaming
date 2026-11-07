// Musik i spelkonsolen (Jakob 7 november 2026): tio svaga, loopande spår med kasinokänsla som spelaren väljer bredvid
// Utseende. Musiken görs i webbläsaren (table-music.mjs, inga ljudfiler) och är spelarens eget val: den sparas i den här
// webbläsaren, startar aldrig utan ett tryck och rör varken dealerns ljud, spelet eller servern.
// Utseende (player-choices.mjs mountAppearanceChoices) och Musik bildar en grupp i bottenfältet; båda öppnas som en
// panel ovanför konsolen (table-console.css), så fältet blir aldrig högre när en av dem öppnas.
import { DEFAULT_MUSIC_VOLUME, MUSIC_TRACKS, createTableMusic, isMusicTrack } from './table-music.mjs';

export const MUSIC_STORAGE_KEY = 'croupier.table-music';
const OFF = Object.freeze({ id: '', label: 'Av', about: 'Ingen musik' });

/** The stored choice: a known track or none, and a volume 0..1 (the default when missing or unreadable). */
export function parseMusicChoice(raw) {
  let value = null;
  if (typeof raw === 'string' && raw.length <= 400) { try { value = JSON.parse(raw); } catch { value = null; } }
  const volume = Number.isFinite(value?.volume) ? Math.min(1, Math.max(0, value.volume)) : DEFAULT_MUSIC_VOLUME;
  return { track: isMusicTrack(value?.track) ? value.track : null, volume };
}
function readChoice(storage) { try { return parseMusicChoice(storage?.getItem?.(MUSIC_STORAGE_KEY) ?? null); } catch { return parseMusicChoice(null); } }
function writeChoice(storage, choice) {
  try { storage?.setItem?.(MUSIC_STORAGE_KEY, JSON.stringify({ track: choice.track, volume: Math.round(choice.volume * 100) / 100 })); }
  catch { /* A private window keeps the choice for this visit only. */ }
}

// One player per page: a republished package mounts the console anew while the music plays on.
let shared = null;
export function sharedTableMusic(create = createTableMusic) { return shared ??= create(); }

// Utseende's rows move into one panel element, so the disclosure opens above the console like Musik.
function panelOf(document, details) {
  const existing = [...details.children].find(node => node.classList?.contains('tc-popover'));
  if (existing) return existing;
  const panel = document.createElement('div'); panel.className = 'tc-popover';
  panel.append(...[...details.children].filter(node => node.tagName !== 'SUMMARY'));
  details.append(panel); return panel;
}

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

/**
 * Mounts the settings group in the bottom controls: Utseende (when the table has one) and Musik. `storage` keeps the
 * player's track and volume; `music` is the page's player (sharedTableMusic). Returns a function that removes the group
 * and its listeners; the music itself plays on until the player turns it off or leaves the page.
 */
export function mountConsoleSettings(document, { storage = null, music = null, tracks = MUSIC_TRACKS } = {}) {
  const hud = document.getElementById?.('hud-bottom');
  if (!hud || !music) return () => {};
  const view = document.defaultView, cleanups = [];
  const on = (target, type, handler, options) => { target?.addEventListener?.(type, handler, options); cleanups.push(() => target?.removeEventListener?.(type, handler, options)); };
  const group = document.createElement('div'); group.className = 'tc-settings';
  const appearance = [...(hud.children ?? [])].find(node => node.classList?.contains('appearance-controls'));
  if (appearance) { panelOf(document, appearance); group.append(appearance); }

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

  // The playing track (or the stored one that waits for a tap) is pressed; the summary names it.
  let wanted = choice.track;
  function paint() {
    const current = music.current ?? wanted ?? '';
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.track === current));
    now.textContent = tracks.find(track => track.id === current)?.label ?? 'Av';
    summary.setAttribute('aria-label', `Musik: ${now.textContent}`);
  }
  function choose(id) {
    wanted = id || null;
    if (id) music.play(id); else music.stop();
    writeChoice(storage, { track: wanted, volume: Number(volume.value) / 100 });
    paint();
  }
  on(volume, 'input', () => { const value = Number(volume.value) / 100; music.setVolume(value); writeChoice(storage, { track: wanted, volume: value }); });
  // A stored track starts with the player's first tap or key on the page: a browser plays sound only after one.
  if (wanted && music.current !== wanted) {
    const start = () => { if (wanted && music.current !== wanted) music.play(wanted); paint(); for (const type of ['click', 'keydown']) document.removeEventListener?.(type, start, true); };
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
  void view;
  return () => { for (const cleanup of cleanups.splice(0)) cleanup(); group.remove(); };
}
