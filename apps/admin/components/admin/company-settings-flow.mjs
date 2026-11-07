import { createDeletionClient, deletionNotice, deletionView } from '../../client/admin/lib/deletion.mjs';
import { createPartnerJournalClient } from '../partner-journal-loader.mjs';
import { plainText } from './company-rules.mjs';
import { publishWords } from './table-publish.mjs';

// Bolagets inställningar: standard för nya spel, journal och Ta bort. Servern äger kontrollerna; här finns tre små
// flöden och texterna med sidans ord. Varje flöde har getState och subscribe, så sidan ritas med useSyncExternalStore.
const STANDARD = '/admin-app/api/admin/standard-appearance';
const NOT_REMOVED = 'Borttagningen kunde inte göras. Läs in sidan igen och försök på nytt.';

function store(start) {
  let state = Object.freeze(start);
  const listeners = new Set();
  return { get: () => state, set(next) { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}

const standardError = code => code === 'studio_presentation_runtime_update_required' ? 'Spelmotorn behöver uppdateras först. Kontrollera igen när uppdateringen är klar.'
  : code === 'studio_conflict' ? 'Underlaget ändrades. Välj spelbordet igen.'
    : 'Det här spelbordet kan inte bli standard. Det behöver ett aktuellt publicerat materialval med dealern Jakob eller Paow, godkänt material och standardval.';

/** Standard för nya spel: valet av spelbord läser en förhandsvisning, och Spara skickar dess token. */
export function createStandardChoice({ operatorId, fetchImpl = fetch }) {
  const { get, set, subscribe } = store({ roomId: '', status: 'idle', preview: null, saving: false, error: '', notice: '' });
  let controller = null;
  async function check(roomId) {
    controller?.abort();
    const mine = controller = new AbortController();
    set({ roomId, status: roomId ? 'checking' : 'idle', preview: null, error: '', notice: '' });
    if (!roomId) return;
    try {
      const response = await fetchImpl(`${STANDARD}?${new URLSearchParams({ operatorId, roomId })}`, { credentials: 'same-origin', cache: 'no-store', signal: mine.signal });
      const value = await response.json().catch(() => null);
      if (mine !== controller) return;
      if (!response.ok || !value) set({ status: 'error', error: standardError(value?.code ?? value?.error) });
      else set({ status: 'ready', preview: value });
    } catch { if (!mine.signal.aborted) set({ status: 'error', error: 'Spelbordet kunde inte kontrolleras. Försök igen.' }); }
  }
  return {
    getState: get, subscribe, check,
    stop() { controller?.abort(); },
    async save() {
      const { preview, saving, status } = get();
      if (saving || status !== 'ready' || !preview?.writeReady) return;
      set({ saving: true, error: '', notice: '' });
      try {
        const response = await fetchImpl(STANDARD, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ reference: preview.reference, expectedRevision: preview.expectedRevision, previewToken: preview.previewToken }) });
        const value = await response.json().catch(() => null);
        if (!response.ok || !value) set({ saving: false, status: 'error', preview: null, error: standardError(value?.code ?? value?.error) });
        else set({ saving: false, status: 'idle', roomId: '', preview: null, notice: 'Sparat. Nya blackjackspel använder standarden, och befintliga spel behåller sina val.' });
      } catch { set({ saving: false, status: 'error', preview: null, error: 'Sparningen kunde inte bekräftas. Läs in sidan igen innan du försöker på nytt.' }); }
    },
  };
}

// Journalens händelser med sidans ord. Okända händelser visas som vad de är: en ändring vi inte har ord för.
const JOURNAL_WORDS = Object.freeze({
  'operator.create': 'Bolag skapat', 'role.save': 'Roll sparad', 'role.upsert': 'Roll ändrad', 'operator.role.upsert': 'Roll ändrad', 'team.role': 'Roll ändrad',
  'membership.create': 'Medlem tillagd', 'membership.update': 'Medlem ändrad', 'membership.activate': 'Medlem aktiverad', 'membership.compensate': 'Aktivering återställd',
  'team.invite': 'Medlem inbjuden', 'team.suspend': 'Medlem avstängd', 'team.reactivate': 'Medlem återaktiverad',
  'package.publish': 'Spelbord eller dealers och scener ändrade', 'draft.save': 'Materialval sparat', 'draft.publish': 'Materialval publicerat', 'draft.restore': 'Tidigare materialval återställt',
  'room.state': 'Spelbord pausat eller öppnat', 'room.settings': 'Spelinställningar ändrade', 'request.material': 'Material begärt', 'request.integration': 'Nyckelrotation begärd',
});

/** Journalens rader som sidan visar dem: när, vem och vad. */
export const journalRows = entries => entries.map(row => ({ id: row.id, iso: new Date(row.atMs).toISOString(), time: new Date(row.atMs).toLocaleString('sv-SE'), actor: row.actor,
  who: row.accessClass === 'internal-admin' ? 'Scoutgaming' : 'Bolaget', change: JOURNAL_WORDS[row.action] ?? 'Annan ändring' }));

/** Journalen, 25 rader åt gången. Hämtas äldre rader och det misslyckas står de redan hämtade kvar. */
export function createCompanyJournal({ operatorId, operatorSlug, fetcher }) {
  const client = createPartnerJournalClient({ base: '/admin-app/api/partner', operatorId, operatorSlug, ...(fetcher ? { fetcher } : {}) });
  const { get, set, subscribe } = store({ status: 'loading', entries: [], nextCursor: null });
  let serial = 0;
  async function read(cursor) {
    const mine = ++serial;
    set({ status: 'loading' });
    const result = await client.read(cursor);
    if (mine !== serial) return;
    if (!result.journal) { set({ status: cursor ? 'page-error' : 'error', ...(cursor ? {} : { entries: [], nextCursor: null }) }); return; }
    const entries = cursor ? [...get().entries, ...result.journal.entries.filter(row => !get().entries.some(old => old.id === row.id))] : result.journal.entries;
    set({ status: 'ready', entries, nextCursor: result.journal.nextCursor });
  }
  return { getState: get, subscribe, load: () => read(null), more: () => read(get().nextCursor), stop() { serial += 1; } };
}

const REMOVAL_PHRASES = [
  [/Bolaget stängs och får en sista version utan spelbord\./, 'Bolaget stängs och spelborden försvinner för spelarna.'],
  [/Bolagsraden, versionerna, spelarna och nycklarna raderas inte; id och adress återanvänds aldrig\./, 'Bolagets uppgifter, spelarna och nycklarna raderas inte. Adressnamnet kan inte användas igen.'],
  [/^(\d+) publicerade versioner$/, '$1 publiceringar'],
  [/^(\d+) publicerad version$/, '$1 publicering'],
  [/ledgern \(saldon och spelomgångar\)/, 'saldon och spelomgångar'],
];
const removalWords = text => publishWords(REMOVAL_PHRASES.reduce((value, [from, to]) => value.replace(from, to), String(text ?? '')));

/** Vad som händer, med sidans ord. Konsekvensen är synlig innan knappen går att trycka på. */
export function removalView(check, id) {
  const view = deletionView('operator', check, { target: { id } });
  const consequences = view.sections.filter(section => section.label !== 'Publicerade versioner')
    .flatMap(section => [`${section.label}: ${section.items.map(removalWords).join('; ')}.`, ...(section.note ? [removalWords(section.note)] : [])]);
  return { summary: removalWords(view.summary), ready: view.ready, consequences, keeps: removalWords(view.keepsText), coverage: view.coverage, cleanup: view.cleanupText,
    requires: view.requires.map(row => ({ code: row.code, text: plainText(removalWords(row.text), 'Något stoppar borttagningen.'), items: row.items })) };
}

/** Ta bort: kontrollen först, och Bekräfta skickar kontrollens token. Ett försök per klick, aldrig av sig självt. */
export function createCompanyRemoval({ company, fetchImpl = (input, init) => fetch(input, init), client = createDeletionClient({ fetchImpl }) }) {
  const target = { id: company.id };
  const { get, set, subscribe } = store({ open: false, checking: false, check: null, error: '', busy: false, removed: '' });
  let serial = 0;
  const failure = cause => plainText(removalWords(cause?.message), NOT_REMOVED);
  async function check() {
    const mine = ++serial;
    set({ checking: true, check: null, error: '' });
    try { const value = await client.check('operator', target); if (mine === serial) set({ checking: false, check: value }); }
    catch (cause) { if (mine === serial) set({ checking: false, error: failure(cause) }); }
  }
  return {
    getState: get, subscribe, check,
    open() { set({ open: true }); return check(); },
    close() { if (get().busy) return; serial += 1; set({ open: false, checking: false, check: null, error: '' }); },
    async confirm() {
      const { busy, check: value } = get();
      if (busy || !value || !removalView(value, company.id).ready) return;
      set({ busy: true, error: '' });
      try { const receipt = await client.remove('operator', target, value); set({ busy: false, open: false, check: null, removed: deletionNotice(company.name, receipt, value) }); }
      catch (cause) { set({ busy: false, check: null, error: failure(cause) }); }
    },
  };
}
