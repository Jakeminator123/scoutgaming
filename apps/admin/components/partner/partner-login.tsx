'use client';

import { useState, type FormEvent } from 'react';
import { partnerLoginReturnTo } from '../../lib/partner-login-return.mjs';
import styles from '../studio-login.module.css';

type AuthBase = '/api/partner' | '/admin-app/api/partner';

function noticeFor(status: number) {
  if (status === 401 || status === 400) return 'Inloggningen kunde inte verifieras. Scoutgamings personal loggar in i Admin via länken nedan.';
  if (status === 429) return 'För många försök. Vänta 15 minuter och försök igen.';
  if (status === 403) return 'Inloggningen måste göras från Partnerportalen.';
  return 'Inloggningstjänsten är tillfälligt otillgänglig.';
}

// Internal administrators sign in through the N1 login, which returns them to
// the requested partner view with their existing N1 rights. This form never mints a
// session for them; it stays limited to operator staff.
export function internalLoginHref(authBase: AuthBase, returnTo?: string) {
  return `/admin/login?returnTo=${encodeURIComponent(partnerLoginReturnTo(returnTo))}`;
}

export function PartnerLogin({ authBase, returnTo }: { authBase: AuthBase; returnTo?: string }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const user = String(fields.get('user') || '').trim();
    const pass = String(fields.get('pass') || '');
    const password = form.elements.namedItem('pass');
    if (password instanceof HTMLInputElement) password.value = '';
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(`${authBase}/login`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ user, pass }),
      });
      if (!response.ok) {
        setNotice(noticeFor(response.status));
        return;
      }
      window.location.assign(partnerLoginReturnTo(returnTo));
    } catch {
      setNotice(noticeFor(503));
    } finally {
      setBusy(false);
    }
  }

  // Samma sida som Admins inloggning (studio-login.module.css): märket, rubriken, fälten under varandra och
  // länken för Scoutgamings personal nedtonad längst ned. Bolagets namn visas inte: en utloggad besökare får
  // inte veta om ett bolag finns.
  return <main className={styles.page}>
    <aside className={styles.art} aria-hidden="true"><div className={styles.artName}>Scout<i>/</i>gaming</div><div className={styles.artCaption}>Partnerportalen</div></aside>
    <div className={styles.panel}><section className={styles.card} aria-busy={busy}>
      <div className={styles.brand}><span className={styles.mark} aria-hidden="true">S</span><span className={styles.wordmark}>scout<i>/</i>gaming</span></div>
      <h1>Logga in i Partnerportalen</h1>
      <p className={styles.lead}>Bolagets team loggar in med sitt konto.</p>
      <noscript><p className={styles.loading}>Aktivera JavaScript för att använda den säkra inloggningen.</p></noscript>
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      <form className={styles.form} method="post" action={`${authBase}/login`} onSubmit={event => void submit(event)}>
        <label>Användarnamn eller e-post<input name="user" autoComplete="username" required maxLength={254} disabled={busy} /></label>
        <label>Lösenord<input name="pass" type="password" autoComplete="current-password" required maxLength={256} disabled={busy} /></label>
        <button type="submit" className={styles.submit} aria-busy={busy} disabled={busy}>{busy ? <><span className={styles.spinner} aria-hidden="true" />Loggar in …</> : 'Logga in'}</button>
      </form>
      <p className={styles.foot}>Scoutgamings personal: <a href={internalLoginHref(authBase, returnTo)}>Logga in i Admin</a></p>
    </section></div>
  </main>;
}
