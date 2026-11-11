'use client';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createStudioLoginClient, StudioLoginUiError, studioLoginDestination, studioLoginReturnTo, studioPasswordToken } from '../lib/studio-login-client.mjs';
import styles from './studio-login.module.css';

type AuthBase = '/admin-app/api/auth'|'/api/auth'|'/admin-app/api/partner'|'/api/partner';
// Beskedet efter en begärd återställning är ett kvitto, inte ett fel (samma text för alla konton).
const RESET_SENT = 'Om ett aktivt konto med e-post finns skickas en återställningslänk.';
type Props = { authBase:AuthBase; returnTo?:string; token?:string|null; mode?:'login'|'set-password';fetchImpl?:typeof fetch;resetAvailable?:boolean;gameOrigin?:string };
export function StudioLogin({ authBase,returnTo,token,mode = 'login',fetchImpl,resetAvailable = false,gameOrigin }:Props) {
  const client = useMemo(() => createStudioLoginClient({authBase,fetchImpl}),[authBase,fetchImpl]);
  const [ready,setReady] = useState(false), [busy,setBusy] = useState(false), [notice,setNotice] = useState(''), [complete,setComplete] = useState(false);
  const writing = useRef(false), alive = useRef(false), passwordToken = useRef(studioPasswordToken(token));
  const partnerBase = authBase === '/admin-app/api/partner' || authBase === '/api/partner';
  const loginPath = partnerBase ? '/partner/login' : gameOrigin ? new URL('/admin/login',gameOrigin).href : '/admin/login';
  // Native auth is enabled with the canonical game policy. The game may have
  // a different public origin from standalone Studio, especially in QA.
  const gameLoginPath = gameOrigin ? new URL('/player-login',gameOrigin).href : '/player-login';
  useEffect(() => {
    alive.current = true;
    // Remove the bearer from browser history before any interactive request.
    // No token enters DOM fields, storage, navigation, or server error text.
    if (mode === 'set-password') { passwordToken.current = studioPasswordToken(token); window.history.replaceState(null,'',window.location.pathname); }
    setReady(true);
    return () => { alive.current = false; passwordToken.current = null; };
  },[mode,token]);
  async function submit(event:FormEvent<HTMLFormElement>,action:'login'|'reset-request'|'set-password') {
    event.preventDefault();
    if (!ready || !alive.current || writing.current) return;
    const form = event.currentTarget, fields = new FormData(form);
    const entered = String(fields.get('pass') || '');
    const body:Record<string,unknown> = action === 'set-password'
      ? (partnerBase ? {token:passwordToken.current,password:entered} : {token:passwordToken.current,pass:entered})
      : action === 'login' ? {user:String(fields.get('user') || '').trim(),pass:entered,returnTo:studioLoginReturnTo(returnTo)}
        : {user:String(fields.get('user') || '').trim()};
    if (action === 'set-password' && entered !== fields.get('confirm')) { setNotice('Lösenorden stämmer inte överens.'); delete body.pass; delete body.password; return; }
    writing.current = true; setBusy(true); setNotice('');
    for (const name of ['pass','confirm']) { const field = form.elements.namedItem(name); if (field instanceof HTMLInputElement) field.value = ''; }
    try {
      await client.request(action,body);
      if (!alive.current) return;
      if (action === 'login') window.location.assign(studioLoginDestination(returnTo,authBase));
      else if (action === 'set-password') { passwordToken.current = null; setComplete(true); setNotice('Lösenordet är sparat. Logga in med ditt nya lösenord.'); }
      else setNotice(RESET_SENT);
    } catch (error) { if (alive.current) setNotice(error instanceof StudioLoginUiError ? error.message : new StudioLoginUiError().message); }
    finally { delete body.pass; delete body.password; delete body.token; writing.current = false; if (alive.current) setBusy(false); }
  }
  const caption = partnerBase ? 'Partnerportalen' : 'Admin';
  const ok = complete || notice === RESET_SENT;
  const submitLabel = (idle:string,working:string) => busy ? <><span className={styles.spinner} aria-hidden="true" />{working}</> : idle;
  return <main className={styles.page}>
    <aside className={styles.art} aria-hidden="true"><div className={styles.artName}>Scout<i>/</i>gaming</div><div className={styles.artCaption}>{caption}</div></aside>
    <div className={styles.panel}><section className={styles.card} aria-busy={!ready || busy}>
      <div className={styles.brand}><span className={styles.mark} aria-hidden="true">S</span><span className={styles.wordmark}>scout<i>/</i>gaming</span></div>
      <h1>{mode === 'set-password' ? 'Välj lösenord' : 'Logga in i Scoutgaming Admin'}</h1>
      {mode === 'login' && <p className={styles.lead}>Administratörer använder samma konto och lösenord i spelet och Admin. Spelarkonton har bara åtkomst till spelet. Konton hanteras i Admin.</p>}
      {!ready && <p role="status" className={styles.loading}>Inloggningen laddas. Vänta tills formuläret är klart.</p>}
      <noscript><p className={styles.loading}>Aktivera JavaScript för att använda den säkra inloggningen.</p></noscript>
      {notice && <p role="status" className={styles.notice} data-tone={ok ? 'ok' : 'error'}>{notice}</p>}
      {mode === 'login' ? <>
        <form className={styles.form} method="post" action={`${authBase}/login`} onSubmit={event => void submit(event,'login')}>
          <label>Användarnamn eller e-post<input name="user" autoComplete="username" required maxLength={254} disabled={!ready || busy} /></label>
          <label>Lösenord<input name="pass" type="password" autoComplete="current-password" required maxLength={256} disabled={!ready || busy} /></label>
          <button type="submit" className={styles.submit} aria-busy={busy} disabled={!ready || busy}>{submitLabel('Logga in','Loggar in …')}</button>
        </form>
        {resetAvailable && <details className={styles.reset}><summary>Glömt lösenordet?</summary><form className={styles.form} method="post" action={`${authBase}/reset-request`} onSubmit={event => void submit(event,'reset-request')}>
          <label>Användarnamn eller e-post<input name="user" autoComplete="username" required maxLength={254} disabled={!ready || busy} /></label><button type="submit" className={styles.secondary} disabled={!ready || busy}>Begär återställningslänk</button>
        </form></details>}
      </> : complete ? (partnerBase
        ? <p className={styles.done}><a href="/partner/login">Logga in i partnerportalen</a></p>
        : <><p className={styles.done}><a href={gameLoginPath}>Logga in i spelet</a></p><p className={styles.foot}>Administratör? <a href={loginPath}>Logga in i Admin</a>.</p></>) : passwordToken.current ? <form className={styles.form} method="post" action={`${authBase}/set-password`} onSubmit={event => void submit(event,'set-password')}>
        <label>Nytt lösenord (8–128 tecken)<input name="pass" type="password" minLength={8} maxLength={128} autoComplete="new-password" required disabled={!ready || busy} /></label>
        <label>Upprepa lösenordet<input name="confirm" type="password" minLength={8} maxLength={128} autoComplete="new-password" required disabled={!ready || busy} /></label><button type="submit" className={styles.submit} aria-busy={busy} disabled={!ready || busy}>{submitLabel('Spara lösenord','Sparar …')}</button>
      </form> : <p role="alert" className={styles.notice}>Länken saknas eller är ogiltig. Be en administratör om en ny inbjudan eller begär återställning från <a href={loginPath}>inloggningen</a>.</p>}
    </section></div>
  </main>;
}
