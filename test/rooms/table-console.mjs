// Spelkonsolen (Jakob 7 Nov 2026): the company's panel theme and chip look on <html>, and the player's Musik beside
// Utseende. Visual choices only: nothing here reads or writes money, seats or the server. The layout of the console in
// real Chrome is proven by the shared table's browser layout tests, which load the same stylesheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIP_SKIN_IDS, CONSOLE_THEME_IDS, DEFAULT_CHIP_SKIN, DEFAULT_CONSOLE_THEME, TABLE_LOOK_BRANDING_FIELDS, isTableLookValue, resolveTableLook }
  from '../../packages/presentation/contracts/table-look.mjs';
import { presentationPublicSource } from '../../packages/presentation/public-modules.mjs';
import { applyTableLook, documentBranding } from '../../services/game/public/table-look-client.mjs';
import { FIRST_MUSIC_TRACK, MUSIC_STORAGE_KEY, mountConsoleSettings, parseMusicChoice } from '../../services/game/public/table-music-choices.mjs';
import { DEFAULT_MUSIC_VOLUME, MUSIC_TRACKS } from '../../services/game/public/table-music.mjs';

class Element extends EventTarget {
  constructor(tag = 'div') { super(); this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attributes = {}; this.parentNode = null; this.className = ''; this._text = ''; this.open = false;
    this.classList = { contains: name => this.className.split(/\s+/).includes(name) }; }
  set textContent(value) { this._text = String(value); this.children = []; } get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  setAttribute(name, value) { this.attributes[name] = String(value); } getAttribute(name) { return this.attributes[name] ?? null; }
  append(...nodes) { for (const node of nodes) { if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(child => child !== node); node.parentNode = this; this.children.push(node); } }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); this.parentNode = null; }
  contains(node) { for (let at = node; at; at = at.parentNode) if (at === this) return true; return false; }
  querySelector(selector) { return this.all().find(node => node.tagName === selector.toUpperCase()) ?? null; }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
  insertBefore(node, before) { this.append(node); this.children = this.children.filter(child => child !== node); this.children.splice(this.children.indexOf(before), 0, node); }
  set innerHTML(value) { this._html = String(value); }
  click() { this.dispatchEvent(new Event('click')); }
}
function page({ appearance = false, bar = false } = {}) {
  const hud = new Element('footer'); hud.id = 'hud-bottom';
  const controls = new Element(); controls.id = 'shared-room-controls';
  if (bar) { const sound = new Element('button'); sound.id = 'sound-btn'; const chat = new Element(); chat.className = 'room-chat room-chat-docked'; controls.append(sound, chat); }
  // Utseende as mountAppearanceChoices builds it with panelClass 'tc-popover' (test/access/player-choices.mjs).
  if (appearance) { const details = new Element('details'); details.className = 'appearance-controls'; const summary = new Element('summary'); summary.textContent = 'Utseende';
    const panel = new Element(); panel.className = 'tc-popover'; const row = new Element(); row.className = 'choice-row'; panel.append(row); details.append(summary, panel); hud.append(details); }
  const document = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset: {} },
    getElementById: id => id === 'hud-bottom' ? hud : bar && id === 'shared-room-controls' ? controls : null, createElement: tag => new Element(tag) });
  return { document, hud, controls };
}
function player() {
  const calls = []; let current = null;
  return { calls, play(id) { calls.push(['play', id]); current = id; return true; }, stop() { calls.push(['stop']); current = null; },
    setVolume(value) { calls.push(['volume', value]); }, pause() { calls.push(['pause']); }, resume() { calls.push(['resume']); }, get current() { return current; } };
}
function store(initial = {}) { const map = new Map(Object.entries(initial)); return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)) }; }
const trackButtons = hud => hud.all().filter(node => node.tagName === 'BUTTON' && 'track' in node.dataset);

test('the table look: five themes and five chip looks, the defaults for anything else, served to the browser', () => {
  assert.equal(CONSOLE_THEME_IDS.length, 5); assert.equal(CHIP_SKIN_IDS.length, 5);
  assert.deepEqual(TABLE_LOOK_BRANDING_FIELDS, ['console', 'chips']);
  assert.deepEqual(resolveTableLook({ console: 'noir', chips: 'lyx' }), { console: 'noir', chips: 'lyx' });
  for (const branding of [null, {}, { console: 'Noir', chips: 'gold' }, { console: ['noir'], chips: 1 }])
    assert.deepEqual(resolveTableLook(branding), { console: DEFAULT_CONSOLE_THEME, chips: DEFAULT_CHIP_SKIN });
  assert.equal(isTableLookValue('console', 'midnatt'), true); assert.equal(isTableLookValue('chips', 'midnatt'), false); assert.equal(isTableLookValue('color', 'noir'), false);
  assert.equal(presentationPublicSource('/packages/presentation/contracts/table-look.mjs'), 'packages/presentation/contracts/table-look.mjs');
});

test('the page paints the company look on <html> and gives the previous one back', () => {
  const { document } = page(); const dataset = document.documentElement.dataset;
  dataset.gameBranding = JSON.stringify({ console: 'smaragd', chips: 'kasino', color: '#123456' });
  const restore = applyTableLook(document, documentBranding(document));
  assert.equal(dataset.consoleTheme, 'smaragd'); assert.equal(dataset.chipSkin, 'kasino');
  const again = applyTableLook(document, { console: 'unknown' });
  assert.equal(dataset.consoleTheme, 'scout'); assert.equal(dataset.chipSkin, 'klassisk');
  again(); assert.equal(dataset.consoleTheme, 'smaragd'); restore();
  assert.equal('consoleTheme' in dataset, false); assert.equal('chipSkin' in dataset, false);
  dataset.gameBranding = '{not json'; assert.equal(documentBranding(document), null);
  assert.doesNotThrow(() => applyTableLook({}, {})('ignored'));
});

test('Musik: ten tracks beside Utseende, a choice plays at once and is kept with its volume in this browser', () => {
  assert.equal(MUSIC_TRACKS.length, 10);
  const { document, hud } = page({ appearance: true }), music = player(), storage = store();
  const close = mountConsoleSettings(document, { storage, music });
  const group = hud.children.find(node => node.className === 'tc-settings');
  assert.ok(group, 'one settings group in the bottom controls');
  const [utseende, musik] = group.children;
  assert.equal(utseende.className, 'appearance-controls', 'Utseende moved into the group');
  assert.deepEqual(utseende.children.map(node => node.tagName === 'SUMMARY' ? 'summary' : node.className), ['summary', 'tc-popover'], 'its panel is left as it was');
  assert.equal(musik.id, 'table-music');
  const buttons = trackButtons(hud);
  assert.deepEqual(buttons.map(node => node.dataset.track), ['', ...MUSIC_TRACKS.map(track => track.id)]);
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true', 'Av is the default');
  assert.deepEqual(music.calls, [['volume', DEFAULT_MUSIC_VOLUME]]);
  buttons.find(node => node.dataset.track === 'bossa').click();
  assert.deepEqual(music.calls.at(-1), ['play', 'bossa']);
  assert.equal(buttons.find(node => node.dataset.track === 'bossa').getAttribute('aria-pressed'), 'true');
  assert.equal(musik.querySelector('summary').getAttribute('aria-label'), 'Musik: Bossa');
  assert.deepEqual(JSON.parse(storage.map.get(MUSIC_STORAGE_KEY)), { track: 'bossa', last: 'bossa', volume: DEFAULT_MUSIC_VOLUME });
  buttons[0].click();
  assert.deepEqual(music.calls.at(-1), ['stop']); assert.equal(JSON.parse(storage.map.get(MUSIC_STORAGE_KEY)).track, null);
  document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); assert.deepEqual(music.calls.at(-1), ['pause'], 'a hidden tab is silent');
  document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); assert.deepEqual(music.calls.at(-1), ['resume']);
  close();
  assert.equal(hud.children.includes(group), false, 'closing removes the group');
  const count = music.calls.length; document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(music.calls.length, count, 'and its listeners');
});

// A tap as the browser delivers it: the document's capture listeners first, then the control itself.
function tap(document, node) {
  const event = new Event('click'); Object.defineProperty(event, 'target', { value: node }); document.dispatchEvent(event); node.click();
}

test('Musik: a stored track waits for the first tap on the page, since a browser plays nothing before one', () => {
  const { document, hud, controls } = page({ bar: true }), music = player(), storage = store({ [MUSIC_STORAGE_KEY]: JSON.stringify({ track: 'salong', volume: .3 }) });
  mountConsoleSettings(document, { storage, music });
  assert.deepEqual(music.calls, [['volume', .3]], 'nothing plays on its own');
  const toggle = controls.children.find(node => node.id === 'table-music-toggle'), summary = hud.all().find(node => node.tagName === 'SUMMARY');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false', 'the button is not on before anything plays');
  assert.equal(summary.getAttribute('aria-label'), 'Musik: Av');
  assert.equal(trackButtons(hud)[0].getAttribute('aria-pressed'), 'true', 'the panel shows Av until the loop starts');
  document.dispatchEvent(new Event('click'));
  assert.deepEqual(music.calls.at(-1), ['play', 'salong']);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true'); assert.equal(summary.getAttribute('aria-label'), 'Musik: Salong');
  document.dispatchEvent(new Event('click'));
  assert.equal(music.calls.filter(([kind]) => kind === 'play').length, 1, 'once');
});

test('Musik: the first tap on the on/off button with a stored track starts it rather than stopping it', () => {
  // Another stored last loop changes nothing: a stored track is also the last one (parseMusicChoice).
  const { document, controls } = page({ bar: true }), music = player(), storage = store({ [MUSIC_STORAGE_KEY]: JSON.stringify({ track: 'salong', last: 'disco', volume: .3 }) });
  mountConsoleSettings(document, { storage, music });
  const toggle = controls.children.find(node => node.id === 'table-music-toggle');
  tap(document, toggle);
  assert.equal(music.current, 'salong', 'the first tap turns the music on');
  assert.deepEqual(music.calls.slice(1), [['play', 'salong']], 'once, with nothing stopped');
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  tap(document, toggle);
  assert.equal(music.current, null, 'the next tap turns it off'); assert.equal(toggle.getAttribute('aria-pressed'), 'false');
});

test('Musik: an unknown or broken stored choice is no track at the default volume; storage that throws is ignored', () => {
  assert.deepEqual(parseMusicChoice(null), { track: null, last: null, volume: DEFAULT_MUSIC_VOLUME });
  assert.deepEqual(parseMusicChoice('{"track":"disco","last":"disco","volume":7}'), { track: null, last: null, volume: 1 });
  assert.deepEqual(parseMusicChoice('{"track":"lounge","volume":-1}'), { track: 'lounge', last: 'lounge', volume: 0 });
  assert.deepEqual(parseMusicChoice('{"track":null,"last":"swing"}'), { track: null, last: 'swing', volume: DEFAULT_MUSIC_VOLUME });
  assert.deepEqual(parseMusicChoice('x'.repeat(500)), { track: null, last: null, volume: DEFAULT_MUSIC_VOLUME });
  const { document } = page(), music = player();
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.doesNotThrow(() => mountConsoleSettings(document, { storage: broken, music }));
  assert.equal(mountConsoleSettings({ getElementById: () => null }, { music })(), undefined, 'no bottom controls, no group');
});

test('Musik on/off in the top bar beside the chat: the last loop comes back, the first one before any choice', () => {
  const { document, hud, controls } = page({ bar: true }), music = player(), storage = store();
  const close = mountConsoleSettings(document, { storage, music });
  const toggle = controls.children.find(node => node.id === 'table-music-toggle');
  assert.ok(toggle, 'the button is in the top bar');
  assert.deepEqual(controls.children.map(node => node.id || node.className), ['sound-btn', 'table-music-toggle', 'room-chat room-chat-docked'], 'just before the chat');
  assert.equal(toggle.getAttribute('aria-label'), 'Musik'); assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  toggle.click();
  assert.deepEqual(music.calls.at(-1), ['play', FIRST_MUSIC_TRACK]); assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  trackButtons(hud).find(node => node.dataset.track === 'swing').click();
  toggle.click();
  assert.deepEqual(music.calls.at(-1), ['stop']); assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.equal(trackButtons(hud)[0].getAttribute('aria-pressed'), 'true', 'the panel shows Av too');
  assert.deepEqual(JSON.parse(storage.map.get(MUSIC_STORAGE_KEY)), { track: null, last: 'swing', volume: DEFAULT_MUSIC_VOLUME });
  toggle.click();
  assert.deepEqual(music.calls.at(-1), ['play', 'swing'], 'the last loop played comes back');
  close();
  assert.equal(controls.children.includes(toggle), false, 'closing removes the button');
});
