'use client';
// Snabbjobbets sida, i sex namngivna steg (STEG): Foto, Namn och röst, Omfattning, Kör, Granska, Sätt vid bord.
// Läget kommer alltid ur kedjan i jobbkön (lib/snabb/client.mjs → /admin-app/api/jobs/snabb); sidan håller bara
// utkastet i de tre första stegen.
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import styles from './snabb.module.css';
import {
  SNABB_OMFATTNINGAR, SNABB_STATUS_TEXT, SnabbRequestError, cancelSnabbChain, createSnabbChain, listSnabbChains, omgorSnabbKlipp, pafyllSnabbKedja, paidCredits, tillbordSaknas,
  proceedSnabbChain, readSnabbChain, readSnabbJournal, readSnabbPlan, requestSnabbLobbyMedia, snabbAdminLinks, snabbArtifactBlob, snabbArtifactUrl, snabbNivaPris, snabbStepError,
  uploadSnabbPhoto,
  type SnabbChain, type SnabbJournal, type SnabbNivaPris, type SnabbOmfattning, type SnabbOmgorFack, type SnabbOmgorKostnad, type SnabbPlan, type SnabbStep,
} from '../../lib/snabb/client.mjs';
import { PhotoError, preparePhoto } from '../../lib/snabb/photo';

// Grund är förvalt (det spelet behöver); Utökad kan fyllas på i efterhand. Sidan skickar alltid valet till servern.
type Draft = { etikett: string; beskrivning: string; photo: { blob: Blob; url: string; small: boolean } | null; prov: boolean; omfattning: SnabbOmfattning };
const EMPTY: Draft = { etikett: '', beskrivning: '', photo: null, prov: true, omfattning: 'grund' };
const ACTIVE = new Set(['kontroll', 'pagar']);
const nf = (value: number) => new Intl.NumberFormat('sv-SE').format(value);
const usd = (credits: number) => `≈ ${nf(Math.round(credits / 100))} USD`;
const message = (cause: unknown) => (cause instanceof SnabbRequestError || cause instanceof PhotoError ? cause.message : 'Något gick fel. Försök igen.');
const minutes = (from: string | null, to?: string | null) => {
  if (!from) return null;
  const ms = (to ? Date.parse(to) : Date.now()) - Date.parse(from);
  return Number.isFinite(ms) && ms >= 0 ? Math.max(1, Math.round(ms / 60_000)) : null;
};
function chainFromUrl(): string | null {
  const value = new URLSearchParams(window.location.search).get('kedja');
  return value && /^[a-f0-9-]{36}$/.test(value) ? value : null;
}
function setUrl(kedja: string | null) {
  const url = new URL(window.location.href);
  if (kedja) url.searchParams.set('kedja', kedja); else url.searchParams.delete('kedja');
  window.history.replaceState(null, '', url);
}

export function SnabbFlow() {
  const [kedja, setKedja] = useState<string | null>(null);
  const [chain, setChain] = useState<SnabbChain | null>(null);
  const [plan, setPlan] = useState<SnabbPlan | null>(null);
  const [journals, setJournals] = useState<Record<string, SnabbJournal>>({});
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [recent, setRecent] = useState<SnabbChain[]>([]);
  // null tills listan har svarat: ingen ritning påstår att riktiga körningar är öppna eller stängda innan servern sagt det.
  const [riktigOppen, setRiktigOppen] = useState<boolean | null>(null);
  // Listan kunde inte läsas: riktiga körningar visas stängda, med ett nytt försök (listTry läser om listan).
  const [listFel, setListFel] = useState(false);
  const [listTry, setListTry] = useState(0);
  const [takMinst, setTakMinst] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [ready, setReady] = useState(false);
  const [poll, setPoll] = useState(0);
  const [planTry, setPlanTry] = useState(0);
  const fetched = useRef(new Map<string, number>());
  const planFor = useRef<string | null>(null);

  useEffect(() => { setKedja(chainFromUrl()); setReady(true); }, []);
  useEffect(() => () => { if (draft.photo) URL.revokeObjectURL(draft.photo.url); }, [draft.photo]);

  // Startvyn: de senaste kedjorna och om riktiga körningar är öppna.
  useEffect(() => {
    if (!ready || kedja) return;
    const controller = new AbortController();
    listSnabbChains({ signal: controller.signal }).then(value => { setRecent(value.kedjor); setRiktigOppen(value.riktigOppen); setListFel(false); setTakMinst(value.takMinst); setDraft(current => ({ ...current, prov: !value.riktigOppen || current.prov })); },
      () => { if (controller.signal.aborted) return; setRiktigOppen(false); setListFel(true); setDraft(current => ({ ...current, prov: true })); });
    return () => controller.abort();
  }, [ready, kedja, listTry]);
  const retryList = useCallback(() => { setListFel(false); setRiktigOppen(null); setListTry(value => value + 1); }, []);

  // Kedjan: läses om var tredje sekund medan något köas eller körs (glesare när fliken är dold).
  useEffect(() => {
    if (!kedja) { setChain(null); setPlan(null); setJournals({}); fetched.current.clear(); return; }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const value = await readSnabbChain(kedja, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setChain(value); setError('');
        if (ACTIVE.has(value.lage) || value.avbryts) timer = setTimeout(tick, document.hidden ? 15_000 : 3_000);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(message(cause));
        timer = setTimeout(tick, 10_000);
      }
    };
    void tick();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [kedja, poll]);

  // Planen och journalerna: en gång per avslutat steg, och var 15:e sekund för steget som körs.
  useEffect(() => {
    if (!chain) return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    // Planen som visas hör till kedjans aktuella planjobb. Kontrollera igen köar ett nytt: den gamla planen (kostnad,
    // det som saknades) tas bort direkt, så att Skapa dealern väntar tills den nya planen och dess kostnad har visats.
    if (plan !== null && planFor.current !== chain.planJobb) { planFor.current = null; setPlan(null); return; }
    if (chain.planJobb && chain.steg[0].status === 'klart' && plan === null) {
      // Ett misslyckat försök att läsa planen görs om efter fem sekunder (kedjan läses inte om i läget redo).
      const job = chain.planJobb;
      readSnabbPlan(job, { signal: controller.signal }).then(value => { planFor.current = job; setPlan(value); }, cause => {
        if (controller.signal.aborted) return;
        setError(message(cause)); retry = setTimeout(() => setPlanTry(value => value + 1), 5_000);
      });
    }
    // Alla kedjans jobb, även tidigare försök, så att Betalt hittills räknar allt som kostat.
    for (const job of chain.jobb ?? []) {
      const key = `${job.id}:${job.status}`, last = fetched.current.get(key);
      const running = job.status === 'running';
      if (last !== undefined && (!running || Date.now() - last < 15_000)) continue;
      if (!running && !['succeeded', 'failed', 'cancelled'].includes(job.status)) continue;
      fetched.current.set(key, Date.now());
      readSnabbJournal(job.id, { signal: controller.signal }).then(value => setJournals(current => ({ ...current, [job.id]: value })), () => fetched.current.delete(key));
    }
    return () => { controller.abort(); clearTimeout(retry); };
  }, [chain, plan, planTry]);

  const open = useCallback((id: string | null) => { setUrl(id); setKedja(id); planFor.current = null; setPlan(null); setJournals({}); fetched.current.clear(); setError(''); }, []);

  async function start() {
    if (busy) return;
    setBusy('start'); setError('');
    try {
      const foto = draft.photo ? await uploadSnabbPhoto(draft.photo.blob) : undefined;
      const created = await createSnabbChain({ etikett: draft.etikett.trim(), beskrivning: draft.beskrivning.trim() || undefined, foto, prov: draft.prov, omfattning: draft.omfattning });
      setDraft(EMPTY); open(created.kedja); setChain(created);
    } catch (cause) { setError(message(cause)); } finally { setBusy(''); }
  }
  // Skapa dealern, Kontrollera igen och Försök igen skickar omfattningen: en annan än kedjans räknar om planen (gratis).
  async function proceed(omfattning: SnabbOmfattning) {
    if (!kedja || busy) return;
    setBusy('proceed'); setError('');
    try { setChain(await proceedSnabbChain(kedja, { omfattning })); setPoll(value => value + 1); } catch (cause) { setError(message(cause)); } finally { setBusy(''); }
  }
  async function cancel() {
    if (!kedja || busy) return;
    setBusy('cancel'); setError('');
    try { setChain(await cancelSnabbChain(kedja)); setPoll(value => value + 1); } catch (cause) { setError(message(cause)); } finally { setBusy(''); }
  }

  if (!ready) return null;
  const alert = error ? <p className={styles.alert} role="alert">{error}</p> : null;
  if (!kedja) return <WhoView draft={draft} setDraft={setDraft} riktigOppen={riktigOppen} listFel={listFel} onRetryList={retryList} busy={busy === 'start'} onStart={start} alert={alert} recent={recent} onOpen={open} />;
  if (!chain) return <section className={styles.view} aria-busy="true"><p className={styles.lead}>Läser in…</p>{alert}</section>;
  const planStopped = chain.steg[0].status !== 'klart' && chain.lage === 'stoppad';
  if (chain.lage === 'kontroll' || chain.lage === 'redo' || planStopped) {
    return <SummaryView chain={chain} plan={plan} takMinst={takMinst} busy={busy === 'proceed'} onProceed={proceed} onBack={() => open(null)} alert={alert} />;
  }
  if (chain.lage === 'klar') return <DoneView chain={chain} journals={journals} onNew={() => open(null)} onQueued={value => { setChain(value); setPoll(current => current + 1); }} />;
  // Försök igen fortsätter med kedjans egen omfattning (en kedja från före nivåerna är Utökad).
  return <ProgressView chain={chain} journals={journals} busy={busy} onCancel={cancel} onRetry={() => proceed(chain.omfattning ?? 'utokad')} onNew={() => open(null)} alert={alert} />;
}

// De sex stegen som sidan visar. Foto, Namn och röst och Omfattning är utkastet i webbläsaren; Fortsätt i Omfattning
// skapar kedjan (bara den gratis kontrollen). Kör är kontrollen med kostnaden och förloppet, Granska den klara dealern
// med klippen, och Sätt vid bord länken till Admin (snabbAdminLinks). En klar riktig dealer står på Sätt vid bord
// (Granska och allt före är gjort); en klar provkörning på Granska, eftersom den inte skapar någon dealer.
const STEG = ['Foto', 'Namn och röst', 'Omfattning', 'Kör', 'Granska', 'Sätt vid bord'] as const;
function Stepper({ active }: { active: number }) {
  return <nav aria-label={`Steg ${active + 1} av ${STEG.length}: ${STEG[active]}`}>
    <ol className={styles.stepper}>{STEG.map((name, index) => <li key={name} aria-current={index === active ? 'step' : undefined} data-done={index < active ? '' : undefined}>{name}</li>)}</ol>
  </nav>;
}

function WhoView({ draft, setDraft, riktigOppen, listFel, onRetryList, busy, onStart, alert, recent, onOpen }: {
  draft: Draft; setDraft: (update: (current: Draft) => Draft) => void; riktigOppen: boolean | null; listFel: boolean; onRetryList: () => void; busy: boolean; onStart: () => void; alert: ReactNode;
  recent: SnabbChain[]; onOpen: (kedja: string) => void;
}) {
  const [del, setDel] = useState<0 | 1 | 2>(0);
  const [photoError, setPhotoError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const prepared = await preparePhoto(file);
      // Adressen skapas utanför uppdateringen (React kan köra den två gånger); den gamla släpps av SnabbFlows effekt.
      const url = URL.createObjectURL(prepared.blob);
      setDraft(current => ({ ...current, photo: { blob: prepared.blob, url, small: prepared.small } }));
    } catch (cause) { setPhotoError(message(cause)); }
  }
  const hasLook = draft.photo !== null || draft.beskrivning.trim().length > 0, hasName = draft.etikett.trim().length > 0;
  // Det som saknas för att gå vidare, i ord under den avstängda knappen.
  const missing = del === 0 ? (hasLook ? '' : 'Lägg till ett foto eller skriv en beskrivning.') : del === 1 ? (hasName ? '' : 'Skriv ett namn.') : '';
  const canStart = hasName && hasLook && !busy;
  function next() {
    if (missing) return;
    if (del < 2) setDel(current => (current + 1) as 0 | 1 | 2);
    else if (canStart) onStart();
  }
  return <section className={styles.view}>
    <Stepper active={del} />
    <form className={styles.form} onSubmit={event => { event.preventDefault(); next(); }}>
      {del === 0 && <>
        <h1 className={styles.title}>Foto</h1>
        <p className={styles.lead}>Ladda upp ett foto, skriv några ord om dealern eller gör båda.</p>
        <div className={styles.field}>
          <span>Foto</span>
          <input ref={input} className={styles.hidden} type="file" accept="image/jpeg,image/png,image/*" onChange={choose} />
          {draft.photo
            ? <div className={styles.photoChosen}>
              <img src={draft.photo.url} alt="Valt foto" />
              <div>
                <button type="button" className={styles.secondary} onClick={() => input.current?.click()}>Byt foto</button>
                <button type="button" className={styles.link} onClick={() => setDraft(current => ({ ...current, photo: null }))}>Ta bort</button>
                {draft.photo.small && <p className={styles.hint}>Fotot är litet. Ett större foto ger en bättre dealer.</p>}
              </div>
            </div>
            : <button type="button" className={styles.dropzone} onClick={() => input.current?.click()}>
              <span className={styles.dropTitle}>Välj ett foto</span>
              <span className={styles.hint}>Rakt framifrån, huvud och axlar, jämnt ljus.</span>
            </button>}
          {photoError && <p className={styles.fieldError} role="alert">{photoError}</p>}
        </div>
        <label className={styles.field}><span>Beskrivning {draft.photo ? '(valfri)' : ''}</span>
          <textarea rows={3} maxLength={2000} value={draft.beskrivning} placeholder="Till exempel: kvinna 35 år, mörkt hår i knut, vit skjorta, lugnt leende"
            onChange={event => { const value = event.target.value; setDraft(current => ({ ...current, beskrivning: value })); }} />
          <span className={styles.hint}>Utan foto görs ett porträtt ur beskrivningen. Nämn gärna kläderna.</span>
        </label>
      </>}
      {del === 1 && <>
        <h1 className={styles.title}>Namn och röst</h1>
        <label className={styles.field}><span>Namn</span>
          <input value={draft.etikett} maxLength={80} autoComplete="off" placeholder="Till exempel Anna" onChange={event => { const value = event.target.value; setDraft(current => ({ ...current, etikett: value })); }} />
        </label>
        <div className={styles.field}><span>Röst</span>
          <p className={styles.note}>Rösten väljer du i Admin, under Röst och persona, när dealern finns.</p>
        </div>
      </>}
      {del === 2 && <>
        <h1 className={styles.title}>Omfattning</h1>
        {/* Kedjan och dess plan finns först efter Fortsätt: valen visas här utan siffror, och priset för båda i Kör. */}
        <OmfattningVal valt={draft.omfattning} pris={null} onChange={omfattning => setDraft(current => ({ ...current, omfattning }))} />
        <fieldset className={styles.choice}>
          <legend>Körning</legend>
          <label><input type="radio" name="prov" checked={draft.prov} onChange={() => setDraft(current => ({ ...current, prov: true }))} /> <span>Provkörning<small>Gratis. Ingen dealer skapas i Admin.</small></span></label>
          {riktigOppen === true
            ? <label key="riktig-oppen"><input type="radio" name="prov" checked={!draft.prov} onChange={() => setDraft(current => ({ ...current, prov: false }))} /> <span>Riktig dealer<small>Kostar credits. Du ser den högsta kostnaden i nästa steg, innan något betalt startar.</small></span></label>
            : <label key="riktig-stangd" data-disabled=""><input type="radio" name="prov" disabled /> <span>Riktig dealer<small>{listFel
              ? 'Kunde inte läsa om riktiga körningar är öppna. Provkörningen går ändå.'
              : riktigOppen === false ? 'Avstängd just nu. Använd provkörningen så länge.' : 'Läser in…'}</small></span></label>}
          {listFel && <button type="button" className={styles.link} onClick={onRetryList}>Försök igen</button>}
        </fieldset>
        <p className={styles.hint}>Fortsätt kontrollerar underlaget och räknar kostnaden. Det kostar inget.</p>
      </>}
      {alert}
      <div className={styles.actions}>
        <button type="submit" className={styles.primary} disabled={Boolean(missing) || (del === 2 && !canStart)}>{busy ? 'Skickar…' : 'Fortsätt'}</button>
        {del > 0 && <button type="button" className={styles.link} onClick={() => setDel(current => (current - 1) as 0 | 1 | 2)}>Tillbaka</button>}
      </div>
      {missing && <p className={styles.missing}>{missing}</p>}
    </form>
    <RecentChains recent={recent} onOpen={onOpen} />
  </section>;
}

// Tidigare kedjor under guiden, i alla tre delstegen: de som inte är klara (kontrolleras, väntar på dig, pågår,
// stannade) öppet så att de går att återuppta; de klara, de fem senaste, under en hopfällning.
function RecentChains({ recent, onOpen }: { recent: SnabbChain[]; onOpen: (kedja: string) => void }) {
  const oppna = recent.filter(row => row.lage !== 'klar'), klara = recent.filter(row => row.lage === 'klar').slice(0, 5);
  const rows = (list: SnabbChain[]) => <ul>{list.map(row => <li key={row.kedja}>
    <button type="button" className={styles.recentRow} onClick={() => onOpen(row.kedja)}>
      <span>{row.etikett}{row.prov ? ' · prov' : ''}</span><span className={styles.chip} data-lage={row.lage}>{LAGE_TEXT[row.lage]}</span>
    </button>
  </li>)}</ul>;
  return <>
    {oppna.length > 0 && <section className={styles.recent} aria-label="Pågående">
      <h2>Pågående och väntande ({oppna.length})</h2>
      {rows(oppna)}
    </section>}
    {klara.length > 0 && <details className={styles.recent}>
      <summary>Klara ({klara.length})</summary>
      {rows(klara)}
    </details>}
  </>;
}
const LAGE_TEXT: Record<SnabbChain['lage'], string> = { kontroll: 'Kontrolleras', redo: 'Väntar på dig', pagar: 'Pågår', klar: 'Klar', stoppad: 'Stannade' };

// Klippnivåerna (packages/presentation/contracts/clip-tiers.mjs) med sidans ord: vad som ingår i varje.
const OMFATTNING: Record<SnabbOmfattning, { rubrik: string; ingar: string }> = {
  grund: { rubrik: 'Grund', ingar: 'Det spelet behöver: giv till platserna, dealerns kort, skon, vila som andas, en gest och att dealern kommer och går.' },
  utokad: { rubrik: 'Utökad', ingar: 'Allt i Grund, och fler vilor (blinkar, kliar sig), väntstunder medan spelaren tänker och underlag för tal.' },
};
/**
 * Valet Grund eller Utökad. pris kommer ur kedjans plan (snabbNivaPris); utan plan visas valen utan siffror och priset i
 * Kör. Grund kan alltid fyllas på till Utökad när dealern är klar.
 */
function OmfattningVal({ valt, pris, onChange, disabled = false }: { valt: SnabbOmfattning; pris: Record<SnabbOmfattning, SnabbNivaPris> | null; onChange: (value: SnabbOmfattning) => void; disabled?: boolean }) {
  return <>
    <fieldset className={styles.choice} disabled={disabled}>
      <legend>Omfattning</legend>
      {SNABB_OMFATTNINGAR.map(niva => <label key={niva}>
        <input type="radio" name="omfattning" value={niva} checked={valt === niva} onChange={() => onChange(niva)} />
        <span>{OMFATTNING[niva].rubrik}{niva === 'grund' ? ' (förval)' : ''}{pris && <span className={styles.price}>högst {nf(pris[niva].hogst)} credits</span>}
          <small>{pris?.[niva].fack ? `${pris[niva].fack} klipptyper. ` : ''}{OMFATTNING[niva].ingar}</small></span>
      </label>)}
    </fieldset>
    <p className={styles.hint}>{pris
      ? 'Grund kan fyllas på till Utökad senare, när dealern är klar. Då görs bara det som saknas.'
      : 'Priset för båda valen visas i nästa steg, Kör, innan något betalt startar. Grund kan fyllas på till Utökad senare, när dealern är klar.'}</p>
  </>;
}

function Portrait({ chain, journals }: { chain: SnabbChain; journals: Record<string, SnabbJournal> }) {
  const portrait = chain.steg[1].job, artifact = portrait ? journals[portrait.id]?.artifacts.find(row => /^portratt\.(png|jpg)$/.test(row.name)) : undefined;
  const src = portrait && artifact ? snabbArtifactUrl(portrait.id, artifact.name) : chain.foto ? snabbArtifactUrl(chain.kedja, `foto.${chain.foto}`) : null;
  // Utan bild: en provkörning gör inget porträtt; en riktig dealer utan foto får sitt porträtt i kedjan.
  return src ? <img className={styles.portrait} src={src} alt={`Porträtt av ${chain.etikett}`} />
    : <div className={styles.portraitEmpty}>{chain.prov ? 'Provkörningen gör inget porträtt' : 'Porträttet görs ur beskrivningen'}</div>;
}

function SummaryView({ chain, plan, takMinst, busy, onProceed, onBack, alert }: {
  chain: SnabbChain; plan: SnabbPlan | null; takMinst: number | null; busy: boolean; onProceed: (omfattning: SnabbOmfattning) => void; onBack: () => void; alert: ReactNode;
}) {
  const checking = chain.lage === 'kontroll';
  const failed = chain.lage === 'stoppad';
  const blocked = Boolean(plan && !chain.prov && plan.saknas.length);
  // Omfattningen kan bytas här tills något betalt har köats: ett byte räknar om planen (gratis), och Skapa dealern
  // kommer först när den nya planen och kostnaden visas.
  const kedjans: SnabbOmfattning = chain.omfattning ?? 'utokad';
  const [valt, setValt] = useState<SnabbOmfattning>(kedjans);
  useEffect(() => setValt(kedjans), [kedjans]);
  const pris = snabbNivaPris(plan), byt = valt !== kedjans;
  return <section className={styles.view}>
    <Stepper active={3} />
    <h1 className={styles.title}>Så här blir det</h1>
    <div className={styles.card}>
      <Portrait chain={chain} journals={{}} />
      <div>
        <p className={styles.name}>{chain.etikett}</p>
        {plan?.tolkning.dealer && <p className={styles.hint}>{plan.tolkning.dealer}</p>}
        {chain.prov && <p className={styles.badge}>Provkörning</p>}
      </div>
    </div>
    {checking && <p className={styles.lead} aria-live="polite"><span className={styles.spinner} aria-hidden="true" /> Kontrollerar och räknar kostnaden. Det kan ta upp till en minut.</p>}
    {failed && <p className={styles.alert} role="alert">{snabbStepError(chain.steg[0].job?.lastError) ?? 'Kontrollen misslyckades.'}</p>}
    <OmfattningVal valt={valt} pris={pris} disabled={checking || busy} onChange={setValt} />
    {plan && byt && <p className={styles.note} aria-live="polite">{OMFATTNING[valt].rubrik}{pris ? ` kostar högst ${nf(pris[valt].hogst)} credits (${usd(pris[valt].hogst)})` : ''}. Tryck Räkna om: planen görs om för {OMFATTNING[valt].rubrik}, gratis, och du ser kostnaden innan något betalt startar.</p>}
    {plan && !byt && <dl className={styles.facts}>
      <div><dt>Kostnad</dt><dd>{chain.prov
        ? `Inget. En riktig dealer kostar högst ${nf(plan.kostnad.hogst)} credits (${usd(plan.kostnad.hogst)}).`
        : `högst ${nf(plan.kostnad.hogst)} credits (${usd(plan.kostnad.hogst)}), troligen ${nf(plan.kostnad.forvantat)}${takMinst ? `. Kedjan stoppas innan den går över ${nf(Math.max(takMinst, plan.kostnad.hogst))} credits.` : ''}`}</dd></div>
      <div><dt>Tid</dt><dd>ungefär {plan.tid.min}–{plan.tid.max} minuter</dd></div>
      <div><dt>Det här görs</dt><dd>
        <ul className={styles.plain}>
          <li>{chain.foto ? 'Fotot blir dealerns ansikte' : 'Ett porträtt görs ur beskrivningen'}</li>
          <li>Giv till platserna, dealerns kort, till och från skon</li>
          <li>{kedjans === 'grund' ? 'Vila som bara andas, och en gest' : 'Vila som bara andas, med varianter, väntstunder och en gest, och underlag för tal'}</li>
          <li>Klippen läggs på sina platser i dealerns klippkarta</li>
          <li>{chain.prov ? 'Provkörningen skapar ingen dealer i Admin' : 'Dealern läggs in i Admin, med speltid, passning och vila'}</li>
          {!chain.prov && <li>Sedan sätter du dealern vid ett bord i Admin</li>}
        </ul>
      </dd></div>
    </dl>}
    {plan && plan.saknas.length > 0 && <div className={styles.warn}>
      <p>{chain.prov ? 'Det här saknas för en riktig körning (provkörningen går ändå):' : 'Det här saknas i drift, så en riktig körning kan inte starta än. När det finns: Kontrollera igen.'}</p>
      <ul>{plan.saknas.map(text => <li key={text}>{text}</li>)}</ul>
    </div>}
    {alert}
    <div className={styles.actions}>
      {failed
        ? <button type="button" className={styles.primary} disabled={busy} onClick={() => onProceed(valt)}>{busy ? 'Skickar…' : 'Försök igen'}</button>
        : byt
          ? <button type="button" className={styles.primary} disabled={busy || checking} onClick={() => onProceed(valt)}>{busy ? 'Räknar om…' : 'Räkna om'}</button>
          : blocked
            ? <button type="button" className={styles.primary} disabled={busy} onClick={() => onProceed(valt)}>{busy ? 'Kontrollerar…' : 'Kontrollera igen'}</button>
            : <button type="button" className={styles.primary} disabled={busy || checking || !plan} onClick={() => onProceed(valt)}>{busy ? 'Startar…' : 'Skapa dealern'}</button>}
      <button type="button" className={styles.link} onClick={onBack}>Börja om</button>
    </div>
    {!checking && plan && !chain.prov && !blocked && !byt && <p className={styles.hint}>Inget betalt startar förrän du trycker Skapa dealern.</p>}
  </section>;
}

// Stegens text på sidan. Kedjans egna texter (packages/studio-registry) är skrivna för drift; de här är för den som gör dealern.
const STEG_TEXT: Partial<Record<SnabbStep['steg'], string>> = {
  plan: 'Fotot och beskrivningen läses och kostnaden räknas.',
  klippkarta: 'Klippen läggs på sina platser i dealerns klippkarta.',
  import: 'Dealern läggs in i Admin med klippen, och speltid och passning mäts.',
};
function StepRow({ step, journal, prov }: { step: SnabbStep; journal: SnabbJournal | undefined; prov: boolean }) {
  const job = step.job, running = job?.status === 'running';
  const now = running ? job?.progress?.steps.filter(row => row.status === 'running').at(-1)?.label : null;
  const spent = minutes(job?.startedAt ?? null, running ? null : job?.finishedAt);
  const failure = step.status === 'fel' || step.status === 'avbrutet' ? snabbStepError(job?.lastError) : null;
  return <li className={styles.step} data-status={step.status}>
    <span className={styles.dot} aria-hidden="true" />
    <div className={styles.stepBody}>
      <div className={styles.stepHead}><span className={styles.stepTitle}>{step.rubrik}</span>
        <span className={styles.chip} data-status={step.status}>{step.avbryts ? 'Avbryts' : SNABB_STATUS_TEXT[step.status]}</span></div>
      <p className={styles.hint}>{STEG_TEXT[step.steg] ?? step.text}</p>
      {running && <p className={styles.now}>{now ? `Nu: ${now}` : 'Startar'}{spent ? ` · ${spent} min` : ''}</p>}
      {/* En provkörnings sammanfattningar är driftens noter (vad som hoppades över); sidans rubrik säger redan det. */}
      {!prov && !running && step.status === 'klart' && journal?.summary && <p className={styles.hint}>{journal.summary}</p>}
      {failure && <p className={styles.fieldError}>{failure}</p>}
    </div>
  </li>;
}

function VideoPreview({ jobId, name, label }: { jobId: string; name: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let made: string | null = null;
    snabbArtifactBlob(jobId, name, { signal: controller.signal }).then(blob => { made = URL.createObjectURL(blob); setUrl(made); }, () => {});
    return () => { controller.abort(); if (made) URL.revokeObjectURL(made); };
  }, [jobId, name]);
  return url ? <video className={styles.clip} src={url} muted loop autoPlay playsInline aria-label={label} /> : null;
}

function Previews({ chain, journals }: { chain: SnabbChain; journals: Record<string, SnabbJournal> }) {
  const dealer = chain.steg[2].job, files = dealer ? journals[dealer.id]?.artifacts ?? [] : [];
  const reference = dealer && files.some(row => row.name === 'referensbild.png');
  const rest = dealer && files.some(row => row.name === 'vila.mp4');
  // Dealer kommer in / går ut i helfigur (grön skärm, 16:9): visas när dealersteget levererade dem.
  const scen = (['till-bord.mp4', 'fran-bord.mp4'] as const).filter(name => files.some(row => row.name === name));
  return <div className={styles.previews}>
    <Portrait chain={chain} journals={journals} />
    {reference && dealer && <img className={styles.portrait} src={snabbArtifactUrl(dealer.id, 'referensbild.png')} alt={`${chain.etikett} vid bordet`} />}
    {rest && dealer && <VideoPreview jobId={dealer.id} name="vila.mp4" label={`${chain.etikett} i vila`} />}
    {dealer && scen.map(name => <VideoPreview key={name} jobId={dealer.id} name={name} label={`${chain.etikett} ${name === 'till-bord.mp4' ? 'kommer in' : 'går ut'}`} />)}
  </div>;
}

function ProgressView({ chain, journals, busy, onCancel, onRetry, onNew, alert }: {
  chain: SnabbChain; journals: Record<string, SnabbJournal>; busy: string; onCancel: () => void; onRetry: () => void; onNew: () => void; alert: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const stopped = chain.lage === 'stoppad';
  const paid = paidCredits(Object.values(journals));
  const cancelled = chain.steg.some(row => row.status === 'avbrutet' && row.job?.lastError === 'studio_job_cancelled');
  return <section className={styles.view}>
    <Stepper active={3} />
    {chain.prov && <p className={styles.badge}>Provkörning</p>}
    <h1 className={styles.title}>{stopped ? (cancelled ? 'Avbrutet' : 'Stannade') : `${chain.etikett} skapas`}</h1>
    <p className={styles.lead}>{stopped
      ? 'Det som redan är klart finns kvar och betalas inte igen. Försök igen fortsätter från steget som stannade.'
      : 'Du kan stänga sidan. Allt fortsätter av sig självt, och adressen tar dig tillbaka hit.'}</p>
    <Previews chain={chain} journals={journals} />
    <OmgorStatus chain={chain} />
    <ol className={styles.steps}>{chain.steg.map(step => <StepRow key={step.steg} step={step} journal={step.job ? journals[step.job.id] : undefined} prov={chain.prov} />)}</ol>
    {!chain.prov && <p className={styles.hint}>Betalt hittills: {nf(paid)} credits{chain.tak ? ` av högst ${nf(chain.tak)}` : ''}.</p>}
    {alert}
    <div className={styles.actions}>
      {stopped
        ? <><button type="button" className={styles.primary} disabled={Boolean(busy)} onClick={onRetry}>{busy === 'proceed' ? 'Skickar…' : 'Försök igen'}</button>
          <button type="button" className={styles.link} onClick={onNew}>Gör en ny dealer</button></>
        : asking
          ? <div className={styles.confirm} role="group" aria-label="Bekräfta avbrytning">
            <p>Avbryta? Det som redan är betalt och klart finns kvar.</p>
            <button type="button" className={styles.danger} disabled={Boolean(busy) || chain.avbryts} onClick={() => { setAsking(false); onCancel(); }}>Ja, avbryt</button>
            <button type="button" className={styles.secondary} onClick={() => setAsking(false)}>Fortsätt</button>
          </div>
          : <button type="button" className={styles.secondary} disabled={Boolean(busy) || chain.avbryts} onClick={() => setAsking(true)}>{chain.avbryts ? 'Avbryts…' : 'Avbryt'}</button>}
    </div>
  </section>;
}

// Den senaste omgörningen (ett eller flera klipp): vad som görs om och hur det gick. Klippkartan och importen efter den
// står i stegen nedanför.
const OMGOR_STATUS: Record<string, string> = { queued: 'Väntar', running: 'Görs nu', succeeded: 'Klar', failed: 'Misslyckades', cancelled: 'Avbruten' };
function OmgorStatus({ chain }: { chain: SnabbChain }) {
  const omgor = chain.omgor;
  if (!omgor) return null;
  const failure = ['failed', 'cancelled'].includes(omgor.status) ? snabbStepError(omgor.lastError) : null;
  return <div className={styles.note} aria-live="polite">
    <p><strong>Görs om:</strong> {omgor.klipp.map(row => row.rubrik).join(', ')} · {OMGOR_STATUS[omgor.status] ?? omgor.status}</p>
    {omgor.status === 'succeeded' && <p className={styles.hint}>Godkända klipp läggs in i dealerns klippkarta som utkast. Ett klipp som inte blev godkänt ligger kvar som förut.</p>}
    {failure && <p className={styles.fieldError}>{failure}</p>}
  </div>;
}

// Gör om eller lägg till ett klipp i taget: välj fack, se kostnaden, skicka. Inget betalt startar före Skicka.
// Dealer kommer in / går ut är alltid med; ett par som inte godkändes visas som saknat (saknas, ur DoneView) och kan
// göras om här.
function OmgorPanel({ chain, saknas, onQueued }: { chain: SnabbChain; saknas: string[] | null; onQueued: (chain: SnabbChain) => void }) {
  const [valt, setValt] = useState<SnabbOmgorFack | null>(null);
  const [kostnad, setKostnad] = useState<SnabbOmgorKostnad | null>(null);
  const [busy, setBusy] = useState('');
  const [fel, setFel] = useState('');
  const fack = chain.omgorFack ?? [];
  if (!fack.length) return null;
  const grupper = chain.omgorGrupper ?? { vila: 'Vila och gester', bordet: 'Till och från bordet', giv: 'Giv och kort' };
  async function choose(row: SnabbOmgorFack) {
    if (busy) return;
    setValt(row); setKostnad(null); setFel(''); setBusy('pris');
    try { setKostnad((await omgorSnabbKlipp(chain.kedja, { klipp: [row.klipp] })).kostnad); }
    catch (cause) { setFel(message(cause)); setValt(null); } finally { setBusy(''); }
  }
  async function send() {
    if (!valt || busy) return;
    setBusy('skicka'); setFel('');
    try { const result = await omgorSnabbKlipp(chain.kedja, { klipp: [valt.klipp], send: true }); setValt(null); setKostnad(null); if (result.kedja) onQueued(result.kedja); }
    catch (cause) { setFel(message(cause)); } finally { setBusy(''); }
  }
  return <div className={styles.recent}>
    <p className={styles.hint}>Välj ett klipp. Bara det klippet görs om, och resten av dealern är kvar som den är. En gest som saknas läggs till.</p>
    {saknas?.length ? <p className={styles.alert} role="status">Dealern {saknas.length === 2 ? 'kommer in och går ut' : saknas[0] === 'till bord' ? 'kommer in' : 'går ut'} saknas. Gör om det under Till och från bordet.</p> : null}
    {valt && <div className={styles.confirm} role="group" aria-label="Bekräfta">
      <p>{valt.rubrik}: {kostnad ? `kostar högst ${nf(kostnad.hogst)} credits (${usd(kostnad.hogst)})` : 'räknar kostnaden…'}</p>
      <button type="button" className={styles.primary} disabled={!kostnad || Boolean(busy)} onClick={send}>{busy === 'skicka' ? 'Skickar…' : 'Skicka'}</button>
      <button type="button" className={styles.secondary} disabled={busy === 'skicka'} onClick={() => { setValt(null); setKostnad(null); }}>Avbryt</button>
    </div>}
    {fel && <p className={styles.alert} role="alert">{fel}</p>}
    {(Object.keys(grupper) as SnabbOmgorFack['grupp'][]).map(grupp => {
      const rows = fack.filter(row => row.grupp === grupp);
      return rows.length ? <details key={grupp} open={grupp !== 'giv'}>
        <summary>{grupper[grupp]}</summary>
        <ul>{rows.map(row => <li key={row.klipp}>
          <button type="button" className={styles.recentRow} disabled={Boolean(busy)} aria-pressed={valt?.klipp === row.klipp} onClick={() => choose(row)}>
            <span>{row.rubrik}</span>{row.klipp === 'tillbord' && saknas?.length ? <span className={styles.chip} data-status="fel">Saknas</span> : null}<span className={styles.chip}>Gör om</span>
          </button>
        </li>)}</ul>
      </details> : null;
    })}
    <p className={styles.hint}>Ett klipp tar du bort i Admin, i dealerns klippkarta.</p>
  </div>;
}

// Fyll på en klar Grund-dealer till Utökad (kedjans pafyllning), som gör om-knapparna: knappen visar kedjans pris, ett klick
// hämtar priset utan att något köas (pafyllSnabbKedja utan bekraftad), och först Bekräfta köar påfyllningen.
function PafyllPanel({ chain, onQueued }: { chain: SnabbChain; onQueued: (chain: SnabbChain) => void }) {
  const [oppen, setOppen] = useState(false);
  const [kostnad, setKostnad] = useState<SnabbOmgorKostnad | null>(null);
  const [busy, setBusy] = useState('');
  const [fel, setFel] = useState('');
  const pafyllning = chain.pafyllning;
  // En påfyllning som redan är köad eller klar visas i OmgorStatus; workern gör ändå bara det som dealern saknar.
  const fylld = chain.omgor && chain.omgor.klipp.some(row => row.klipp.startsWith('niva:')) && !['failed', 'cancelled'].includes(chain.omgor.status);
  if (!pafyllning?.kan || fylld) return null;
  async function ask() {
    if (busy) return;
    setOppen(true); setKostnad(null); setFel(''); setBusy('pris');
    try { setKostnad((await pafyllSnabbKedja(chain)).kostnad); }
    catch (cause) { setFel(message(cause)); setOppen(false); } finally { setBusy(''); }
  }
  async function confirm() {
    if (!kostnad || busy) return;
    setBusy('skicka'); setFel('');
    try { const result = await pafyllSnabbKedja(chain, { bekraftad: true }); setOppen(false); setKostnad(null); if (result.kedja) onQueued(result.kedja); }
    catch (cause) { setFel(message(cause)); } finally { setBusy(''); }
  }
  const delar = pafyllning.delar.map(row => row.rubrik).join(', ');
  return <div className={styles.recent}>
    <p className={styles.hint}>{chain.etikett} är gjord med Grund. Utökad lägger till {delar || 'det som Utökad har utöver Grund'}. Bara det som dealern saknar görs.</p>
    {oppen
      ? <div className={styles.confirm} role="group" aria-label="Bekräfta påfyllningen">
        <p>Fyll på till Utökad: {kostnad ? `kostar högst ${nf(kostnad.hogst)} credits (${usd(kostnad.hogst)}), troligen ${nf(kostnad.forvantat)}.` : 'räknar kostnaden…'}</p>
        <button type="button" className={styles.primary} disabled={!kostnad || Boolean(busy)} onClick={confirm}>{busy === 'skicka' ? 'Skickar…' : 'Bekräfta'}</button>
        <button type="button" className={styles.secondary} disabled={busy === 'skicka'} onClick={() => { setOppen(false); setKostnad(null); }}>Avbryt</button>
      </div>
      : <button type="button" className={styles.secondary} disabled={Boolean(busy)} onClick={ask}>Fyll på till Utökad · högst {nf(pafyllning.kostnad.hogst)} credits</button>}
    {fel && <p className={styles.alert} role="alert">{fel}</p>}
  </div>;
}

function DoneView({ chain, journals, onNew, onQueued }: { chain: SnabbChain; journals: Record<string, SnabbJournal>; onNew: () => void; onQueued: (chain: SnabbChain) => void }) {
  const links = snabbAdminLinks(chain.namn);
  const paid = paidCredits(Object.values(journals));
  const dealerJob = chain.steg[2]?.job, saknas = dealerJob ? tillbordSaknas(journals[dealerJob.id]) : null;
  // Lobbybild och lobbyloop härleds ur grundloopen av Admins automatiska väg; den behöver sessionen, så sidan ber om det.
  const [lobby, setLobby] = useState<'' | 'klar' | 'fel'>('');
  useEffect(() => {
    if (chain.prov) return;
    const controller = new AbortController();
    requestSnabbLobbyMedia(chain.namn, { signal: controller.signal })
      .then(value => setLobby((value as { status?: string } | null)?.status === 'current' ? 'klar' : 'fel'), () => { if (!controller.signal.aborted) setLobby('fel'); });
    return () => controller.abort();
  }, [chain.namn, chain.prov]);
  // Gör om ett klipp fälls ut av sig själv en gång, när något saknas eller en omgörning körs; sedan styr den som
  // granskar (inget open-värde i ritningen, så att en ny kedjeläsning inte fäller ihop den).
  const redo = useRef<HTMLDetailsElement>(null), redoOpened = useRef(false);
  const redoFirst = Boolean(saknas?.length) || Boolean(chain.omgor && ['queued', 'running'].includes(chain.omgor.status));
  useEffect(() => {
    if (!redoFirst || redoOpened.current || !redo.current) return;
    redo.current.open = true; redoOpened.current = true;
  }, [redoFirst, chain.omgorFack?.length]);
  const klara = chain.steg.filter(step => step.status === 'klart').length;
  const steps = <ol className={styles.steps}>{chain.steg.map(step => <StepRow key={step.steg} step={step} journal={step.job ? journals[step.job.id] : undefined} prov={chain.prov} />)}</ol>;
  if (chain.prov) {
    return <section className={styles.view}>
      <Stepper active={4} />
      <p className={styles.badge}>Provkörning</p>
      <h1 className={styles.title}>Provkörningen gick igenom</h1>
      <p className={styles.lead}>Alla steg provades utan kostnad. Ingen dealer skapades i Admin.</p>
      <div className={styles.actions}><button type="button" className={styles.primary} onClick={onNew}>Gör en ny dealer</button></div>
      <Previews chain={chain} journals={journals} />
      {steps}
    </section>;
  }
  // Nästa steg (Sätt vid bord) och Admin först; klippen att granska under; gör-om och stegen fällda.
  return <section className={styles.view}>
    <Stepper active={5} />
    <h1 className={styles.title}>{chain.etikett} är klar</h1>
    <p className={styles.lead}>{chain.etikett} finns i Admin med {chain.omfattning === 'grund'
      ? 'det spelet behöver: giv till platserna, dealerns kort, till och från skon, vila och en gest'
      : 'alla klipp: giv till platserna, dealerns kort, till och från skon och vila med varianter'}.{paid > 0 ? ` Kostnad: ${nf(paid)} credits.` : ''}</p>
    <div className={styles.actions}>
      <a className={styles.primary} href={links.spelbord}>Sätt dealern vid ett bord</a>
      <a className={styles.link} href={links.dealer}>Öppna dealern i Admin</a>
    </div>
    <PafyllPanel chain={chain} onQueued={onQueued} />
    <Previews chain={chain} journals={journals} />
    {lobby && <p className={styles.hint}>{lobby === 'klar' ? 'Lobbybild och lobbyloop är gjorda ur vilan.' : 'Lobbybild och lobbyloop kunde inte göras nu; de görs när dealern sparas i Admin.'}</p>}
    <OmgorStatus chain={chain} />
    {(chain.omgorFack?.length ?? 0) > 0 && <details ref={redo} className={styles.redo}>
      <summary>Gör om ett klipp</summary>
      <OmgorPanel chain={chain} saknas={saknas} onQueued={onQueued} />
    </details>}
    <details className={styles.redo}>
      <summary>Stegen ({klara} av {chain.steg.length} klara)</summary>
      {steps}
    </details>
    <div className={styles.actions}><button type="button" className={styles.link} onClick={onNew}>Gör en ny dealer</button></div>
  </section>;
}
