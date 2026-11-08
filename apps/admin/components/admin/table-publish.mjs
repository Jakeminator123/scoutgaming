import { dealerReleaseUnknownOutcome } from './dealer-release.mjs';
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
  [/Bolagets version skrivs om utan ändrat innehåll/, 'Det publicerade skrivs om utan ändrat innehåll'],
  [/Annat i bolagets version ändras \(utöver miljöer och dealers\)/, 'Annat ändras i det publicerade'],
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
// Korten på sidan. En publicering gäller hela bolaget, så de andra korten läser om sitt läge.
const pageCards = new Set();
// Läsningen väntar lika länge som servern arbetar (maxDuration i app/api/admin/[...action]/route.ts, 120 sekunder) och lite
// till; en läsning utan svar efter det hänger. Publiceringen har ingen egen gräns här: den väntar in serverns svar, så
// "kunde inte bekräfta" visas först när servern själv har gett upp. Provet låser att gränsen ligger över routens.
export const READ_TIMEOUT_MS = 125_000;
const READ_TIMED_OUT = 'Jämförelsen med det publicerade tog för lång tid och avbröts. Läs in igen.';

// Läget läses om efter varje försök, så den rena uppmaningen att läsa in igen är redan gjord. Längre uppmaningar stannar:
// "Läs in igen för att se om publiceringen gick igenom" och "Läs in igen innan du fortsätter" säger att utfallet är okänt.
const attemptWords = text => publishWords(text).replace(/ Läs in igen\.$/, '');

const changesText = count => count === 0 ? 'Väntar på publicering' : count === 1 ? '1 ändring väntar på publicering' : `${count} ändringar väntar på publicering`;

/** Hindren i klartext, med länk till gamla Admin där hindret åtgärdas. */
export function publishBlockers(preview, { operatorId = '', roomId = '', dealerNames = {}, rooms = [] } = {}) {
  const dealerId = preview?.candidate?.dealerId ?? preview?.live?.dealerId ?? null;
  return (preview?.blockers ?? []).map(blocker => {
    const view = roomReleaseBlocker(blocker, { operatorId, roomId, dealerId, dealerName: dealerNames[dealerId] ?? '', rooms, language: preview.gameConfig?.language });
    return { code: blocker.code, text: publishWords(view.text), href: view.href };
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
 * jämförelse och kräver ett nytt klick. När en publicering gått igenom läser bolagets andra kort om sitt läge, och bara det.
 * Ett fel står kvar tills en läsning har svarat: svaret Publicerat tar alltid bort det, andra svar bara när någon bett om läsningen.
 */
export function createTablePublish({ operatorId, roomId, fetchImpl = fetch, turns = pageTurns, cards = pageCards, readTimeoutMs = READ_TIMEOUT_MS }) {
  let state = Object.freeze({ status: 'loading', preview: null, readError: '', open: false, publishing: false, error: '', notice: '' });
  let controller = null;
  // Ett försök med okänt utfall kan ändå ha gått igenom. Först en läsning som visar Publicerat avgör det.
  let unconfirmed = false;
  // Någon bad om läsningen: nästa svar ersätter felet, också om en annan läsning hinner före. Utan svar står felet kvar.
  let asked = false;
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const card = { operatorId, readAgain: () => turns(() => {
    if (state.publishing || !cards.has(card)) return undefined;
    set({ notice: '' });
    return read();
  }) };
  const readOthers = () => Promise.all([...cards].filter(other => other !== card && other.operatorId === operatorId).map(other => other.readAgain()));

  async function read() {
    controller?.abort();
    const mine = controller = new AbortController();
    set({ status: 'loading' });
    // Tävlingen släpper turen också när fetch inte reagerar på avbrottet.
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(() => { resolve({ ok: false, error: READ_TIMED_OUT }); mine.abort(); }, readTimeoutMs); });
    let result;
    try { result = await Promise.race([readRoomRelease({ operatorId, roomId, fetchImpl, signal: mine.signal }), late]); }
    catch { if (mine.signal.aborted) return; result = { ok: false, error: 'Jämförelsen med det publicerade kunde inte läsas. Läs in igen.' }; }
    finally { clearTimeout(timer); }
    if (mine !== controller) return;
    if (!result.ok) { set({ status: 'error', preview: null, readError: publishWords(result.error) }); return; }
    const published = publishView({ status: 'ready', preview: result.preview, readError: '' }).kind === 'published';
    set({ status: 'ready', preview: result.preview, readError: '', ...(asked ? { error: '' } : {}), ...(published && state.error ? { error: '', notice: 'Publicerat.' } : {}) });
    asked = false;
    // Väntar inte in de andra: läsningen kan hålla en tur, och de står i samma kö.
    if (published && unconfirmed) { unconfirmed = false; void readOthers(); }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    load() { cards.add(card); return turns(read); },
    read() { asked = true; set({ notice: '' }); return read(); },
    open() { asked = true; set({ open: true, notice: '' }); return read(); },
    close() { if (!state.publishing) set({ open: false }); },
    stop() { cards.delete(card); controller?.abort(); },
    async publish() {
      if (state.publishing || state.status !== 'ready' || !roomReleaseCanPublish(state.preview)) return;
      const { preview } = state;
      set({ publishing: true, error: '', notice: '' });
      const result = await publishRoomRelease({ preview, fetchImpl });
      unconfirmed = !result.ok && dealerReleaseUnknownOutcome(result);
      if (result.ok) set({ publishing: false, open: false, preview: null, notice: 'Publicerat.' });
      else if (roomReleaseNotice(result)) set({ publishing: false, preview: null, notice: attemptWords(result.error) });
      else set({ publishing: false, preview: null, error: attemptWords(result.error) });
      // Kortets egen läsning går utanför turerna, så de andra får vänta på den för att högst två ska läsa samtidigt.
      await read();
      if (result.ok) await readOthers();
    },
  };
}
