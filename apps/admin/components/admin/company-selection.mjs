import { ASSIGNMENT_ALLOW_KEYS, allowLocked, assignmentDirty, assignmentDraft, assignmentLabel, assignmentProblem, publishCompanyAssignment, toggleAllow, toggleListItem } from '../../lib/operator-assignment-client.mjs';
import { packageEditor, packageSelectionDirty, rebasePackageEditors, togglePackageLane } from '../../lib/operator-package-client.mjs';
import { selectionStart } from './company-pages.mjs';
import { publishWords } from './table-publish.mjs';

// Dealers och scener: vad bolaget får använda och vad det får ändra själv. Gamla Admins skrivning utan ändring
// (publishCompanyAssignment skickar urval, val eller båda i ett anrop med `publish-company-assignment`). Att skicka
// scenerna fryser dem på nytt, så de skickas bara när urvalet ändrats. Efter Spara läses bolaget om.
const ENDPOINT = '/admin-app/api/admin/operator-package';
const CATALOG = '/admin/_data/catalog';
const UNCONFIRMED = 'Sparningen kunde inte bekräftas. Läs in igen innan du försöker på nytt.';
const READ_FAILED = 'Bolaget kunde inte läsas. Läs in igen.';
const PHRASES = [
  [/Du saknar rätt att ändra bolagets tilldelning\./, 'Du saknar rätt att ändra det här.'],
  [/Bolagets publicerade version har ändrats sedan du läste den\. Inget publicerades; läs in bolaget igen\./, 'Någon annan har ändrat bolaget sedan du läste det. Inget sparades. Läs in igen.'],
  [/Tilldelningen godtogs inte: /, 'Valen godtogs inte: '],
  [/Bolaget eller dess publicerade version finns inte längre\./, 'Bolaget finns inte längre.'],
  [/Publiceringen gick inte igenom(?:\. Inget publicerades\.|: [a-z0-9_]+|\.)/, 'Det gick inte att spara. Inget sparades.'],
  [/Publiceringen kunde inte bekräftas\. Läs in (?:bolaget igen|bolagets aktuella publicering innan du försöker igen)\./, UNCONFIRMED],
  [/Publiceringskvittot stämmer inte med bolaget, urvalet eller versionen\. Dina val finns kvar\. Läs in aktuella uppgifter innan du fortsätter\./, 'Svaret stämmer inte med bolaget eller valen. Dina val finns kvar. Läs in igen innan du fortsätter.'],
  [/Den publicerade versionen kunde inte uppdateras\. Uppgifterna kan ha ändrats, eller så påverkar urvalet ett befintligt spelbord\. Läs in bolagets publicerade version och behåll miljöer som används av spelbord\./,
    'Det gick inte att spara. Uppgifterna kan ha ändrats, eller så används en borttagen scen av ett spelbord. Läs in igen och behåll scener som används av spelbord.'],
  [/innan ändringen kan publiceras/, 'innan ändringen kan sparas'],
  [/Den publicerade versionen blir för stor/, 'Urvalet blir för stort'],
  [/Inget publicerades; dina sparade val finns kvar\./, 'Inget sparades; dina val finns kvar.'],
  [/Inget publicerades\./, 'Inget sparades.'],
];
const HINTS = Object.freeze({ dealer: 'Bolaget väljer bland dealers det får använda.', tableAsset: 'Bolaget väljer bordsgrafik i scenen.', background: 'Bolaget väljer bakgrund i scenen.',
  language: 'Bolaget väljer bordsspråk bland språken nedan.', limit: 'Bolaget väljer insatsprofil bland profilerna nedan.', pause: 'Bolaget pausar och öppnar egna spelbord.' });
const LISTS = Object.freeze({ limitPresets: 'Insatsprofiler att välja bland', languages: 'Språk att välja bland' });

/** Texterna från gamla Admin med sidans ord: Spara, inte Publicera. Provet går igenom varje känd text. */
export const selectionWords = text => publishWords(PHRASES.reduce((value, [from, to]) => value.replace(from, to), String(text ?? '')));

const editorFor = ({ lanes, revision }) => packageEditor({ publishedPackage: { lanes, revision } });
const choicesChanged = ({ editor, view, draft }) => Boolean(view) && editor.revision !== null && assignmentDirty(view, draft);

/** Sidans läge. Spara går bara när något ändrats och inget stoppar. */
export function selectionStatus(state, sceneIds) {
  const { editor, view, draft, saving, reading } = state;
  const lanes = packageSelectionDirty(editor), choices = choicesChanged(state), dirty = lanes || choices;
  const retired = editor.chosen.filter(id => !sceneIds.includes(id));
  const problem = !editor.chosen.length ? 'Välj minst en scen.' : retired.length ? 'En borttagen scen är vald. Avmarkera den först.' : choices ? selectionWords(assignmentProblem(view, draft)) : '';
  return { dirty, problem, retired, canSave: dirty && !problem && !editor.needsRefresh && !saving && !reading };
}

/** Rutorna under Bolaget får ändra själv. Ett lager som scenerna inte ger bolaget kan inte låsas upp. */
export const allowChoices = ({ view, draft }) => ASSIGNMENT_ALLOW_KEYS.map(key => { const locked = allowLocked(view, key), on = draft.allow[key] === true;
  return { key, label: assignmentLabel(key), hint: locked ? 'Låst i scenen.' : HINTS[key], on, disabled: locked && !on }; });
export const listChoices = ({ view, draft }) => Object.entries(LISTS).map(([list, title]) => ({ list, title,
  options: view.options[list].map(id => ({ id, label: assignmentLabel(id), on: draft[list].includes(id) })) }));

async function readChoices({ operatorId, fetchImpl }) {
  const response = await fetchImpl(CATALOG, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json' } });
  const value = response.ok ? await response.json() : null;
  const operator = value?.source === 'registered' && Array.isArray(value.administration?.operators) ? value.administration.operators.find(row => row.id === operatorId) : null;
  if (!operator) throw new Error('company_read_failed');
  return selectionStart(operator);
}

/** Ett bolags val. `start` är sidans läsning; `save` gör ett försök per klick och läser sedan om. */
export function createCompanySelection({ operatorId, start, fetchImpl = fetch }) {
  let state = Object.freeze({ editor: editorFor(start), view: start.assignment, draft: assignmentDraft(start.assignment), saving: false, reading: false, error: '', notice: '' });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const edit = next => set({ ...next, error: '', notice: '' });

  // Användarens tillägg och borttag följer med till den färska läsningen. En äldre läsning rullar aldrig tillbaka.
  async function read() {
    set({ reading: true });
    let fresh;
    try { fresh = await readChoices({ operatorId, fetchImpl }); }
    catch { set({ reading: false, editor: { ...state.editor, needsRefresh: true }, error: state.error || READ_FAILED }); return; }
    const { editor, view, draft } = state;
    if ((fresh.revision ?? 0) < (editor.revision ?? 0)) { set({ reading: false, editor: { ...editor, needsRefresh: true }, error: state.error || READ_FAILED }); return; }
    const next = rebasePackageEditors({ [operatorId]: editor }, [{ id: operatorId, lanes: fresh.lanes, packageRevision: fresh.revision }])[operatorId];
    const same = next.revision === editor.revision && JSON.stringify(view) === JSON.stringify(fresh.assignment);
    set({ reading: false, editor: next, view: fresh.assignment, draft: same ? draft : assignmentDraft(fresh.assignment) });
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    toggleScene(id, on) { edit({ editor: togglePackageLane(state.editor, id, on) }); },
    toggleAllow(key, on) { edit({ draft: toggleAllow(state.draft, key, on) }); },
    toggleList(list, id, on) { edit({ draft: toggleListItem(state.draft, list, id, on, state.view?.options[list] ?? []) }); },
    undo() { edit({ editor: { ...state.editor, chosen: [...state.editor.baseline] }, draft: assignmentDraft(state.view) }); },
    reload() { edit({}); return read(); },
    async save(sceneIds) {
      if (!selectionStatus(state, sceneIds).canSave) return;
      const { editor, draft } = state;
      const lanes = packageSelectionDirty(editor) ? [...editor.chosen] : null;
      edit({ saving: true });
      const result = await publishCompanyAssignment({ endpoint: ENDPOINT, operatorId, revision: editor.revision, lanes, draft: choicesChanged({ ...state, editor }) ? draft : null, fetchImpl });
      if (!result.ok) { set({ saving: false, error: selectionWords(result.error), editor: { ...state.editor, revision: result.revision, needsRefresh: result.needsRefresh } }); return; }
      set({ saving: false, notice: 'Sparat.', editor: { ...state.editor, revision: result.revision, baseline: [...state.editor.chosen] } });
      await read();
    },
  };
}
