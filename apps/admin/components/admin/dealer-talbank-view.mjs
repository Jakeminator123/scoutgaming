// Kortet Talbank på dealerns sida Röst och persona: adressen, texterna och läget som visas. Ren modul (provas i
// apps/admin/test/admin/dealer-talbank.test.mjs); kortet själv är dealer-talbank.tsx (eget namn: './dealer-talbank' ska peka på kortet). Servern väljer klippen och
// endpointen (apps/admin/lib/talbank-route.mjs); sidan skickar bara dealern.

export const talbankHref = dealerId => `/admin-app/api/jobs/talbank/${encodeURIComponent(dealerId)}`;
export const TALBANK_INCLUDES = 'Vilan, givklippen och rörelserna till och från skon';
export const TALBANK_COST = 'Ungefär 1–3 minuters beräkning, under 1 kr.';

const STATES = Object.freeze({ saknas: ['Saknas', ''], byggs: ['Byggs…', 'info'], klar: ['Klar', 'ok'], misslyckades: ['Blev inte klar', 'danger'] });
const date = ms => new Date(ms).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });

/** Det kortet visar för ett svar från GET talbankHref: märke, ton, rad om banken och om knappen går att trycka på. */
export function talbankView(status) {
  if (!status || typeof status !== 'object') return { label: 'Läser…', tone: '', line: '', planned: TALBANK_INCLUDES, canBuild: false, problem: '', building: false, buttonText: 'Bygg talbank' };
  const [label, tone] = STATES[status.state] ?? STATES.saknas;
  const bank = status.bank;
  const parts = status.state === 'klar' && bank ? [`Klar ${date(bank.builtAtMs)}`, Number.isInteger(bank.clips) ? `${bank.clips} klipp` : null, bank.enabled === false ? 'avstängd' : null] : [];
  const line = status.state === 'klar' ? parts.filter(Boolean).join(', ')
    : status.state === 'byggs' ? 'Banken byggs. Det tar några minuter; sidan uppdateras av sig själv.'
      : status.state === 'misslyckades' ? 'Förra bygget blev inte klart. Dealern är oförändrad; försök igen.'
        : 'Dealern har ingen talbank än.';
  const problem = status.plan?.ok === false ? String(status.plan.text ?? '') : '';
  const planned = status.plan?.ok ? `${TALBANK_INCLUDES}: ${status.plan.clips} klipp.` : TALBANK_INCLUDES;
  return { label, tone, line, planned, canBuild: status.state !== 'byggs' && !problem, problem, building: status.state === 'byggs',
    buttonText: status.state === 'klar' ? 'Bygg om talbanken' : 'Bygg talbank' };
}

/** Felsvarets text: serverns egen mening när den finns, annars en kort allmän. */
export function talbankErrorText(body, status) {
  if (typeof body?.message === 'string' && body.message) return body.message;
  if (status === 409) return 'Talbanken byggs redan. Vänta tills den är klar.';
  if (status === 401 || status === 403) return 'Behörigheten saknas eller har gått ut. Logga in igen.';
  return 'Talbanken kunde inte startas. Försök igen om en stund.';
}
