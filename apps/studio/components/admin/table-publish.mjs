import { publishRoomRelease, readRoomRelease, roomReleaseAreas, roomReleaseBlocker, roomReleaseCanPublish, roomReleaseChangeCount, roomReleaseNotice } from '../../client/admin/lib/room-release.mjs';

// Publicera på spelbordets kort i nya Admin. Gamla Admins flöde utan ändring: room-release.mjs läser jämförelsen, bygger
// kroppen med token och förväntade revisioner, kontrollerar kvittot och översätter felen. Servern äger alla kontroller.
// Här finns kortets läge, ett försök per klick och de sex fasta orden i texterna som kommer därifrån.
const PHRASES = [
  [/Bolagets tilldelning är äldre än miljön\. Publicera tilldelningen igen\./, 'Bolagets dealers och scener är äldre än scenen. Spara om dem under Dealers och scener.'],
  [/Bolagets tilldelning behöver publiceras igen innan ett nytt spelbord kan läggas till\./, 'Bolagets dealers och scener behöver sparas om. Gör det under Dealers och scener.'],
  [/Bolaget har ingen publicerad tilldelning\./, 'Bolaget har inga dealers och scener att använda.'],
  [/Tilldelningen blir för stor med det här spelbordet\./, 'Spelbordet blir för stort.'],
  [/Den publicerade versionen blir för stor/, 'Det publicerade blir för stort'],
  [/Bolagets publicerade version blir för stor med ändringarna\. Ta bort miljöer eller material ur bolagets tilldelning\./, 'Det publicerade blir för stort med ändringarna. Ta bort scener eller material från det bolaget får använda.'],
  [/Minska miljöernas innehåll eller bolagets urval av miljöer\./, 'Minska innehållet i scenerna eller antalet scener bolaget får använda.'],
  [/Bolaget har ett opublicerat utkast för materialval\. Publicera eller släng det först\./, 'Bolaget har opublicerade materialval. Publicera eller ta bort dem i Partnerportalen först.'],
  [/Utkastet för materialval/, 'Materialvalet'],
  [/Inget skiljer sig från den publicerade versionen\./, 'Inget att publicera.'],
  [/Jämförelsen med den publicerade versionen/, 'Jämförelsen med det publicerade'],
  [/ eller ingår inte i tilldelningen\./, '.'],
  [/tilldelningen behöver publiceras igen/, 'bolagets dealers och scener behöver sparas om'],
  [/Miljön är tilldelad ett bolag\./, 'Scenen används av ett bolag.'],
  [/Annat i bolagets tilldelning ändras \(andra miljöer eller dealers\)/, 'Annat ändras i bolagets dealers och scener'],
  [/Utkastet(?: \d+)? publiceras samtidigt/, 'Bolagets materialval publiceras samtidigt'],
  [/ \((bolagets|eget) val i utkastet\)/, ' ($1 val)'],
  [/Materialval \(utkast(?: \d+)?\)/, 'Materialval'],
];
const SCENE = Object.freeze({ '': 'scen', n: 'scenen', ns: 'scenens', er: 'scener', erna: 'scenerna', ernas: 'scenernas' });
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** Texterna från gamla Admin med nya Admins ord. Provet går igenom varje känd kod. */
export function publishWords(text) {
  const phrased = PHRASES.reduce((value, [from, to]) => value.replace(from, to), String(text ?? ''));
  return phrased.replace(/(M|m)iljö(ernas|erna|er|ns|n)?/g, (_, first, ending = '') => first === 'M' ? capital(SCENE[ending]) : SCENE[ending]);
}

/** Högst `limit` läsningar åt gången: jämförelsen är tung på servern och alla kort läser när sidan öppnas. */
export function createReadTurns(limit = 2) {
  let running = 0;
  const waiting = [];
  const next = () => { running -= 1; waiting.shift()?.(); };
  return work => new Promise((resolve, reject) => {
    const start = () => { running += 1; Promise.resolve().then(work).then(resolve, reject).finally(next); };
    if (running < limit) start(); else waiting.push(start);
  });
}
const pageTurns = createReadTurns();

// Läget läses om efter varje försök, så felets uppmaning att läsa in igen är redan gjord.
const attemptWords = text => publishWords(text).replace(/ Läs in igen[^.]*.$/, '');

const changesText = count => count === 0 ? 'Väntar på publicering' : count === 1 ? '1 ändring väntar på publicering' : `${count} ändringar väntar på publicering`;

/** Hindren i klartext, med länk till gamla Admin där hindret åtgärdas. */
export function publishBlockers(preview, { operatorId = '', roomId = '', dealerNames = {}, rooms = [] } = {}) {
  const dealerId = preview?.candidate?.dealerId ?? preview?.live?.dealerId ?? null;
  return (preview?.blockers ?? []).map(blocker => {
    const view = roomReleaseBlocker(blocker, { roomId, dealerId, dealerName: dealerNames[dealerId] ?? '', rooms, language: preview.gameConfig?.language });
    // Texten om bolagets dealers och scener vet inte vilket bolag det gäller.
    const href = view.href === '/admin/companies' && operatorId ? `/admin/companies/${encodeURIComponent(operatorId)}?flik=versioner` : view.href;
    return { code: blocker.code, text: publishWords(view.text), href };
  });
}

/** Det som ändras för spelare, en rad per ändring; oförändrade områden visas inte. */
export function publishChanges(preview, { dealerNames = {}, rooms = [] } = {}) {
  return roomReleaseAreas(preview, { dealerName: id => dealerNames[id] ?? id, rooms }).filter(area => area.changed)
    .flatMap(area => area.rows.map(row => `${publishWords(area.label)}: ${publishWords(row)}`));
}

/**
 * Kortets läge. `changed` är det enda läget med Publicera, och bara när servern säger ändrat utan hinder.
 * @returns {{kind:'loading'|'changed'|'published'|'blocked'|'error'; text:string; canPublish:boolean}}
 */
export function publishView({ status, preview, readError }) {
  if (status === 'error') return { kind: 'error', text: readError, canPublish: false };
  if (!preview) return { kind: 'loading', text: 'Jämför med det publicerade…', canPublish: false };
  const canPublish = Boolean(status === 'ready' && roomReleaseCanPublish(preview));
  if (preview.blockers.length) return { kind: 'blocked', text: preview.blockers.length === 1 ? 'Ett hinder före publicering' : `${preview.blockers.length} hinder före publicering`, canPublish };
  if (!preview.changed) return { kind: 'published', text: 'Publicerat', canPublish };
  // Ändrat utan hinder och utan klartecken från servern: inget att klicka på, men inget som ser publicerat ut.
  if (preview.ready === false) return { kind: 'blocked', text: 'Kan inte publiceras just nu.', canPublish };
  return { kind: 'changed', text: changesText(roomReleaseChangeCount(preview)), canPublish };
}

/**
 * Ett spelbords publicering. `load` läser läget, `open` öppnar bekräftelsen och läser färskt, `publish` gör ett försök
 * per klick med den jämförelse som visas. Efter ett försök läses läget om, så nästa försök alltid bygger på en ny
 * jämförelse och kräver ett nytt klick.
 */
export function createTablePublish({ operatorId, roomId, fetchImpl = fetch, turns = pageTurns }) {
  let state = Object.freeze({ status: 'loading', preview: null, readError: '', open: false, publishing: false, error: '', notice: '' });
  let controller = null;
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };

  async function read() {
    controller?.abort();
    const mine = controller = new AbortController();
    set({ status: 'loading' });
    let result;
    try { result = await readRoomRelease({ operatorId, roomId, fetchImpl, signal: mine.signal }); }
    catch { if (mine.signal.aborted) return; result = { ok: false, error: 'Jämförelsen med det publicerade kunde inte läsas. Läs in igen.' }; }
    if (mine !== controller) return;
    if (result.ok) set({ status: 'ready', preview: result.preview, readError: '' });
    else set({ status: 'error', preview: null, readError: publishWords(result.error) });
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    load: () => turns(read),
    read() { set({ error: '', notice: '' }); return read(); },
    open() { set({ open: true, error: '', notice: '' }); return read(); },
    close() { if (!state.publishing) set({ open: false }); },
    stop() { controller?.abort(); },
    async publish() {
      if (state.publishing || state.status !== 'ready' || !roomReleaseCanPublish(state.preview)) return;
      const { preview } = state;
      set({ publishing: true, error: '', notice: '' });
      const result = await publishRoomRelease({ preview, fetchImpl });
      if (result.ok) set({ publishing: false, open: false, preview: null, notice: 'Publicerat.' });
      else if (roomReleaseNotice(result)) set({ publishing: false, preview: null, notice: attemptWords(result.error) });
      else set({ publishing: false, preview: null, error: attemptWords(result.error) });
      await read();
    },
  };
}
