import { defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { laneWithTableStandard, usesTableStandard } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import { dealerCoverage } from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import { defaultLanguage, newLaneId, roomName, runQuickCreate } from '../../client/admin/lib/room-quick-create.mjs';
import { labUrl } from '../../lib/lab-url.mjs';
import { ROOM_GAME_DEFAULTS } from '../../lib/rooms/room-game-config-client.mjs';
import { companyHref } from './admin-companies.mjs';
import { byName, isImage, layerAssetImage } from './admin-list-view.mjs';
import { tableStop, tableWords } from './new-table-flow.mjs';

// Sätt vid bord på dealerns sida: bolag och bakgrund ger en Standard 4-scen, och Nytt spelbords kedja
// (room-quick-create.mjs) gör spelbordet, bolagets urval, spelinställningarna och publiceringen i ett steg på servern.
export const DEALER_TABLE_STEPS = Object.freeze([['scen', 'Scen med standardbordet'], ['spelbord', 'Spelbord och publicering']]);

/** Bakgrunderna som passar Standard 4, utan märkningen inom parentes i materialets namn. */
export const standardBackgrounds = project => (project.layerAssets ?? []).filter(row => row.role === 'background' && isImage(row) && row.width === 1920 && row.height === 1080)
  .map(row => ({ id: row.id, name: row.label.replace(/\s*\([^)]*\)\s*$/, '') || row.label, image: layerAssetImage(row.id) })).sort(byName);

/** Det som stoppar innan något har gjorts, som en mening. Servern prövar materialet igen när spelbordet skapas. */
export function dealerTableHinder({ complete, standard, companies, backgrounds }) {
  if (!complete) return 'Dealern saknar klipp. Fyll klippkartan innan dealern sätts vid ett bord.';
  if (!standard) return 'Dealern har inget standardbord, eftersom den saknar filmbank.';
  if (standard.status === 'table-missing') return 'Standardbordet finns inte i materialet.';
  if (standard.status !== 'ready' || standard.placement?.method !== 'uppmätt') return 'Standardbordet är inte uppmätt för dealern.';
  if (!companies.length) return 'Det finns inget aktivt bolag.';
  if (!backgrounds.length) return 'Det finns ingen bakgrund i 1920 × 1080 i materialet.';
  return null;
}

/** Dealerns scen med bakgrunden och standardbordet: den som redan finns, annars en ny som ännu inte är sparad. */
export function standardScene({ project, dealerId, dealerLabel, background, standard, newKey }) {
  const lanes = project.lanes ?? [];
  const found = lanes.find(lane => lane.layers.dealer.default === dealerId && lane.layers.background.default === background.id && lane.layers.background.allowed.length === 1
    && lane.layers.table.default === standard.tableId && usesTableStandard(lane.composition, standard));
  if (found) return { laneId: found.id, project: null };
  const lane = defaultPresentationLane(dealerId);
  lane.label = `${dealerLabel} · ${background.name}`.slice(0, 80);
  lane.id = newLaneId(project, lane.label, newKey);
  lane.layers.background = { enabled: true, mode: 'image', default: background.id, allowed: [background.id] };
  const result = laneWithTableStandard({ project: { ...project, lanes: [...lanes, lane] }, compositionId: lane.id, dealerId, standard, mode: 'prefill' });
  return result.reason ? { stop: 'Scenen kunde inte byggas med standardbordet.' } : { laneId: lane.id, project: { ...project, lanes: [...lanes, result.lane] } };
}

/** Spelbordets namn: dealerns, och Nytt spelbords numrering när bolaget redan har ett spelbord med det namnet. */
function tableName(catalog, operatorId, dealerId, dealerLabel) {
  const taken = (catalog?.administration.rooms ?? []).some(room => room.operatorId === operatorId && room.name === dealerLabel);
  return taken ? roomName({ catalog, operatorId, dealerId, dealerLabel }) : dealerLabel;
}

export function dealerTableView(state) {
  const { choice, result } = state, finished = result?.ok === true;
  const company = state.companies.find(row => row.id === choice?.operatorId) ?? null;
  return { finished, company, stop: result && !result.ok ? tableStop(result, company ?? { id: '' }) : null, tableHref: company ? companyHref(company.id) : '',
    background: state.backgrounds.find(row => row.id === choice?.backgroundId) ?? null,
    canStart: Boolean(!state.busy && !finished && !state.hinder && choice?.operatorId && choice.backgroundId && choice.name.trim()) };
}

/** Dialogens läge. Efter ett stopp står scenen kvar, och ett nytt försök kör bara det som återstår. */
// coverageOf är utbytbar som i dealer-list.mjs: proven räknar inte klippbanken.
export function createDealerTable({ dealerId, dealerLabel, fetchImpl = (input, init) => fetch(input, init), studio = createStudioClient({ fetchImpl }), rooms, newKey = () => crypto.randomUUID(),
  coverageOf = (project, inventory) => { try { return dealerCoverage(project, inventory, dealerId); } catch { return { complete: false }; } } }) {
  let state = Object.freeze({ open: false, loading: false, loadError: '', workspace: null, standard: null, companies: [], backgrounds: [], hinder: null, choice: null, steps: {}, result: null, busy: false, changed: false, uncertain: false });
  let memo = {}, chain = null, reading = null, languageChosen = false;
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const step = (id, status, text) => set({ steps: { ...state.steps, [id]: { status, text: tableWords(text) } } });
  // Bolagets språk är förvalet tills användaren själv har valt ett.
  async function companyLanguage(operatorId) {
    const language = await defaultLanguage({ catalog: state.workspace.catalog, operatorId }, { fetchImpl }).catch(() => null);
    if (language && !languageChosen && !state.busy && state.choice?.operatorId === operatorId) set({ choice: { ...state.choice, language } });
  }

  async function readStandard(signal) {
    const response = await fetchImpl(labUrl(`/api/forge/${encodeURIComponent(dealerId)}/studio/table-standard`), { credentials: 'same-origin', cache: 'no-store', signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw Error('Standardbordet kunde inte läsas.');
    return (await response.json()).bankStandard ?? null;
  }
  async function load() {
    reading?.abort();
    const mine = reading = new AbortController();
    set({ loading: true, loadError: '', workspace: null, hinder: null, result: null });
    try {
      const [workspace, standard] = await Promise.all([studio.load(mine.signal), readStandard(mine.signal)]);
      if (mine !== reading) return;
      const companies = workspace.catalog.administration.operators.filter(row => row.status === 'active' && !row.archivedAt).sort(byName);
      // Bolaget väljs aldrig åt användaren när det finns flera: ett snabbt tryck ska inte sätta dealern hos fel bolag.
      const backgrounds = standardBackgrounds(workspace.project), operatorId = state.choice?.operatorId ?? (companies.length === 1 ? companies[0].id : '');
      const language = operatorId ? await defaultLanguage({ catalog: workspace.catalog, operatorId }, { fetchImpl, signal: mine.signal }) : ROOM_GAME_DEFAULTS.language;
      if (mine !== reading) return;
      set({ loading: false, workspace, standard, companies, backgrounds, hinder: dealerTableHinder({ complete: coverageOf(workspace.project, workspace.inventory).complete === true, standard, companies, backgrounds }),
        choice: state.choice ?? { operatorId, backgroundId: '', language, limitPreset: ROOM_GAME_DEFAULTS.limitPreset, name: tableName(workspace.catalog, operatorId, dealerId, dealerLabel) } });
    } catch (error) { if (mine === reading && !mine.signal.aborted) set({ loading: false, loadError: error?.message || 'Uppgifterna kunde inte läsas.' }); }
  }
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async open() { set({ open: true }); await load(); },
    reload: load,
    close() { chain?.abort(); reading?.abort(); set({ open: false, busy: false }); },
    stop() { chain?.abort(); reading?.abort(); },
    change(patch) {
      if (state.busy || state.uncertain || !state.choice) return;
      // Scenen hör till bakgrunden: en annan bakgrund planeras om från början.
      if (patch.backgroundId && patch.backgroundId !== state.choice.backgroundId) delete memo.laneId;
      const choice = { ...state.choice, ...patch }, company = patch.operatorId && patch.operatorId !== state.choice.operatorId && state.workspace ? patch.operatorId : null;
      if (patch.language) languageChosen = true;
      if (company) choice.name = tableName(state.workspace.catalog, company, dealerId, dealerLabel);
      set({ choice, result: null, steps: {} });
      if (company) void companyLanguage(company);
    },
    async start() {
      const view = dealerTableView(state);
      if (!view.canStart || !view.company || !view.background) return;
      const { choice, standard } = state, controller = chain = new AbortController(), { signal } = controller;
      set({ busy: true, result: null, steps: {} });
      try {
        if (!memo.laneId) {
          step('scen', 'running', 'Bygger scenen…');
          const plan = standardScene({ project: (await studio.load(signal)).project, dealerId, dealerLabel, background: view.background, standard, newKey });
          if (plan.stop) { step('scen', 'stopped', plan.stop); set({ result: { ok: false, step: 'miljo', text: plan.stop } }); return; }
          if (plan.project) { await studio.save(plan.project, signal); set({ changed: true }); }
          memo.laneId = plan.laneId;
        }
        step('scen', 'done', 'Scenen har standardbordet och den valda bakgrunden.');
        const result = await runQuickCreate({ game: 'blackjack', dealerId, laneId: memo.laneId, ownScene: true, name: choice.name.trim(), language: choice.language, limitPreset: choice.limitPreset },
          { operator: view.company, memo, signal, fetchImpl, studio, newKey, ...(rooms ? { rooms } : {}), onStep: (id, status, text) => { if (id === 'spelbord') step(id, status, text); else if (status === 'stopped') step('scen', status, text); } });
        set({ result, uncertain: memo.uncertain === true, changed: state.changed || result.ok });
      } catch (error) {
        const text = error?.message || 'Scenen kunde inte sparas.';
        step('scen', 'stopped', text); set({ result: { ok: false, step: 'miljo', text } });
      } finally { if (chain === controller) set({ busy: false }); }
    },
  };
}
