// A Table Studio table (?table=<slug>): the operator's logo in the header and/or printed on the felt.
// Its felt colour is applied by table-style.js; its limits and name come with the table state (shared-table.js).
import { prepareLogo } from './felt-logo.js';
import { keepHandsOverFeltBrand } from './felt-brand-hands.js';
import { dealer } from './dealers.js';
const slug = new URLSearchParams(location.search).get('table');
if (slug && /^[a-z0-9_-]{1,40}$/.test(slug)) {
  try {
    const r = await fetch('/api/studio/table?slug=' + encodeURIComponent(slug));
    if (r.ok) {
      const t = await r.json();
      // the dealer this viewer sees (Paow, Astrid; dealers.js), not the static 'Astrid' (Kevin via codex2, 18 Nov)
      document.title = `${t.name} · ${dealer.name} | Live Blackjack`;
      // Back to the studio (it reopens on this table's Ready screen): beside the stage on wide screens, in Settings on phones.
      // Kevin 18 Nov (#k63041): a visitor without a back office session goes back to the start page instead (the server
      // says where, backTo); /studio/ would have seated them at the open Paow table and left this seat behind.
      const toStart = t.backTo === '/';
      const back = document.createElement('a'); back.href = toStart ? '/' : '/studio/?resume'; back.className = 'studio-back'; back.textContent = toStart ? '← Back to start' : '← Back to Table Studio';
      document.body.append(back);
      // On phones the link lives in the Settings sheet (the fixed one is hidden below 900 px): at the TOP of the sheet, so it is
      // there whatever the sheet's heading looks like (8a77 18 Nov: none to be seen on 167 under Settings).
      const inSettings = back.cloneNode(true); inSettings.className = 'studio-back-setting';
      const sheet = document.querySelector('.settings-popover'); if (sheet) sheet.prepend(inSettings);
      // 8a77 (18 Nov): after 'Back to start' the seat stayed taken for about a minute until the server let it go; the
      // link now leaves the table first (op leave, when seated), then goes. On any error it just goes, as before.
      const leaveThenGo = async (e) => {
        const session = new URLSearchParams(location.search).get('session'), href = e.currentTarget.href;
        // a click that opens a new tab or window (or not the main button) keeps the seat: the player stays at the table
        if (!session || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        try {
          const api = (body) => fetch('/api/table', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session, ...body }), signal: AbortSignal.timeout(2500) }).then((r) => r.json());
          const st = await api({ op: 'state' });
          if (st?.me?.seats?.length) await api({ op: 'leave', version: st.version, requestId: crypto.randomUUID() });
        } catch {}
        location.href = href;
      };
      back.addEventListener('click', leaveThenGo); inSettings.addEventListener('click', leaveThenGo);
      // The felt carries a printed brand slot: the Scout wordmark until the operator's logo replaces it.
      // SVG elements have no .hidden property: the attribute itself has to go.
      document.querySelector('#feltBrand').removeAttribute('hidden');
      keepHandsOverFeltBrand();   // Astrid's hands stay above the printed brand (felt-brand-hands.js)
      // A visitor's own logo from "Build your table" (public/build, John G.'s demo-site spec): this tab only, in place of
      // the table's, on the felt and in the header. It never reaches the server or other players.
      let mine = null;
      try { mine = JSON.parse(sessionStorage.getItem('scout-demo-logo'))?.logo ?? null; } catch {}
      if (typeof mine === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(mine)) { t.logo = mine; t.logoPos = 'both'; }
      // Only a raster data URL (the server refuses anything else); set as a source, never as markup.
      if (typeof t.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(t.logo)) {
        // prepared exactly as Table Studio's preview shows it (felt-logo.js): own colours in the header, the felt's ink below
        const look = await prepareLogo(t.logo);
        if (t.logoPos !== 'felt') { const img = document.querySelector('#tableLogo'); img.src = look?.header ?? t.logo; img.alt = t.name; img.removeAttribute('hidden'); }
        if (t.logoPos !== 'header' && look) {
          const logo = document.querySelector('#feltLogo'); logo.setAttribute('href', look.felt); logo.removeAttribute('hidden');
          document.querySelector('#feltWordmark').setAttribute('hidden', '');
        }
      }
    }
  } catch {}
}
