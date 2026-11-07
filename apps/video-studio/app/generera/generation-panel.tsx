'use client';

// Generering med Runway som en fristående panel. /generera renderar bara den; studion
// (/scen) dockar in den med förval: recept, referenser, vald plats/fack, bord, dealer och variant.
// Planera visar exakt payload och uppskattning; Skicka kräver en bekräftelse med kostnad.
// Använd: bakgrund, bord, stol och loop blir koordinatutkast (/api/runway/jobs/<id>/use); ett
// dealerklipp läggs i dealerfilen under sitt fack med variant och poser (POST /generera/anvand).
// På webben (web) ligger journalen och resultaten i studions lager, och panelen visar dagens förbrukning
// (och taket när SKAPA_RUNWAY_DAILY_CREDITS är satt).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clipFileName, dealerKeyframes, keyframeReferences, publicRecipes, variantPoses, type PublicRecipe, type RecipeEstimate } from '../../lib/runway/recipes.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import styles from './generation-panel.module.css';

export type GenerationPanelProps = {
  /** Förvalt recept, t.ex. "table-image". */
  recipeId?: string;
  /** Förvalda referenser per referensfack i receptet, som sökvägar i workspace/media. */
  references?: Record<string, string[]>;
  /** Valt fack i klippkartan, t.ex. "deal.player.centre/box2". */
  slot?: string;
  /** Vald plats "1"–"7" eller "dealer"; blir givfacket när inget fack anges. */
  target?: string;
  /** Bordsfil (coordinates/tables/<id>.json) för kortmål. */
  tableId?: string;
  /** Dealerfil (coordinates/dealers/<id>.json) för kortmål. */
  dealerId?: string;
  view?: 'desktop' | 'mobile';
  /** Dealerklippets variant: base, i, v eller iv (klippkartans poskedja). */
  variant?: string;
  /** Dealerns posbilder (VILA = reference, REDO = redoReference). Med dem väljer panelen nyckelbilderna
   *  igen när fack eller variant ändras i panelen. */
  poseImages?: { VILA: string | null; REDO: string | null };
  /** Dockad i studion: utan sidhuvud. */
  compact?: boolean;
  /** På webben: journal och media i lagret, nyckeln i tjänstens miljö, dagens förbrukning visas. */
  web?: boolean;
  /** Ett koordinatutkast skapades, eller ett klipp lades i dealerfilen, med Använd. */
  onUse?: (draft: UsedDraft) => void;
  /** Ett jobb ändrade status. */
  onJobChange?: (job: JobView) => void;
};

/** Svaret från Använd: koordinatfilen, och för ett dealerklipp även fack, sökväg och variant. */
export type UsedDraft = { id: string; file: string; kind?: 'dealer'; slot?: string; path?: string; variant?: string | null; poses?: { start: string; end: string }; frames?: number; added?: boolean };
type Reference = { path: string; origin: string; contentType: string | null; bytes: number };
type Budget = { date: string; limit: number | null; limitSource: 'unset' | 'env' | 'invalid'; used: number; remaining: number | null };
type Status = { mode?: 'local' | 'web'; configured: boolean; source: string | null; tools: { ffmpeg: boolean; ffprobe: boolean } | null; budget?: Budget | null };
type Derived = { kind: string; as: string; path: string; note: string };
export type JobView = {
  jobId: string; journal: string; recipe: { id: string; version: number } | null; recipeLabel: string; model: string | null;
  slot: { id: string; label: string } | null; createdAt: string | null; estimate: RecipeEstimate | null; requestSha256: string;
  status: string; statusLabel: string; canSubmit: boolean; canLink: boolean; canUse: boolean;
  submit: { status: string; taskId: string | null; error: { message: string } | null } | null;
  task: { status: string; progress: number | null; failure: string } | null;
  result: { path: string; file: string; contentType: string; width: number; height: number; v3: { status: string } } | null;
  derived: Derived[]; requestText?: string; pollError?: string | null;
};
type Planned = { jobId: string; requestSha256: string; requestText: string; estimate: RecipeEstimate; request: { derived: Derived[] } };

const RECIPES = publicRecipes();
const ACTIVE = new Set(['submitted', 'pending', 'throttled', 'running', 'succeeded']);
/** Ett hämtat dealerklipp med fack (inte ett helt block) kan läggas i dealerfilen. */
const isClipJob = (job: JobView) => Boolean(RECIPES.find(row => row.id === job.recipe?.id)?.output.dealerClip);
const canUseClip = (job: JobView) => isClipJob(job) && job.status === 'done' && Boolean(job.result) && Boolean(job.slot) && job.slot?.id !== 'block';
const DEAL_SLOTS = ['left/box0', 'left/box1', 'centre/box2', 'centre/box3', 'centre/box4', 'right/box5', 'right/box6'];
const V3_LABELS: Record<string, string> = { passed: 'V3: godkänd', unverified: 'V3: ej verifierad', failed: 'V3: avviker' };
const credits = new Intl.NumberFormat('sv-SE');
const usd = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const time = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' });

// GET /skapa/api/media/<sökväg i workspace/media> (lib/coordinates/routes.mjs).
const mediaUrl = (path: string) => skapaUrl(`/api/media/${path.split('/').map(encodeURIComponent).join('/')}`);

const slotForTarget = (target?: string) => (target === 'dealer' ? 'deal.dealer/dealer-up'
  : target && /^[1-7]$/.test(target) ? `deal.player.${DEAL_SLOTS[Number(target) - 1]}` : undefined);

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? 'GET', cache: 'no-store',
    headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Fel ${response.status}`);
  return data as T;
}

function estimateText(estimate: RecipeEstimate) {
  return `≈ ${credits.format(estimate.credits)} credits (${usd.format(estimate.usd)}) · ${estimate.label}`;
}

/** Dagens förbrukning på webben: alltid antalet, taket bara när det är satt (UTC-dygn). */
function budgetText(budget: Budget) {
  if (budget.limitSource === 'invalid') return `I dag: ${credits.format(budget.used)} credits · taket är felaktigt satt, inget skickas`;
  return `I dag: ${credits.format(budget.used)}${budget.limit !== null ? ` av ${credits.format(budget.limit)}` : ''} credits`;
}
/** Skulle jobbet passera dagens tak? Servern avgör ändå (429). */
const overBudget = (budget: Budget | null | undefined, estimate: RecipeEstimate | null) =>
  Boolean(budget && (budget.limitSource === 'invalid' || (budget.limit !== null && estimate && budget.used + estimate.credits > budget.limit)));

type Form = { model: string; ratio: string; duration: string; seed: string; slot: string; fields: Record<string, string>; refs: Record<string, string[]> };

/** Referensfack som modellen tar (t.ex. sista bildrutan bara för wan3). */
const refAllowed = (rule: PublicRecipe['references'][number], model: string) => !rule.models || rule.models.includes(model);

function initialForm(recipe: PublicRecipe, props: GenerationPanelProps): Form {
  const fields: Record<string, string> = {};
  for (const field of recipe.fields) fields[field.id] = field.default ?? '';
  if (props.tableId && 'table' in fields) fields.table = props.tableId;
  if (props.dealerId && 'dealer' in fields) fields.dealer = props.dealerId;
  if (props.view && 'view' in fields) fields.view = props.view;
  const wanted = props.slot ?? slotForTarget(props.target);
  const slot = recipe.slots?.some(row => row.id === wanted) ? wanted! : recipe.defaultSlot ?? '';
  if (props.variant && 'variant' in fields && recipe.fields.find(field => field.id === 'variant')?.options?.some(option => option.value === props.variant)) {
    fields.variant = slot && slot !== 'block' && variantPoses(slot, props.variant) ? props.variant : 'base';
  }
  // Ett fack som kräver första och sista bildruta (giv, vändning, skon) får den modell som tar en sista bildruta.
  const lastRule = recipe.references.find(rule => rule.models?.length);
  const needsLast = recipe.slots?.find(row => row.id === slot)?.lastFrame;
  const model = needsLast && lastRule?.models?.some(m => recipe.models.includes(m)) ? lastRule.models.find(m => recipe.models.includes(m))! : recipe.defaultModel ?? '';
  const refs: Record<string, string[]> = {};
  for (const rule of recipe.references) refs[rule.id] = refAllowed(rule, model) ? (props.references?.[rule.id] ?? []).slice(0, rule.max) : [];
  return { model, ratio: recipe.ratios[model]?.[0] ?? '', duration: String(recipe.durations?.[model]?.[0] ?? ''), seed: '', slot, fields, refs };
}

/** Dealerklippets namn efter Använd, som klippkartan (clip-naming.mjs): t.ex. palma-man_pos3-iv.mp4. */
function ClipName({ form }: { form: Form }) {
  const dealer = form.fields.dealer, variant = form.fields.variant || 'base';
  if (!form.slot || form.slot === 'block') return <p className={styles.hint}>Ett helt block får inget klippnamn; Använd kräver ett fack.</p>;
  const poses = variantPoses(form.slot, variant);
  if (!poses) return <p className={styles.hint}>Facket har inte varianten {variant}.</p>;
  const name = dealer ? clipFileName(dealer, form.slot, variant) : null;
  return <p className={styles.hint}>Poskedja {poses.start} → {poses.end}. {name
    ? <>Använd lägger klippet som <code>dealers/{dealer}/clips/{name}.mp4</code> i coordinates/dealers/{dealer}.json.</>
    : 'Välj dealerfil för att kunna använda klippet.'}</p>;
}

export function GenerationPanel(props: GenerationPanelProps) {
  const { compact = false, onUse, onJobChange } = props;
  const startRecipe = RECIPES.find(row => row.id === props.recipeId) ?? RECIPES[0];
  const [recipeId, setRecipeId] = useState(startRecipe.id);
  const recipe = useMemo(() => RECIPES.find(row => row.id === recipeId) ?? RECIPES[0], [recipeId]);
  const [form, setForm] = useState<Form>(() => initialForm(startRecipe, props));
  const [status, setStatus] = useState<Status | null>(null);
  const [references, setReferences] = useState<Reference[]>([]);
  const [coordinates, setCoordinates] = useState<{ tables: string[]; dealers: string[] }>({ tables: [], dealers: [] });
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [selected, setSelected] = useState<JobView | null>(null);
  const [planned, setPlanned] = useState<Planned | null>(null);
  const [confirming, setConfirming] = useState<{ jobId: string; requestSha256: string; estimate: RecipeEstimate | null; label: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [linkTask, setLinkTask] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  // Läget följer sidan (servern vet det); statusens mode gäller när panelen används utan prop.
  const web = props.web ?? status?.mode === 'web';
  /** Var en fil ligger: lokalt under workspace/media, på webben som logisk sökväg i lagret. */
  const mediaLabel = (path: string) => (web ? `lagret: ${path}` : `workspace/media/${path}`);
  const changed = useRef(onJobChange);
  changed.current = onJobChange;

  // Förval från studion: byt recept och fält när valt lager, plats eller fack ändras.
  const preset = JSON.stringify([props.recipeId, props.slot, props.target, props.tableId, props.dealerId, props.view, props.variant, props.references, props.poseImages]);
  useEffect(() => {
    const next = RECIPES.find(row => row.id === props.recipeId) ?? RECIPES.find(row => row.id === recipeId) ?? RECIPES[0];
    setRecipeId(next.id);
    setForm(initialForm(next, props));
    setPlanned(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const loadJobs = useCallback(async () => {
    const data = await api<{ jobs: JobView[] }>(skapaUrl('/api/runway/jobs'));
    setJobs(data.jobs);
  }, []);

  const loadStatus = useCallback(() => api<Status>(skapaUrl('/api/runway/status')).then(setStatus), []);

  useEffect(() => {
    loadStatus().catch(error => setNotice({ tone: 'error', text: error.message }));
    api<{ references: Reference[]; coordinates: { tables: string[]; dealers: string[] } }>(skapaUrl('/api/runway/references'))
      .then(data => { setReferences(data.references); setCoordinates(data.coordinates); })
      .catch(error => setNotice({ tone: 'error', text: error.message }));
    loadJobs().catch(error => setNotice({ tone: 'error', text: error.message }));
  }, [loadJobs, loadStatus]);

  const openJob = useCallback(async (jobId: string, poll = true) => {
    const job = await api<JobView>(skapaUrl(`/api/runway/jobs/${encodeURIComponent(jobId)}${poll ? '' : '?poll=0'}`));
    setSelected(job);
    setJobs(list => list.map(row => (row.jobId === job.jobId ? { ...row, ...job, requestText: undefined } : row)));
    changed.current?.(job);
    return job;
  }, []);

  // Pågående jobb pollas var tionde sekund medan fliken syns (servern frågar Runway högst var fjärde).
  const active = jobs.filter(job => ACTIVE.has(job.status)).map(job => job.jobId).slice(0, 3).join(',');
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      for (const jobId of active.split(',')) openJob(jobId).catch(() => {});
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [active, openJob]);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (confirming && !node.open) node.showModal();
    if (!confirming && node.open) node.close();
  }, [confirming]);

  const chooseRecipe = (id: string) => {
    const next = RECIPES.find(row => row.id === id) ?? RECIPES[0];
    setRecipeId(next.id);
    setForm(initialForm(next, { ...props, references: next.id === props.recipeId ? props.references : undefined }));
    setPlanned(null);
    setNotice(null);
  };
  // Byte av modell: referenser som modellen inte tar töms; tar den dem igen kommer studions förval tillbaka.
  const chooseModel = (model: string) => setForm(current => ({ ...current, model, ratio: recipe.ratios[model]?.[0] ?? '', duration: String(recipe.durations?.[model]?.[0] ?? ''),
    seed: recipe.seed[model] ? current.seed : '',
    refs: Object.fromEntries(recipe.references.map(rule => [rule.id, !refAllowed(rule, model) ? []
      : current.refs[rule.id]?.length ? current.refs[rule.id] : recipe.id === props.recipeId ? (props.references?.[rule.id] ?? []).slice(0, rule.max) : []])) }));
  // Nyckelbilder efter poskedjan när fack eller variant byts i panelen (bara med studions posbilder).
  const poseImages = props.poseImages;
  const withPoseRefs = (next: Form): Form => {
    if (!poseImages || !recipe.output.dealerClip) return next;
    const keyframes = dealerKeyframes({ reference: { path: poseImages.VILA ?? undefined }, redoReference: { path: poseImages.REDO ?? undefined } }, next.slot, next.fields.variant || 'base');
    const picked = keyframeReferences(recipe.id, keyframes);
    const refs = { ...next.refs };
    for (const rule of recipe.references) if (rule.id in picked) refs[rule.id] = refAllowed(rule, next.model) ? picked[rule.id] : [];
    return { ...next, refs };
  };
  const setField = (id: string, value: string) => setForm(current => {
    const next = { ...current, fields: { ...current.fields, [id]: value } };
    return id === 'variant' ? withPoseRefs(next) : next;
  });
  const setSlot = (slot: string) => setForm(current => {
    const variant = current.fields.variant;
    const fields = variant && variant !== 'base' && !(slot !== 'block' && variantPoses(slot, variant)) ? { ...current.fields, variant: 'base' } : current.fields;
    return withPoseRefs({ ...current, slot, fields });
  });
  const setRef = (id: string, index: number, value: string) => setForm(current => {
    const list = [...(current.refs[id] ?? [])];
    if (value) list[index] = value; else list.splice(index, 1);
    return { ...current, refs: { ...current.refs, [id]: list.filter(Boolean) } };
  });

  const ratios = recipe.ratios[form.model] ?? [];
  const durations = recipe.durations?.[form.model] ?? [];
  const seedAllowed = Boolean(recipe.seed[form.model]);

  async function plan() {
    setBusy('plan'); setNotice(null); setPlanned(null);
    try {
      const body: Record<string, unknown> = { recipe: recipe.id, fields: form.fields, references: form.refs };
      if (form.model) body.model = form.model;
      if (ratios.length) body.ratio = form.ratio;
      if (durations.length) body.duration = Number(form.duration);
      if (seedAllowed && form.seed.trim()) body.seed = Number(form.seed);
      if (recipe.slots) body.slot = form.slot;
      const result = await api<Planned>(skapaUrl('/api/runway/plan'), { method: 'POST', body });
      setPlanned(result);
      await loadJobs();
    } catch (error) {
      setNotice({ tone: 'error', text: (error as Error).message });
    } finally { setBusy(null); }
  }

  async function submit() {
    if (!confirming) return;
    const { jobId, requestSha256 } = confirming;
    setBusy('submit');
    try {
      const job = await api<JobView>(skapaUrl(`/api/runway/jobs/${encodeURIComponent(jobId)}/submit`), { method: 'POST', body: { confirm: true, requestSha256 } });
      setConfirming(null);
      setPlanned(current => (current?.jobId === jobId ? null : current));
      setSelected(job);
      changed.current?.(job);
      setNotice(job.status === 'unknown' ? { tone: 'error', text: 'Osäkert utfall. Kontrollera Runway-portalen och koppla task-ID; jobbet skickas inte igen.' }
        : job.status === 'rejected' || job.status === 'not_sent' ? { tone: 'error', text: job.submit?.error?.message ?? 'Runway tog inte emot jobbet.' }
          : { tone: 'info', text: `Skickat. Task ${job.submit?.taskId ?? ''}.` });
      await loadJobs();
    } catch (error) {
      setConfirming(null);
      setNotice({ tone: 'error', text: (error as Error).message });
    } finally {
      setBusy(null);
      if (web) loadStatus().catch(() => {});
    }
  }

  async function link(jobId: string) {
    setBusy('link');
    try {
      const job = await api<JobView>(skapaUrl(`/api/runway/jobs/${encodeURIComponent(jobId)}/link-task`), { method: 'POST', body: { taskId: linkTask.trim() } });
      setLinkTask(''); setSelected(job); await loadJobs();
    } catch (error) { setNotice({ tone: 'error', text: (error as Error).message }); } finally { setBusy(null); }
  }

  async function useResult(job: JobView) {
    setBusy('use');
    try {
      if (isClipJob(job)) {
        const used = await api<UsedDraft>(skapaUrl('/generera/anvand'), { method: 'POST', body: { jobId: job.jobId } });
        const chain = [used.variant ? (used.variant === 'base' ? 'bas' : `-${used.variant}`) : null, used.poses ? `${used.poses.start}→${used.poses.end}` : null].filter(Boolean).join(', ');
        setNotice({ tone: 'info', text: `${used.added === false ? 'Klippet fanns redan' : 'Klippet lades'} i ${used.file} under ${used.slot}${chain ? ` (${chain})` : ''} · ${mediaLabel(used.path ?? '')} · ${used.frames} rutor.` });
        onUse?.(used);
        return;
      }
      const draft = await api<UsedDraft>(skapaUrl(`/api/runway/jobs/${encodeURIComponent(job.jobId)}/use`), { method: 'POST', body: {} });
      setNotice({ tone: 'info', text: `Utkast skapat: ${draft.file}` });
      onUse?.(draft);
    } catch (error) { setNotice({ tone: 'error', text: (error as Error).message }); } finally { setBusy(null); }
  }

  const askSubmit = (job: { jobId: string; requestSha256: string; estimate: RecipeEstimate | null; recipeLabel?: string }) =>
    setConfirming({ jobId: job.jobId, requestSha256: job.requestSha256, estimate: job.estimate, label: job.recipeLabel ?? recipe.label });

  const keyMissing = status !== null && !status.configured;
  const budget = status?.budget ?? null;
  const confirmOver = confirming ? overBudget(budget, confirming.estimate) : false;
  const optionsFor = (types: string[]) => references.filter(row => row.contentType && types.includes(row.contentType));

  return (
    <section className={`${styles.panel} ${compact ? styles.compact : ''}`} aria-labelledby={compact ? undefined : 'generera-titel'} aria-label={compact ? 'Runway-recept' : undefined}>
      {!compact && (
        <header className={styles.header}>
          <p className={styles.eyebrow}>Runway</p>
          <div className={styles.titleRow}>
            <h1 id="generera-titel" className={styles.title}>Generera</h1>
            {status && <span className={`${styles.chip} ${status.configured ? styles.ok : styles.warn}`}>{status.configured ? `Nyckel: finns (${status.source})` : 'Nyckel: saknas'}</span>}
            {web && budget && <span className={`${styles.chip} ${budget.limitSource === 'invalid' ? styles.warn : ''}`}>{budgetText(budget)}</span>}
          </div>
          <p className={styles.intro}>Välj recept och referenser. Planera visar exakt vad som skickas. Inget skickas utan din bekräftelse.</p>
        </header>
      )}
      {compact && status && <p className={styles.small}>{status.configured ? `Runway-nyckel: finns (${status.source})` : 'Runway-nyckel: saknas'}{web && budget ? ` · ${budgetText(budget)}` : ''}</p>}

      {keyMissing && <p className={`${styles.notice} ${styles.warnNotice}`} role="status">{web
        ? 'RUNWAY_API_KEY saknas i tjänstens miljö (Vercel, tjänsten skapa). Planering fungerar ändå; inget kan skickas.'
        : 'RUNWAY_API_KEY saknas. Lägg den i apps/video-studio/.env.local eller i huvudcheckoutens .env.local. Planering fungerar ändå.'}</p>}
      {status?.tools && (!status.tools.ffmpeg || !status.tools.ffprobe) && <p className={`${styles.notice} ${styles.warnNotice}`} role="status">ffmpeg eller ffprobe saknas i studio.local.json. Mätning, kortmål och maskning fungerar inte utan dem.</p>}
      {notice && <p className={`${styles.notice} ${notice.tone === 'error' ? styles.errorNotice : ''}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>}

      <div className={styles.grid}>
        <form className={styles.form} onSubmit={event => { event.preventDefault(); plan(); }}>
          <fieldset className={styles.recipes}>
            <legend>Recept</legend>
            {RECIPES.map(row => (
              <label key={row.id} className={`${styles.recipe} ${row.id === recipe.id ? styles.recipeOn : ''}`}>
                <input type="radio" name="recipe" value={row.id} checked={row.id === recipe.id} onChange={() => chooseRecipe(row.id)} />
                <span className={styles.recipeLabel}>{row.label}{row.recommended ? ' · rekommenderas' : ''}</span>
                <span className={styles.recipeSummary}>{row.summary}</span>
              </label>
            ))}
          </fieldset>

          <div className={styles.row}>
            <label className={styles.field}>
              <span>Modell</span>
              <select value={form.model} onChange={event => chooseModel(event.target.value)} required>
                {!recipe.defaultModel && <option value="">Välj modell</option>}
                {recipe.models.map(model => <option key={model} value={model}>{model}</option>)}
              </select>
            </label>
            {ratios.length > 0 && (
              <label className={styles.field}>
                <span>Format</span>
                <select value={form.ratio} onChange={event => setForm(current => ({ ...current, ratio: event.target.value }))}>
                  {ratios.map(ratio => <option key={ratio} value={ratio}>{ratio}</option>)}
                </select>
              </label>
            )}
            {durations.length > 0 && (
              <label className={styles.field}>
                <span>Längd</span>
                <select value={form.duration} onChange={event => setForm(current => ({ ...current, duration: event.target.value }))}>
                  {durations.map(seconds => <option key={seconds} value={seconds}>{seconds} s</option>)}
                </select>
              </label>
            )}
            {seedAllowed && (
              <label className={styles.field}>
                <span>Seed (tomt = slump)</span>
                <input inputMode="numeric" pattern="\d{0,10}" value={form.seed} onChange={event => setForm(current => ({ ...current, seed: event.target.value }))} />
              </label>
            )}
          </div>

          {recipe.slots && (
            <label className={styles.field}>
              <span>Fack</span>
              <select value={form.slot} onChange={event => setSlot(event.target.value)}>
                {recipe.slots.map(slot => <option key={slot.id} value={slot.id}>{slot.label} · {slot.id}</option>)}
              </select>
            </label>
          )}

          {recipe.fields.map(field => (
            <label key={field.id} className={styles.field}>
              <span>{field.label}</span>
              {field.kind === 'textarea' ? (
                <textarea rows={field.id === 'prompt' ? 3 : 4} maxLength={field.max} value={form.fields[field.id] ?? ''} onChange={event => setField(field.id, event.target.value)} />
              ) : field.kind === 'select' ? (
                <select value={form.fields[field.id] ?? ''} onChange={event => setField(field.id, event.target.value)}>
                  {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              ) : field.kind === 'coordinate' ? (
                <select value={form.fields[field.id] ?? ''} onChange={event => setField(field.id, event.target.value)}>
                  <option value="">{field.dir === 'dealers' ? 'Standard (standardbankens positioner)' : 'Ingen'}</option>
                  {(field.dir === 'dealers' ? coordinates.dealers : coordinates.tables).map(id => <option key={id} value={id}>{id}</option>)}
                </select>
              ) : (
                <input value={form.fields[field.id] ?? ''} maxLength={field.max} onChange={event => setField(field.id, event.target.value)} />
              )}
            </label>
          ))}

          <fieldset className={styles.refs}>
            <legend>Referenser</legend>
            {recipe.references.map(rule => {
              const options = optionsFor(rule.types);
              const chosen = form.refs[rule.id] ?? [];
              if (!refAllowed(rule, form.model)) return <p key={rule.id} className={styles.small}>{rule.label}: tas bara av {rule.models?.join(', ')}.</p>;
              return Array.from({ length: Math.max(1, Math.min(rule.max, chosen.length + (chosen.length < rule.max ? 1 : 0))) }, (_, index) => (
                <label key={`${rule.id}-${index}`} className={styles.field}>
                  <span>{rule.label}{rule.min ? '' : ' (valfri)'}</span>
                  <select value={chosen[index] ?? ''} onChange={event => setRef(rule.id, index, event.target.value)}>
                    <option value="">{options.length ? 'Ingen' : web ? 'Inga filer av rätt typ i lagret' : 'Inga filer av rätt typ i workspace/media'}</option>
                    {chosen[index] && !options.some(row => row.path === chosen[index]) && <option value={chosen[index]}>{chosen[index]}</option>}
                    {options.map(row => <option key={row.path} value={row.path}>{row.path}</option>)}
                  </select>
                </label>
              ));
            })}
          </fieldset>

          {recipe.output.dealerClip && <ClipName form={form} />}
          {recipe.cardTargets && <p className={styles.hint}>Kortmål: {recipe.id === 'table-image' ? 'bordsfilens seats[].card ritas som ramar i layoutbilden.' : 'med wan3 ritas kortet in på platsen i sista bildrutan (dealerfilens positions).'}</p>}
          {recipe.notes.map(note => <p key={note} className={styles.hint}>{note}</p>)}
          {recipe.unverified.map(note => <p key={note} className={styles.hint}><strong>Ej belagt:</strong> {note}</p>)}

          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={busy !== null}>{busy === 'plan' ? 'Planerar…' : 'Planera'}</button>
          </div>
        </form>

        <div className={styles.side}>
          <h3 className={styles.sectionTitle}>Payload</h3>
          {planned ? (
            <div className={styles.planned}>
              <p className={styles.estimate}>{estimateText(planned.estimate)}{planned.estimate.unverified ? ' · priset för det här valet är inte belagt' : ''}</p>
              <p className={styles.small}>{planned.estimate.formula}. Källa: {planned.estimate.source}.</p>
              {planned.request.derived.map(row => (
                <figure key={row.path} className={styles.figure}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.preview} src={mediaUrl(row.path)} alt={`Kortmålsbild: ${row.note}`} />
                  <figcaption className={styles.small}>Kortmålsbild ({row.note}): {mediaLabel(row.path)}</figcaption>
                </figure>
              ))}
              <pre className={styles.code} tabIndex={0} aria-label="Exakt request.json">{planned.requestText}</pre>
              <p className={styles.small}>request.json sha256 {planned.requestSha256}. Referenserna skickas som data-URI eller uppladdning först vid Skicka.</p>
              <button type="button" className={styles.secondary} disabled={busy !== null || keyMissing}
                onClick={() => askSubmit({ jobId: planned.jobId, requestSha256: planned.requestSha256, estimate: planned.estimate, recipeLabel: recipe.label })}>Skicka till Runway…</button>
            </div>
          ) : <p className={styles.empty}>Inget planerat. Fyll i receptet och tryck Planera; inget skickas då.</p>}

          <h3 className={styles.sectionTitle}>Jobb</h3>
          {jobs.length === 0 ? <p className={styles.empty}>{web ? 'Inga jobb i journalen ännu.' : 'Inga jobb i workspace/runway ännu.'}</p> : (
            <ul className={styles.jobs}>
              {jobs.slice(0, 40).map(job => (
                <li key={job.jobId}>
                  <button type="button" className={`${styles.job} ${selected?.jobId === job.jobId ? styles.jobOn : ''}`} onClick={() => openJob(job.jobId).catch(error => setNotice({ tone: 'error', text: error.message }))}>
                    <span>{job.recipeLabel}{job.slot ? ` · ${job.slot.label}` : ''}</span>
                    <span className={styles.small}>{job.createdAt ? time.format(new Date(job.createdAt)) : ''} · {job.estimate ? `${credits.format(job.estimate.credits)} credits` : ''}</span>
                    <span className={`${styles.chip} ${job.status === 'done' ? styles.ok : ['unknown', 'failed', 'rejected', 'not_sent', 'cancelled'].includes(job.status) ? styles.warn : ''}`}>{job.statusLabel}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {selected && (
            <div className={styles.detail} aria-live="polite">
              <h4 className={styles.detailTitle}>{selected.recipeLabel} · {selected.statusLabel}</h4>
              <p className={styles.small}>Journal: {selected.journal}</p>
              {selected.submit?.taskId && <p className={styles.small}>Task: {selected.submit.taskId}{selected.task?.progress != null ? ` · ${Math.round(selected.task.progress * 100)} %` : ''}</p>}
              {selected.submit?.error && <p className={styles.small}>Svar: {selected.submit.error.message}</p>}
              {selected.task?.failure && <p className={styles.small}>Runway: {selected.task.failure}</p>}
              {selected.pollError && <p className={styles.small}>Senaste kontroll: {selected.pollError}</p>}
              {selected.derived.map(row => <p key={row.path} className={styles.small}>Kortmålsbild: {mediaLabel(row.path)}</p>)}
              {selected.result && (
                <>
                  {selected.result.contentType.startsWith('video/')
                    ? <video className={styles.preview} src={mediaUrl(selected.result.path)} controls muted loop playsInline aria-label="Resultatet" />
                    // eslint-disable-next-line @next/next/no-img-element
                    : <img className={styles.preview} src={mediaUrl(selected.result.path)} alt="Resultatet" />}
                  <p className={styles.small}>Fil: {selected.result.file} · {selected.result.width}×{selected.result.height} · {V3_LABELS[selected.result.v3.status] ?? selected.result.v3.status}</p>
                  {selected.slot && <p className={styles.small}>Fack: {selected.slot.label} ({selected.slot.id})</p>}
                </>
              )}
              <div className={styles.actions}>
                {selected.canSubmit && <button type="button" className={styles.secondary} disabled={busy !== null || keyMissing} onClick={() => askSubmit(selected)}>Skicka till Runway…</button>}
                {(selected.canUse || canUseClip(selected)) && <button type="button" className={styles.secondary} disabled={busy !== null} onClick={() => useResult(selected)}>Använd</button>}
                {ACTIVE.has(selected.status) && <button type="button" className={styles.ghost} disabled={busy !== null} onClick={() => openJob(selected.jobId).catch(error => setNotice({ tone: 'error', text: error.message }))}>Uppdatera</button>}
              </div>
              {selected.canLink && (
                <form className={styles.link} onSubmit={event => { event.preventDefault(); link(selected.jobId); }}>
                  <label className={styles.field}>
                    <span>Task-ID från Runway-portalen</span>
                    <input value={linkTask} onChange={event => setLinkTask(event.target.value)} required maxLength={120} spellCheck={false} />
                  </label>
                  <button type="submit" className={styles.secondary} disabled={busy !== null}>Koppla task-ID</button>
                </form>
              )}
              {selected.requestText && (
                <details>
                  <summary>request.json</summary>
                  <pre className={styles.code} tabIndex={0}>{selected.requestText}</pre>
                </details>
              )}
            </div>
          )}
        </div>
      </div>

      <dialog ref={dialog} className={styles.dialog} aria-labelledby="skicka-titel" onClose={() => setConfirming(null)}>
        {confirming && (
          <form method="dialog" onSubmit={event => { event.preventDefault(); submit(); }}>
            <h3 id="skicka-titel" className={styles.sectionTitle}>Skicka till Runway?</h3>
            <p>{confirming.label}. Det här är ett betalt anrop.</p>
            {confirming.estimate && <p className={styles.estimate}>{estimateText(confirming.estimate)}</p>}
            {web && budget && <p className={styles.small}>{budgetText(budget)} (UTC-dygn).{confirmOver ? ' Jobbet ryms inte i dagens tak och skickas inte.' : ''}</p>}
            <p className={styles.small}>Anropet görs aldrig om automatiskt. Vid timeout eller serverfel blir jobbet osäkert, och du kopplar task-ID för hand.</p>
            <div className={styles.actions}>
              <button type="button" className={styles.ghost} onClick={() => setConfirming(null)} disabled={busy === 'submit'}>Avbryt</button>
              <button type="submit" className={styles.primary} disabled={busy === 'submit' || confirmOver}>
                {busy === 'submit' ? 'Skickar…' : `Skicka${confirming.estimate ? ` · ${credits.format(confirming.estimate.credits)} credits` : ''}`}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}

export default GenerationPanel;
