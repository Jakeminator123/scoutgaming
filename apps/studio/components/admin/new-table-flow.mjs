import { createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import { dealerChoices, defaultLanguage, laneChoices, newLaneText, QUICK_CREATE_NO_DEALER, QUICK_CREATE_STEPS, quickCreateDefaults, roomName, runQuickCreate } from '../../client/admin/lib/room-quick-create.mjs';
import { roomLimitProfiles } from '../../lib/rooms/room-limit-profiles.mjs';
import { companyPageHref, portalTableHref } from './admin-companies.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { sceneName } from './company-pages.mjs';
import { plainText } from './company-rules.mjs';
import { publishWords } from './table-publish.mjs';

// Nytt spelbord på bolagets sida. Gamla Admins kedja utan ändring (room-quick-create.mjs): spelbordet binds till en
// äldre scen, skapas öppet och publiceras i samma steg. Här finns dialogens läge och kedjans texter med sidans ord.
// Efter ett stopp är scenen klar: valen låses och ett nytt försök kör bara om det som återstår.
const STOPPED = 'Åtgärden kunde inte bekräftas. Läs in igen.';
const GAMES = Object.freeze({ blackjack: 'Blackjack', roulette: 'Roulette' });
const PHRASES = [
  [/ \(version \d+\)/, ''],
  [/Spelbord, tilldelning och spelinställningar/, 'Spelbord och spelinställningar'],
  [/Öppna tilldelningen/, 'Öppna Dealers och scener'],
  [/Öppna bolagets journal/, 'Öppna Inställningar'],
  [/Välj standardmaterialval/, 'Öppna Inställningar'],
  [/Mobile Phone Lane/, 'Standardscen'],
  [/Layer Preview Lane/, 'Lagerscen'],
];

/** Kedjans texter med sidans ord. Provet går igenom varje känd text. */
export const tableWords = text => publishWords(PHRASES.reduce((value, [from, to]) => value.replace(from, to), String(text ?? '')));
export const TABLE_STEPS = Object.freeze(QUICK_CREATE_STEPS.map(([id, label]) => [id, tableWords(label)]));
export const NO_DEALER_TEXT = tableWords(QUICK_CREATE_NO_DEALER);
export const LIMIT_OPTIONS = Object.freeze(roomLimitProfiles().map(row => [row.id, row.label]));

/** Var ett hinder åtgärdas: bolagets egna sidor här, övrigt finns än så länge bara i gamla Admin. */
function stopLink({ href, label }, { id }) {
  if (!href) return null;
  const text = tableWords(label);
  if (/^\/admin\/companies\/[^?]+\?flik=versioner$/.test(href)) return { href: companyPageHref(id, 'urval'), label: text };
  if (/^\/admin\/companies(?:$|\/[^?]+\?flik=)/.test(href)) return { href: companyPageHref(id, 'settings'), label: text };
  return { href, label: href.startsWith(ADMIN_BASE) ? text : `${text} i gamla Admin` };
}

/** Ett stopp som en mening och en väg vidare. */
export const tableStop = (result, company) => ({ text: plainText(tableWords(result.text), STOPPED), link: stopLink(result, company), action: result.action ?? null, actionLabel: result.action ? tableWords(result.label) : '' });

/** Dialogens läge för ett spelbord. */
export function createNewTable({ company, fetchImpl = (input, init) => fetch(input, init), studio = createStudioClient({ fetchImpl }), rooms, newKey }) {
  let state = Object.freeze({ open: false, loading: false, loadError: '', workspace: null, dealers: [], choice: null, steps: {}, result: null, busy: false, changed: false, started: false, uncertain: false });
  let memo = {}, chain = null, reading = null;
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const operatorId = company.id;
  const defaults = workspace => quickCreateDefaults({ catalog: workspace.catalog, project: workspace.project, inventory: workspace.inventory, operatorId });

  async function load() {
    reading?.abort();
    const mine = reading = new AbortController();
    set({ loading: true, loadError: '', workspace: null, result: null });
    try {
      const workspace = await studio.load(mine.signal);
      if (mine !== reading) return;
      const dealers = dealerChoices(workspace.project, workspace.inventory);
      // Påbörjad kedja: valen står kvar, scenen finns redan.
      if (memo.laneId || memo.uncertain) { set({ loading: false, workspace, dealers }); return; }
      memo = {};
      const language = await defaultLanguage({ catalog: workspace.catalog, operatorId }, { fetchImpl, signal: mine.signal });
      if (mine === reading) set({ loading: false, workspace, dealers, choice: { ...defaults(workspace), language } });
    } catch (cause) {
      if (mine === reading && !mine.signal.aborted) set({ loading: false, loadError: [401, 403].includes(cause?.statusCode) ? 'Inloggningen saknas eller har gått ut. Logga in igen.' : 'Uppgifterna kunde inte läsas. Läs in igen.' });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    open() { memo = {}; set({ open: true, steps: {}, result: null, choice: null, changed: false, started: false, uncertain: false }); return load(); },
    /** Stänger, eller stoppar kedjan först så att dialogen visar var den stannade. */
    close() { if (state.busy) { chain?.abort(); return; } reading?.abort(); set({ open: false, loading: false }); },
    reload: load,
    stop() { chain?.abort(); reading?.abort(); },
    change(patch) {
      const { workspace, choice, dealers, busy, result, started, uncertain } = state;
      if (!workspace || !choice || busy || result?.ok) return;
      const picks = ['dealerId', 'laneId', 'name', 'game'].some(key => patch[key] !== undefined);
      if (picks ? started || uncertain : uncertain) return;
      const next = { ...choice, ...patch };
      if (patch.game === 'blackjack') Object.assign(next, defaults(workspace), { language: choice.language, limitPreset: choice.limitPreset });
      if (next.game === 'roulette') delete next.standardAppearance;
      const refs = { catalog: workspace.catalog, operatorId };
      if (patch.dealerId !== undefined) next.laneId = laneChoices({ ...refs, project: workspace.project, dealerId: next.dealerId })[0]?.id ?? '';
      if (patch.dealerId !== undefined || patch.game !== undefined) next.name = roomName({ ...refs, dealerId: next.dealerId, dealerLabel: dealers.find(row => row.id === next.dealerId)?.label ?? next.dealerId, game: next.game });
      set({ result: null, choice: next });
    },
    async start() {
      const { open, workspace, choice, busy } = state;
      if (!open || !workspace || !choice || busy || chain) return;
      const controller = chain = new AbortController();
      set({ busy: true, result: null });
      let result;
      try {
        result = await runQuickCreate({ ...choice, name: choice.name.trim() }, { operator: company, memo, signal: controller.signal, fetchImpl, studio, ...(rooms ? { rooms } : {}), ...(newKey ? { newKey } : {}),
          onStep: (id, status, text) => set({ steps: { ...state.steps, [id]: { status, text: tableWords(text) } } }) });
      } catch { result = { ok: false, step: 'spelbord', text: STOPPED, action: 'reload', label: 'Läs in igen' }; }
      chain = null;
      set({ busy: false, result, changed: state.changed || result.ok || Boolean(memo.room), started: Boolean(memo.laneId), uncertain: Boolean(memo.uncertain) });
    },
  };
}

/** Det dialogen visar för det aktuella valet. */
export function tableView(state, company) {
  const { workspace, choice, dealers, result, started, busy } = state;
  const lanes = workspace && choice ? laneChoices({ catalog: workspace.catalog, project: workspace.project, operatorId: company.id, dealerId: choice.dealerId }).map(row => ({ id: row.id, label: sceneName(row.label, row.id) })) : [];
  const dealerLabel = id => dealers.find(row => row.id === id)?.label ?? id;
  const sceneLabel = choice ? (started ? 'scenen från förra försöket' : lanes.find(row => row.id === choice.laneId)?.label ?? 'ny scen utan vald bakgrund') : '';
  const ready = Boolean(workspace && choice), finished = Boolean(result?.ok);
  return { ready, finished, lanes, sceneLabel, dealerLabel, stop: result && !result.ok ? tableStop(result, company) : null,
    summary: choice ? [GAMES[choice.game] ?? 'Spel', dealerLabel(choice.dealerId) || 'ingen dealer', sceneLabel, choice.language === 'sv' ? 'svenska' : 'engelska',
      LIMIT_OPTIONS.find(([id]) => id === choice.limitPreset)?.[1] ?? choice.limitPreset].join(' · ') : '',
    newScene: choice?.dealerId && !choice.laneId && !started ? tableWords(newLaneText(dealerLabel(choice.dealerId))) : '',
    canStart: ready && !busy && Boolean(choice.dealerId) && Boolean(choice.name.trim()),
    tableHref: finished ? portalTableHref(company.slug, result.room.id) : '' };
}
