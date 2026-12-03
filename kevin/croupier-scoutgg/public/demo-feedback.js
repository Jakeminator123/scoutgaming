// Feedback from the demo (John G.'s spec section 04), one client for the builder and the in-game menu. The contract is
// root·057e's (18 Nov): POST /api/demo/feedback {email, text, context:{game, table?, ui, slug?, url}} -> 200 {ok:true};
// GET /api/demo/feedback -> {mailto} from the server's one constant. "Thanks, we got it" only on a 200; otherwise the
// visitor's mail app is opened and the address is shown, never a thanks for something that was not sent.
export const validEmail = s => /^[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+$/.test(s);

async function mailto() {
  try { const r = await fetch('/api/demo/feedback', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (typeof j.mailto === 'string' && validEmail(j.mailto)) return j.mailto; } } catch {}
  return null;
}

/** Sends it. Resolves to {sent: true} or {sent: false, mailto} (mailto may be null when the server cannot be asked). */
export async function sendFeedback({ email, text, context }) {
  try {
    const r = await fetch('/api/demo/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, text: String(text).slice(0, 1500), context }) });
    if (r.ok) return { sent: true };
  } catch {}
  const to = await mailto();
  if (to) {
    const body = `${text}\n\n--\n${Object.entries(context).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')} · from: ${email}`;
    location.href = `mailto:${to}?subject=${encodeURIComponent('AI Live Casino demo feedback')}&body=${encodeURIComponent(body)}`;
  }
  return { sent: false, mailto: to };
}

/** The result as DOM (text only, never markup): the thanks, or the fallback with a mail link. */
export function resultNodes({ sent, mailto: to }, t, email) {
  const p = document.createElement('p');
  if (sent) { p.textContent = t.thanks.replace('{email}', email); return [p]; }
  if (!to) { p.textContent = t.failed; return [p]; }   // no address to offer: never "email us at ."
  const [before, after = ''] = t.fallback.split('{address}');
  p.append(before);
  const a = document.createElement('a'); a.href = 'mailto:' + to; a.textContent = to; p.append(a);
  p.append(after);
  return [p];
}
