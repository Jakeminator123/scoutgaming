'use client';

// Nytt bolag. Admins CSP stoppar vanliga formulär, så skickandet sker med fetch. Nästa steg är Dealers och scener.
import { useRef, useState, type FormEvent } from 'react';
import { Btn, Card, Note } from '../portal/ui';
import { companyPageHref } from './admin-companies.mjs';
import { companyFormProblem, createCompany } from './company-create-flow.mjs';
import { suggestOperatorSlug } from './company-rules.mjs';
import { useLeaveGuard } from './leave-guard';
import './admin-companies.css';

export function CompanyNewForm() {
  const [name, setName] = useState(''), [slug, setSlug] = useState(''), [slugEdited, setSlugEdited] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  const release = useLeaveGuard(Boolean(name.trim() || slug.trim()) || busy);
  const problem = companyFormProblem({ name, slug });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || problem) return;
    pending.current = true; setBusy(true); setError('');
    const result = await createCompany({ name, slug });
    if (result.ok) { release(); window.location.assign(companyPageHref(result.operator.id, 'urval')); return; }
    pending.current = false; setBusy(false); setError(result.error);
  }

  return <Card><form className="stack" aria-label="Nytt bolag" aria-busy={busy} onSubmit={event => void submit(event)}>
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    <div className="field"><label htmlFor="company-name">Bolagsnamn</label>
      <input id="company-name" className="input" value={name} disabled={busy} autoComplete="organization" maxLength={120} required
        onChange={event => { setName(event.target.value); if (!slugEdited) setSlug(suggestOperatorSlug(event.target.value)); }} /></div>
    <div className="field"><label htmlFor="company-slug">Adressnamn</label>
      <input id="company-slug" className="input" value={slug} disabled={busy} autoComplete="off" spellCheck={false} maxLength={63} required
        onChange={event => { setSlugEdited(true); setSlug(event.target.value); }} />
      <span className="hint">/partner/{slug || 'bolagsnamn'}</span></div>
    {slug.trim() && problem ? <Note tone="warn">{problem}</Note> : null}
    <p className="small muted">Standardrollerna skapas automatiskt. Nästa steg är att ge bolaget dealers och scener.</p>
    <div className="actions end"><Btn type="submit" tone="primary" disabled={busy || Boolean(problem)}>{busy ? 'Skapar…' : 'Skapa bolag'}</Btn></div>
  </form></Card>;
}
