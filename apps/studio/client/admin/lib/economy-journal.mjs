export const JOURNAL_LIMIT = 100;
const unavailable = () => { throw Error('Journalen kunde inte läsas. Försök igen.'); };
const titles = { open: 'Öppningssaldo', deposit: 'Insättning', sync: 'Saldojustering', fx: 'Valutabyte · nytt saldo',
  start: 'Insats · Blackjack', act: 'Spelåtgärd · Blackjack', insurance: 'Försäkring · Blackjack',
  collect: 'Utbetalning · Blackjack', roulette_bet: 'Insats · Roulette', roulette_payout: 'Utbetalning · Roulette',
  payout: 'Utbetalning · delat bord', refill: 'Påfyllning · demokrediter', 'consume:stake': 'Insats · delat bord', 'consume:insurance': 'Försäkring · delat bord',
  // Outcome-log rows of the native table (amount 0): only in ?filter=utfallslogg, never money movements.
  blackjack_round: 'Utfallslogg · Blackjack', blackjack_shoe: 'Sko stängd · Blackjack' };
const movementTypes = new Set(['deposit','sync','start','act','insurance','collect','roulette_bet','roulette_payout','payout','refill','consume:stake','consume:insurance']);
export function journalType(type) { return Object.hasOwn(titles,type) ? titles[type] : `Okänd händelse · ${type}`; }
export function formatJournalAmount(amount,currency) {
  if (!currency) return '—';
  if (/^[A-Z]{3}$/.test(currency)) {
    try { return new Intl.NumberFormat('sv-SE',{style:'currency',currency,maximumFractionDigits:2}).format(amount); }
    catch { /* A legacy token may not be a supported ISO currency. */ }
  }
  return `${new Intl.NumberFormat('sv-SE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(amount)} ${currency}`;
}

// The existing endpoint returns the latest 100 rows, not an accounting period.
// Keep currencies separate and never infer GGR or revenue from this sample.
export function readEconomyJournal(payload) {
  if (!payload || !Array.isArray(payload.tx) || payload.tx.length > JOURNAL_LIMIT) unavailable();
  return payload.tx.map((row, index) => {
    if (!row || typeof row.at !== 'string' || row.at.length > 40 || !Number.isFinite(Date.parse(row.at))
      || typeof row.currency !== 'string' || !row.currency.trim() || row.currency.length > 64
      || /[\u0000-\u001f\u007f]/.test(row.currency)
      || typeof row.type !== 'string' || !row.type || row.type.length > 100
      || typeof row.player_id !== 'string' || row.player_id.length > 254
      || !['number','string'].includes(typeof row.amount)
      || typeof row.amount === 'string' && !/^-?\d+(?:\.\d+)?$/.test(row.amount)) unavailable();
    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER / (100 * JOURNAL_LIMIT)) unavailable();
    return { key: String(index), at: new Date(row.at).toISOString(), playerId: row.player_id,
      type: row.type, currency: row.currency, amount };
  });
}

export function summarizeEconomyJournal(journal, {currency, days = 0, now = Date.now()} = {}) {
  if (![0,7,30].includes(days) || !Number.isFinite(now)) unavailable();
  const currencies = [...new Set(journal.map(row => row.currency))].sort();
  const selected = currencies.includes(currency) ? currency : journal[0]?.currency ?? null;
  const today = Date.parse(new Date(now).toISOString().slice(0,10) + 'T00:00:00Z');
  const cutoff = days ? today - (days - 1) * 86_400_000 : -Infinity;
  const rows = journal.filter(row => row.currency === selected && Date.parse(row.at) >= cutoff);
  const byDay = new Map(), byType = new Map();
  let credit = 0, debit = 0;
  for (const row of rows) {
    const type = journalType(row.type); byType.set(type,(byType.get(type) ?? 0) + 1);
    if (!movementTypes.has(row.type)) continue;
    const day = row.at.slice(0,10), point = byDay.get(day) ?? {day, credit:0, debit:0, count:0};
    if (row.amount >= 0) {credit += row.amount; point.credit += row.amount;}
    else {debit -= row.amount; point.debit -= row.amount;}
    point.count += 1; byDay.set(day,point);
  }
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const dates = journal.map(row => row.at).sort();
  return {currencies,currency:selected,rows,count:rows.length,credit:round(credit),debit:round(debit),net:round(credit-debit),
    daily:[...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day)).map(row=>({...row,credit:round(row.credit),debit:round(row.debit)})),
    types:[...byType].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count),
    sourceCount:journal.length,sourceFrom:dates[0] ?? null,sourceTo:dates.at(-1) ?? null};
}
