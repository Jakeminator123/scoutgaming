import { addDealer } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { createStudioClient } from '../../client/admin/lib/connected-studio.mjs';
import { dealerIdFromName } from '../../client/admin/lib/dealers/dealer-directory.mjs';
import { dealerHref } from './dealer-page.mjs';

// Ny dealer med egna klipp på Dealers. Samma sparning som gamla Admins Skapa dealer
// (client/admin/components/studio/dealer-create-dialog.tsx): id:t ur namnet med dealerIdFromName, addDealer och
// projektets PUT. Servern nekar ett id som ett pågående snabbjobb har reserverat (lib/snabb-reservation.mjs).
// Ett osäkert svar läses om och prövas mot registret; ett andra försök skapar aldrig en andra dealer.

/** Klippuppladdningen på dealerns sida, dit dialogen går när dealern är sparad. */
export const clipIntakeHref = id => `${dealerHref(id)}?flik=klipp&panel=intake`;

const sameName = (a, b) => String(a ?? '').trim().toLocaleLowerCase('sv') === String(b ?? '').trim().toLocaleLowerCase('sv');

/** Namnet, id:t som räknas fram ur det och det som stoppar innan något har sparats. */
export function clipDealerPlan(project, name) {
  const label = String(name ?? '').trim();
  if (!label || !project) return { label, id: null, stop: null };
  const clash = (project.dealers ?? []).find(row => sameName(row.label, label));
  if (clash) return { label, id: null, stop: `Det finns redan en dealer som heter ${clash.label}. Välj ett annat namn.` };
  try { return { label, id: dealerIdFromName(project, label), stop: null }; }
  catch { return { label, id: null, stop: 'Dealern kunde inte skapas med det namnet. Prova ett annat namn.' }; }
}

/** Serverns svar som en mening utan tekniska ord. */
export function clipDealerError(cause) {
  const status = cause?.statusCode, code = cause?.code;
  if (code === 'studio_dealer_reserved') return 'Namnet används av en dealer som skapas från foto just nu. Välj ett annat namn.';
  if (status === 401 || status === 403) return 'Du är inte inloggad längre. Logga in igen och försök sedan.';
  if (status === 409) return 'Någon annan sparade samtidigt. Försök igen.';
  return 'Dealern kunde inte sparas. Försök igen.';
}

const rejected = cause => { const status = cause?.statusCode; return typeof status === 'number' && status >= 400 && status < 500; };

export function clipDealerView(state) {
  const plan = clipDealerPlan(state.workspace?.project ?? null, state.name);
  const locked = state.busy || Boolean(state.pending) || Boolean(state.created);
  return { plan, href: state.created ? clipIntakeHref(state.created.id) : '', locked,
    canCreate: Boolean(!locked && state.workspace && plan.id && !plan.stop) };
}

/** Dialogens läge. `studio` är gamla Admins klient (load och save); proven byter bara dess fetch. */
export function createClipDealer({ fetchImpl = (input, init) => fetch(input, init), studio = createStudioClient({ fetchImpl }) } = {}) {
  let state = Object.freeze({ open: false, loading: false, loadError: '', workspace: null, name: '', busy: false, error: '', pending: null, created: null });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };

  async function load() {
    set({ loading: true, loadError: '' });
    try { set({ workspace: await studio.load(), loading: false }); }
    catch { set({ workspace: null, loading: false, loadError: 'Dealerlistan kunde inte läsas.' }); }
  }
  function accept(identity, workspace) {
    const dealer = workspace.project.dealers.find(row => row.id === identity.id && row.label === identity.label);
    if (!dealer) return false;
    set({ created: { id: dealer.id, label: dealer.label }, pending: null, error: '' });
    return true;
  }
  // Som gamla dialogen: ett nej från servern kan inte bli ett ja av att någon annan skapade samma dealer.
  async function reconcile(identity, message, mayHaveSaved) {
    try {
      const fresh = await studio.load();
      set({ workspace: fresh });
      if (!mayHaveSaved || !accept(identity, fresh)) set({ pending: null, error: `${message} Namnet finns kvar.` });
    } catch {
      set({ workspace: null, pending: mayHaveSaved ? identity : null,
        error: mayHaveSaved ? 'Det gick inte att se om dealern sparades. Tryck Kontrollera innan du försöker igen.' : `${message} Läs in dealerlistan igen innan du försöker igen.` });
    }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async open() {
      if (state.open) return;
      set({ open: true, error: '' });
      await load();
    },
    reload: load,
    change(name) { if (!clipDealerView(state).locked) set({ name: String(name).slice(0, 120), error: '' }); },
    async create() {
      const view = clipDealerView(state);
      if (!state.open || !view.canCreate) return;
      const identity = { id: view.plan.id, label: view.plan.label };
      let next;
      try { next = addDealer(state.workspace.project, identity.id, identity.label); }
      catch { set({ error: 'Dealern kunde inte skapas med det namnet. Prova ett annat namn.' }); return; }
      set({ busy: true, error: '' });
      try {
        const project = await studio.save(next), fresh = { ...state.workspace, project };
        set({ workspace: fresh });
        if (!accept(identity, fresh)) await reconcile(identity, 'Den nya dealern syns inte i listan.', true);
      } catch (cause) {
        await reconcile(identity, clipDealerError(cause), !rejected(cause));
      } finally { set({ busy: false }); }
    },
    async check() {
      if (!state.pending || state.busy || state.created) return;
      set({ busy: true });
      try { await reconcile(state.pending, 'Ingen sparad dealer hittades.', true); }
      finally { set({ busy: false }); }
    },
    // Ett osäkert försök står kvar när dialogen stängs: nästa öppning kontrollerar det i stället för att skapa igen.
    close() {
      if (state.busy) return;
      if (state.pending) { set({ open: false }); return; }
      set({ open: false, name: '', error: '', created: null });
    },
  };
}
