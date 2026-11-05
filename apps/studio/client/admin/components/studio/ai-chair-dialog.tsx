'use client';
import {Check, RefreshCw, Sparkles} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {AI_IMAGE_MAX_PROPOSALS, AI_IMAGE_PRESETS, AI_IMAGE_PROMPT_LENGTH, aiImageLabel, type AiImagePresetId} from '../../../../lib/ai-image-contract.mjs';
import type {StudioMaterialVersion} from '../../../../lib/dealers/studio-material-versions.mjs';
import {aiImageErrorMessage, readAiImageStatus, type AiImageStatus} from '../../lib/ai-background.mjs';
import {AI_CHAIR_LABEL_MAX, aiChairDealers, aiChairOffer, aiChairTableId, requestAiChairs, saveAiChair, type AiChairProposal} from '../../lib/ai-chair.mjs';
import {Dialog} from '../ui/dialog';
import {Empty, KV} from '../ui/hub';
import {Button, buttonVariants, cn} from '../ui/kit';

/** A dealer the chair can be saved for, with the Dealer Studio revision the intake expects. */
export type AiChairDealer = {id: string; label: string; revision: number | null};
type Phase = 'form' | 'generating' | 'results' | 'saving';
const field = 'min-w-0 w-full rounded-lg border border-sg-border bg-sg-surface px-3 py-2 text-[13.5px] text-sg-text';
const notice = 'm-0 rounded-lg border border-sg-border bg-sg-surface-2 p-3';
const usd = (value: number) => value.toLocaleString('sv-SE', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' USD';
const images = (count: number) => count === 1 ? '1 bild' : `${count} bilder`;

// "Skapa med AI" for a Stol (Material › Stol and Dealer › Miljö). Proposals follow the dealer's filmed profile and
// are drafts in this dialog only; "Använd" saves the chosen one through Dealer Studio's material intake as the
// dealer's measured material (V3, role chair) with the server's manifest. Model and price come from the server
// before anything is ordered; without a filmed dealer the dialog says what is missing instead of offering an order.
export function AiChairDialog({dealers, dealerId = '', tableId = null, label: trigger = 'Skapa med AI', loading = false, disabled = false, onSaved, onBusyChange}: {
  dealers: readonly AiChairDealer[]; dealerId?: string; tableId?: string | null; label?: string; loading?: boolean; disabled?: boolean;
  onSaved: (value: {dealerId: string; material: StudioMaterialVersion; revision: number}) => void; onBusyChange?: (busy: boolean) => void;
}) {
  const filmed = aiChairDealers(dealers), table = aiChairTableId(tableId);
  const [open, setOpen] = useState(false), [phase, setPhase] = useState<Phase>('form');
  const [status, setStatus] = useState<AiImageStatus | null>(null), [statusError, setStatusError] = useState('');
  const [chosen, setChosen] = useState(''), [prompt, setPrompt] = useState(''), [preset, setPreset] = useState<AiImagePresetId>('dark-luxury'), [count, setCount] = useState(2);
  const [proposals, setProposals] = useState<AiChairProposal[]>([]), [selected, setSelected] = useState<string | null>(null), [label, setLabel] = useState('');
  const [error, setError] = useState(''), [confirmation, setConfirmation] = useState('');
  const request = useRef<AbortController | null>(null), requestId = useRef(''), mounted = useRef(true), busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  const busy = phase === 'generating' || phase === 'saving';
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); busyCallback.current?.(false); }; }, []);
  useEffect(() => { busyCallback.current?.(busy); }, [busy]);
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setStatus(null); setStatusError('');
    readAiImageStatus({signal: controller.signal}).then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch(cause => { if (!controller.signal.aborted) setStatusError(aiImageErrorMessage(cause)); });
    return () => controller.abort();
  }, [open]);

  const dealer = filmed.find(row => row.id === chosen) ?? null;
  const requested = dealers.find(row => row.id === dealerId) ?? null, unfilmed = requested && !filmed.some(row => row.id === requested.id) ? requested : null;
  const description = prompt.replace(/\s+/g, ' ').trim();
  const text = description || (preset !== 'free' ? AI_IMAGE_PRESETS.find(row => row.id === preset)?.label ?? '' : '');
  const offer = aiChairOffer(status, count);
  const off = status?.enabled === false, misconfigured = status?.enabled === true && status.problem === 'invalid_setting';
  const offline = status?.enabled === true && !status.configured && !misconfigured, unpriced = status?.configured === true && !offer;
  const exhausted = status?.configured === true && status.remaining < count;
  const ready = Boolean(dealer && offer) && !exhausted && text.length >= AI_IMAGE_PROMPT_LENGTH.min && text.length <= AI_IMAGE_PROMPT_LENGTH.max;
  const proposal = proposals.find(row => row.id === selected) ?? null;
  const fresh = () => { requestId.current = crypto.randomUUID(); };

  function close(next: boolean) {
    if (next) { setOpen(true); setConfirmation(''); setChosen(filmed.some(row => row.id === dealerId) ? dealerId : filmed.length === 1 ? filmed[0].id : ''); return; }
    request.current?.abort(); request.current = null;
    setOpen(false); setPhase('form'); setProposals([]); setSelected(null); setLabel(''); setError('');
  }
  async function generate() {
    if (!ready || busy || !dealer) return;
    const controller = new AbortController(); request.current = controller;
    setPhase('generating'); setError(''); setProposals([]); setSelected(null);
    try {
      const result = await requestAiChairs({prompt: text, preset, count, dealerId: dealer.id, tableId: table}, {signal: controller.signal});
      if (!mounted.current || controller.signal.aborted) return;
      setProposals(result.images); setSelected(result.images[0]?.id ?? null); setLabel(aiImageLabel(text)); fresh();
      setStatus(current => current ? {...current, remaining: result.remaining} : current);
      setPhase('results');
    } catch (cause) {
      if (mounted.current) { setError(aiImageErrorMessage(cause)); setPhase('form'); }
    } finally { if (request.current === controller) request.current = null; }
  }
  async function use() {
    if (!proposal || !dealer || busy || !label.trim()) return;
    const controller = new AbortController(); request.current = controller;
    setPhase('saving'); setError('');
    try {
      const saved = await saveAiChair(proposal, {dealerId: dealer.id, expectedRevision: dealer.revision, label, requestId: requestId.current}, {signal: controller.signal});
      if (!mounted.current) return;
      onSaved({dealerId: dealer.id, ...saved});
      setConfirmation(`Stolen "${saved.material.label}" är sparad som uppmätt material hos ${dealer.label}. Välj den i en miljöversion under Dealer › Miljö.`);
      close(false);
    } catch (cause) {
      if (mounted.current) { setError(cause instanceof Error ? cause.message : 'Stolen kunde inte sparas.'); setPhase('results'); }
    } finally { if (request.current === controller) request.current = null; }
  }

  const footer = phase === 'saving' ? undefined : phase === 'generating'
    ? <Button onClick={() => request.current?.abort()}>Avbryt</Button>
    : phase === 'results'
      ? <><Button disabled={!ready} onClick={() => void generate()}><RefreshCw aria-hidden="true" />Skapa nya</Button>
        <Button variant="primary" disabled={!proposal || !label.trim()} onClick={() => void use()}><Check aria-hidden="true" />Använd</Button></>
      : <Button variant="primary" disabled={!ready} onClick={() => void generate()}><Sparkles aria-hidden="true" />Skapa stol</Button>;

  return <span className="inline-flex flex-col items-start gap-1">
    <Button aria-haspopup="dialog" disabled={disabled || loading} onClick={() => close(true)}><Sparkles aria-hidden="true" />{trigger}</Button>
    <Dialog open={open} size="lg" busy={busy} ariaBusy={busy} onClose={() => close(false)} footer={filmed.length ? footer : undefined} title="Skapa stol med AI"
      description="AI tar fram förslag på en stol bakom dealern. Inget sparas förrän du väljer ett och klickar Använd; då blir stolen dealerns uppmätta material (V3) och väljs i en miljöversion.">
      <div className="grid gap-4">
        {!filmed.length ? <Empty chip={null} title="Ingen dealer med filmad profil"
          text="En stol ritas efter dealerns filmade profil, som ger storlek och vinkel bakom ryggen. Skapa med AI blir möjligt när en dealer har en registrerad filmad profil." /> : <>
          {status === null && !statusError ? <p role="status" className="m-0 text-sg-muted">Kontrollerar bildtjänsten…</p> : null}
          {statusError ? <p role="alert" className="m-0 text-sg-danger">{statusError}</p> : null}
          {off ? <p role="status" className={notice}><strong>Inte påslaget.</strong> AI-bilder är avstängda på den här servern. Stolar kan fortfarande läggas till med Lägg till material.</p> : null}
          {misconfigured ? <p role="status" className={notice}><strong>AI-inställningen är ogiltig.</strong> Kontakta den som driftar Scoutgaming.</p> : null}
          {offline ? <p role="status" className={notice}><strong>Inte anslutet.</strong> OpenAI-nyckeln saknas på servern, så inga stolar kan skapas här ännu. Lägg till material fungerar som vanligt.</p> : null}
          {unpriced ? <p role="status" className={notice}><strong>Modellen för stolar saknas i serverns svar.</strong> Inget kan beställas förrän servern anger modell och pris.</p> : null}

          {phase === 'form' || phase === 'generating' ? <fieldset className="m-0 grid min-w-0 gap-4 border-0 p-0" disabled={busy}>
            <label className="grid gap-1">
              <span className="font-medium">Dealer</span>
              <select className={field} value={chosen} onChange={event => setChosen(event.target.value)}>
                <option value="">Välj dealer</option>
                {filmed.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
              <span className="text-xs text-sg-muted">Bara dealers med filmad profil kan få en stol.{table ? ` Stolen binds till bordsgrafikens bord ${table}.` : ''}</span>
            </label>
            {!dealer ? <p role="status" className={notice}>{unfilmed ? `${unfilmed.label} har ingen filmad profil. ` : ''}Välj en dealer. Stolen ritas efter dealerns filmade profil och sparas i dealerns uppmätta material.</p> : null}
            <label className="grid gap-1">
              <span className="font-medium">Beskriv stolen · valfritt med vald stil</span>
              <textarea className={field} rows={3} maxLength={AI_IMAGE_PROMPT_LENGTH.max} value={prompt} placeholder="T.ex. hög läderstol med mässingsnitar och oxblodsfärgat läder" onChange={event => setPrompt(event.target.value)} />
              <span className="text-xs text-sg-muted">{description.length}/{AI_IMAGE_PROMPT_LENGTH.max} tecken. Beskriv material, färg och känsla. Storlek och vinkel kommer från dealerns profil.</span>
            </label>
            <fieldset className="m-0 grid gap-2 border-0 p-0">
              <legend className="mb-1 font-medium">Stil</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Stil">
                {AI_IMAGE_PRESETS.map(row => <button key={row.id} type="button" role="radio" aria-checked={preset === row.id}
                  className={cn(buttonVariants({size: 'sm', variant: preset === row.id ? 'ink' : 'secondary'}), 'h-10 rounded-full')} onClick={() => setPreset(row.id)}>{row.label}</button>)}
              </div>
            </fieldset>
            <label className="grid w-fit gap-1">
              <span className="font-medium">Antal förslag</span>
              <select className={field} value={count} onChange={event => setCount(Number(event.target.value))}>
                {Array.from({length: AI_IMAGE_MAX_PROPOSALS}, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <div className="grid gap-1 rounded-lg border border-sg-border p-3">
              <span className="font-medium">Referens · filmad profil{dealer ? ` för ${dealer.label}` : ''}</span>
              <span className="text-xs text-sg-muted">Profilen ger stolens storlek och vinkel, så att stolen hamnar bakom dealerns rygg. Bilden klipps efter stolens form; placeringen är ej verifierad förrän den granskats i en miljöversion.</span>
            </div>
            {status?.configured ? <div className="rounded-lg border border-sg-border bg-sg-surface-2 p-3">
              <KV items={[
                ['Modell (från servern)', offer ? `${offer.renderer} · via ${offer.model}${offer.reasoning ? ` (${offer.reasoning})` : ''}` : 'Saknas'],
                ['Pris (från servern)', offer ? offer.estimateUsd === null ? `Inget prisestimat för ${offer.renderer}` : `ca ${usd(offer.estimateUsd)} per bild · ${images(count)} ca ${usd(offer.totalUsd ?? 0)}` : 'Saknas'],
                ['Resultat', `Stol · uppmätt material (V3)${dealer ? ` hos ${dealer.label}` : ''}`],
                ['Dagens gräns', `${status.remaining} av ${status.dailyLimit} bilder kvar i dag på den här servern`],
              ]} />
            </div> : null}
            {exhausted ? <p role="status" className={notice}><strong>Dagens gräns räcker inte.</strong> {status?.remaining ? `Välj högst ${images(status.remaining)}.` : 'Försök igen i morgon.'}</p> : null}
          </fieldset> : null}

          {phase === 'generating' ? <div className="grid gap-2">
            <p role="status" className="m-0">Skapar förslag… Det kan ta ett par minuter.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
              {Array.from({length: count}, (_, index) => <div key={index} className="aspect-square animate-pulse rounded-lg border border-sg-border bg-sg-surface-2" />)}
            </div>
          </div> : null}

          {phase === 'results' || phase === 'saving' ? <div className="grid gap-3">
            <p className="m-0 font-medium">Välj ett förslag</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Förslag på stol">
              {proposals.map((row, index) => <button key={row.id} type="button" role="radio" aria-checked={selected === row.id} disabled={phase === 'saving'}
                className={cn('relative overflow-hidden rounded-lg border-2 bg-sg-surface-2 p-2', selected === row.id ? 'border-sg-lime' : 'border-sg-border')} onClick={() => { setSelected(row.id); fresh(); }}>
                <img src={row.dataUrl} alt={`Förslag ${index + 1}`} className="block h-auto w-full" />
                {selected === row.id ? <span className="absolute right-2 top-2 rounded-full bg-sg-lime p-1 text-sg-on-accent"><Check className="size-3.5" aria-hidden="true" /></span> : null}
              </button>)}
            </div>
            <label className="grid gap-1">
              <span className="font-medium">Namn</span>
              <input className={field} value={label} maxLength={AI_CHAIR_LABEL_MAX} disabled={phase === 'saving'} onChange={event => { setLabel(event.target.value); fresh(); }} />
            </label>
            <p className="m-0 text-xs text-sg-muted">Sparas hos {dealer?.label ?? 'dealern'} med serverns V3-manifest{table ? ` för bordet ${table}` : ''}. Spelare ser inte stolen förrän den ingår i en miljö som publiceras.</p>
            {phase === 'saving' ? <p role="status" className="m-0">Sparar stolen…</p> : null}
          </div> : null}

          {error ? <p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-sg-danger">{error}</p> : null}
        </>}
      </div>
    </Dialog>
    {confirmation ? <p role="status" className="m-0 max-w-[48ch] text-xs text-sg-ok">{confirmation}</p> : null}
  </span>;
}
