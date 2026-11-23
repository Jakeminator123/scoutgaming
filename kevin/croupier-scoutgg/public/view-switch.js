// Kevin 23 Nov ("this would fall under new view label", then "apply"): the Live view's switch, a row "View" in the table
// settings, so the view can be turned on where no address can be typed (Klippstudio's game pane builds its own).
// Local games only for now (SESSION_LOG, from a local .env through /local-dealers.js): staging and production get no row,
// and their two views stay as they are. The choice is kept in this browser (localStorage sg-view, sg-felt), read by
// live-view-flag.js before the first paint; choosing loads the page again without ?view= and ?felt= in the address.
const FELTS = ['green', 'blue', 'red'];
/** The row's choices and which one is on: '' = the standard views, else the Live view's felt. */
export function viewChoices(html) {
  const on = html.classList.contains('live'), felt = html.dataset.liveFelt;
  return { options: [['', 'Standard'], ...FELTS.map(f => [f, `Live (trial) · ${f} felt`])], value: on ? (FELTS.includes(felt) ? felt : 'green') : '' };
}
/** What the choice stores: the view and its felt, or nothing for the standard views. */
export function storeChoice(store, value) {
  if (FELTS.includes(value)) { store.setItem('sg-view', 'live'); store.setItem('sg-felt', value); } else store.removeItem('sg-view');
}
const pop = globalThis.document?.querySelector('.settings-popover');
if (globalThis.SESSION_LOG && pop && !document.querySelector('#viewPick')) {
  const { options, value } = viewChoices(document.documentElement);
  const label = document.createElement('label'), name = document.createElement('span'), pick = document.createElement('select');
  name.textContent = 'View'; pick.id = 'viewPick';
  for (const [v, text] of options) { const o = document.createElement('option'); o.value = v; o.textContent = text; pick.append(o); }
  pick.value = value;
  label.append(name, ' ', pick);
  (pop.querySelector('#dealerPickNote') ?? pop.querySelector('h3'))?.after(label);
  pick.addEventListener('change', () => {
    try { storeChoice(localStorage, pick.value); } catch {}
    const u = new URL(location.href); u.searchParams.delete('view'); u.searchParams.delete('felt');
    location.replace(u);
  });
}
