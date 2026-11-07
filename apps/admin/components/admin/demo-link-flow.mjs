import { DEMO_NAME_MAX, demoFormRequirement, demoKeyName, demoPermissions, demoRooms, editDemo, launchDemo, readDemoSession, revokeDemoKey } from '../../client/admin/lib/demo-builder.mjs';
import { byName } from './admin-list-view.mjs';

// Demolänk på bolagets sida: bolaget är redan valt, så det som återstår är spelbord och namn. Reglerna och
// anropen är gamla Admins egna (client/admin/lib/demo-builder.mjs): vilka spelbord som går att välja, nyckeln
// med minsta rättigheter, testsessionen och länken. Här finns bara dialogens läge och orden.

/** Varför spelbordet inte går att välja, med nya Admins ord. Regeln själv är demoRooms. */
function tableHinder(room) {
  if (room.selectable) return room.dealers.length ? '' : 'Spelbordet har ingen dealer.';
  if (room.game !== 'blackjack') return 'Demolänken startar bara blackjack.';
  if (room.state !== 'live') return 'Spelbordet är pausat.';
  if (!room.published) return 'Spelbordet är inte publicerat.';
  return 'Spelbordet går inte att spela just nu.';
}

/** Bolagets spelbord för en demolänk, efter namn. `hinder` är tomt när spelbordet går att välja. */
export function demoTables(administration, operatorId) {
  return demoRooms(administration, operatorId).map(room => ({ id: room.id, name: room.name, dealers: room.dealers, hinder: tableHinder(room) })).sort(byName);
}

const playable = tables => tables.filter(table => !table.hinder);
// Ett enda spelbart spelbord väljs direkt, och ett spelbord med en dealer ger dealern.
const onlyDealer = table => table?.dealers.length === 1 ? table.dealers[0].id : '';
function firstChoice(company, tables) {
  const open = playable(tables), table = open.length === 1 ? open[0] : null;
  return { tableId: table?.id ?? '', dealerId: onlyDealer(table), form: { name: company.name.trim().slice(0, DEMO_NAME_MAX), displayName: '', language: 'en', currency: 'EUR' } };
}

/** Det dialogen visar utöver läget: vad som stoppar, vad som saknas och om Skapa går att trycka. */
export function demoLinkView(state) {
  const open = playable(state.tables);
  const table = open.find(row => row.id === state.choice.tableId) ?? null, dealer = table?.dealers.find(row => row.id === state.choice.dealerId) ?? null;
  const form = demoFormRequirement({ form: state.choice.form });
  const hinder = !state.tables.length ? 'Bolaget har inget spelbord. Skapa ett med Nytt spelbord.'
    : !open.length ? `Inget av bolagets spelbord går att spela just nu.${state.tables.length === 1 ? ` ${state.tables[0].hinder}` : ''}`
    : state.permissions?.blocker || '';
  // Ett försök som hann skapa nyckeln men inte länken lämnar en nyckel kvar. Den stängs innan nästa försök,
  // så att ingen nyckel blir liggande utan att någon ser den.
  const orphan = Boolean(state.error?.key && state.closing !== 'done' && state.permissions?.canRevoke);
  const missing = orphan ? 'Stäng den halvfärdiga demon innan du försöker igen.' : !table ? 'Välj ett spelbord.' : !dealer ? 'Välj en dealer.' : form.missing;
  return { tables: open, table, dealer, hinder, missing, orphan, keyName: demoKeyName(state.choice.form), key: state.result?.key ?? state.error?.key ?? null,
    canStart: Boolean(!state.busy && !state.result && !hinder && !orphan && state.permissions?.canLaunch && table && dealer && form.ready) };
}

export function createDemoLink({ company, tables, fetchImpl = (input, init) => fetch(input, init) }) {
  const start = () => ({ loading: false, loadError: '', choice: firstChoice(company, tables), busy: false, phase: '', result: null, error: null, closing: 'idle', closeError: '' });
  let state = Object.freeze({ open: false, permissions: null, tables, ...start() });
  let reading = null, writing = null;
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };

  async function load() {
    reading?.abort();
    const mine = reading = new AbortController();
    set({ loading: true, loadError: '' });
    try {
      const permissions = demoPermissions(await readDemoSession(fetchImpl, mine.signal));
      if (mine === reading) set({ loading: false, permissions });
    } catch (error) { if (mine === reading && !mine.signal.aborted) set({ loading: false, loadError: error?.message || 'Din behörighet kunde inte läsas.' }); }
  }
  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async open() { set({ open: true }); if (!state.permissions) await load(); },
    reload: load,
    /** Mitt i en skrivning stängs inget: svaret måste läsas, annars finns en nyckel ingen ser. */
    close() { if (state.busy || state.closing === 'busy') return false; reading?.abort(); set({ open: false, loading: false }); return true; },
    stop() { reading?.abort(); writing?.abort(); },
    change(patch) {
      if (state.busy || state.result) return;
      let choice = state.choice;
      if (typeof patch.tableId === 'string' && patch.tableId !== choice.tableId) {
        const table = playable(state.tables).find(row => row.id === patch.tableId) ?? null;
        choice = { ...choice, tableId: table?.id ?? '', dealerId: onlyDealer(table) };
      }
      if (typeof patch.dealerId === 'string') choice = { ...choice, dealerId: patch.dealerId };
      for (const field of ['name', 'displayName', 'language', 'currency']) if (field in patch) choice = { ...choice, form: editDemo({ form: choice.form }, field, patch[field]).form };
      // Felet står kvar medan dess nyckel inte är stängd: annars försvinner knappen som stänger den.
      set({ choice, error: state.error?.key && state.closing !== 'done' ? state.error : null });
    },
    async start() {
      const view = demoLinkView(state);
      if (!view.canStart) return;
      const controller = writing = new AbortController();
      set({ busy: true, phase: 'create', error: null, closing: 'idle', closeError: '' });
      try {
        const result = await launchDemo({ fetchImpl, signal: controller.signal, form: state.choice.form, permissions: state.permissions, operatorId: company.id, operatorSlug: company.slug,
          roomId: view.table.id, dealerId: view.dealer.id, onPhase: phase => set({ phase }) });
        set({ result });
      } catch (error) {
        // Nyckeln följer med felet när den hann skapas, så att demon kan stängas.
        set({ error: { message: error?.message || 'Demolänken kunde inte skapas.', key: error?.key ?? null } });
      } finally { if (writing === controller) set({ busy: false, phase: '' }); }
    },
    /** Stänger demon: nyckeln återkallas, länken slutar fungera och demospelaren loggas ut. */
    async end() {
      const key = demoLinkView(state).key;
      if (!key || state.busy || state.closing !== 'idle' || !state.permissions?.canRevoke) return;
      set({ closing: 'busy', closeError: '' });
      try { await revokeDemoKey({ fetchImpl, keyId: key.id }); set({ closing: 'done' }); }
      catch (error) { set({ closing: 'idle', closeError: error?.message || 'Demon kunde inte stängas.' }); }
    },
    /** En ny demolänk efter en klar eller stängd demo. Den gamla nyckeln rörs inte. */
    reset() { if (!state.busy && state.closing !== 'busy') set(start()); },
  };
}
