'use client';
import {Film, RefreshCw} from 'lucide-react';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {AI_LOOP_POLL_MS, AI_LOOP_PROMPT_MAX, AiLoopError, aiLoopAvailability, aiLoopErrorMessage, aiLoopKey, aiLoopZoneSize, forgetAiLoop, pollAiLoop,
  readAiLoopStatus, recallAiLoop, rememberAiLoop, startAiLoop, type AiLoopCollected, type AiLoopOrder, type AiLoopStatus} from '../../lib/ai-background-loop.mjs';
import {formatUsd} from '../../lib/ai-background.mjs';
import {Dialog} from '../ui/dialog';
import {KV} from '../ui/hub';
import {Button} from '../ui/kit';

export type AiLoopBackground = {id: string; label: string; sha256: string; width: number; height: number; url: string};
export type AiLoopZone = {id: string; label: string; rect: readonly number[]};
type Phase = 'form' | 'starting' | 'waiting' | 'filling' | 'done' | 'problem';
const field = 'min-w-0 w-full rounded-lg border border-sg-border bg-sg-surface px-3 py-2 text-[13.5px] text-sg-text';
const box = 'grid gap-2 rounded-lg border border-dashed border-sg-border p-4';
const mono = 'font-mono text-[12.5px]';
// Codes the person can act on in the form (another zone or description, a new login); everything else is a state.
const FIXABLE = new Set(['ai_motion_zone_aspect', 'ai_motion_rejected', 'ai_motion_invalid_request', 'ai_motion_background_missing', 'refused']);
// A fill that can never succeed (the effect, its zone or its background changed) ends the order like a final code.
const final = (cause: unknown) => cause instanceof AiLoopError ? !cause.retry : (cause as {final?: unknown} | null)?.final === true;

/** The trigger for "Skapa bakgrundsloop", placed at the motion-clip effect. */
export function AiBackgroundLoopButton({onOpen, disabled = false}: {onOpen: () => void; disabled?: boolean}) {
  return <Button aria-haspopup="dialog" disabled={disabled} onClick={onOpen}><Film aria-hidden="true" />Skapa bakgrundsloop</Button>;
}

// "Skapa bakgrundsloop": model, price and today's cap from the server first; "Beställ loop" orders one silent clip of
// the zone from Runway (start), then the dialog collects it until the server has registered it, and `onCollected`
// fills the effect's clip. An order is kept per background and zone for the page's lifetime, so closing the dialog
// never loses a paid job: opening it again on the same zone collects it. Off, missing model, missing key, today's
// cap and an uncertain outcome are honest states with the server's code, not an order button. The dialog is open
// while mounted; the editor unmounts it to close. `replaces`: the effect already has a clip that a new one replaces.
export function AiBackgroundLoopDialog({background, zone, replaces = false, onClose, onCollected, onBusyChange}: {background: AiLoopBackground; zone: AiLoopZone; replaces?: boolean;
  onClose: () => void; onCollected: (result: AiLoopCollected) => Promise<void> | void; onBusyChange?: (busy: boolean) => void}) {
  const key = aiLoopKey(background.id, zone.rect);
  const [phase, setPhase] = useState<Phase>('form'), [status, setStatus] = useState<AiLoopStatus | null>(null), [statusError, setStatusError] = useState('');
  const [prompt, setPrompt] = useState(''), [order, setOrder] = useState<AiLoopOrder | null>(null), [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<Error | null>(null), [formError, setFormError] = useState('');
  const request = useRef<AbortController | null>(null), mounted = useRef(true), latest = useRef({onCollected, onBusyChange});
  latest.current = {onCollected, onBusyChange};
  const busy = phase === 'starting' || phase === 'waiting' || phase === 'filling';
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); latest.current.onBusyChange?.(false); }; }, []);
  useEffect(() => { latest.current.onBusyChange?.(busy); }, [busy]);

  async function collect(next: AiLoopOrder, first: number) {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setOrder(next); setPhase('waiting'); setProblem(null); setProgress(null);
    try {
      const result = await pollAiLoop(next, {signal: controller.signal, first, onProgress: value => { if (mounted.current && !controller.signal.aborted) setProgress(value); }});
      if (!mounted.current || controller.signal.aborted) return;
      setPhase('filling');
      await latest.current.onCollected(result);
      forgetAiLoop(key);
      if (mounted.current && !controller.signal.aborted) setPhase('done');
    } catch (cause) {
      if (!mounted.current || controller.signal.aborted) return;
      // A final answer (failed, unusable, an expired ticket, a clip that no longer fits) ends the order; anything
      // else can be collected again.
      if (final(cause)) forgetAiLoop(key);
      setProblem(cause instanceof Error ? cause : new Error(aiLoopErrorMessage(cause))); setPhase('problem');
    } finally { if (request.current === controller) request.current = null; }
  }
  useEffect(() => {
    // A paid order for this background and zone is collected, never ordered again.
    const pending = recallAiLoop(key);
    if (pending) { void collect(pending, 0); return undefined; }
    const controller = new AbortController();
    setStatus(null); setStatusError(''); setOrder(null);
    readAiLoopStatus({signal: controller.signal}).then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch(cause => { if (!controller.signal.aborted) setStatusError(aiLoopErrorMessage(cause)); });
    return () => controller.abort();
    // `collect` reads only refs and setters; the order key decides what opening means.
  }, [key]);

  async function start() {
    if (aiLoopAvailability(status) !== 'ready' || busy) return;
    setPhase('starting'); setProblem(null); setFormError('');
    let next: AiLoopOrder;
    // The paid order is never aborted from here: once it reaches the server a job may be billed, so its answer is
    // remembered even when the dialog is gone, and the next opening on this zone collects it.
    try { next = await startAiLoop({backgroundId: background.id, zoneRect: zone.rect, prompt}); }
    catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof AiLoopError && cause.code === 'ai_motion_limit_reached') setStatus(current => current ? {...current, remaining: 0} : current);
      if (cause instanceof AiLoopError && FIXABLE.has(cause.code)) { setFormError(cause.message); setPhase('form'); return; }
      setProblem(cause instanceof Error ? cause : new Error(aiLoopErrorMessage(cause))); setPhase('problem');
      return;
    }
    rememberAiLoop(key, next);
    if (!mounted.current) return;
    setStatus(current => current ? {...current, remaining: next.remaining} : current);
    void collect(next, AI_LOOP_POLL_MS);
  }

  return <AiBackgroundLoopView open background={background} zone={zone} replaces={replaces} phase={phase} status={status} statusError={statusError} prompt={prompt} order={order}
    progress={progress} problem={problem} formError={formError} onPrompt={setPrompt} onClose={onClose} onStart={() => void start()} onRetry={() => { if (order) void collect(order, 0); }} />;
}

export type AiLoopPhase = Phase;
export type AiBackgroundLoopViewProps = {open: boolean; background: AiLoopBackground; zone: AiLoopZone; replaces?: boolean; phase: Phase; status: AiLoopStatus | null; statusError: string;
  prompt: string; order: AiLoopOrder | null; progress: number | null; problem: Error | null; formError: string;
  onPrompt: (value: string) => void; onClose: () => void; onStart: () => void; onRetry: () => void};
/** The dialog's content for one state, without effects or requests (AiBackgroundLoopDialog owns those). */
export function AiBackgroundLoopView({open, background, zone, replaces = false, phase, status, statusError, prompt, order, progress, problem, formError, onPrompt, onClose, onStart, onRetry}: AiBackgroundLoopViewProps) {
  const busy = phase === 'starting' || phase === 'waiting' || phase === 'filling';
  const availability = aiLoopAvailability(status), offer = status?.offer ?? null;
  const size = aiLoopZoneSize(background, zone.rect), [x, y, width, height] = zone.rect;
  const known = problem instanceof AiLoopError ? problem : null, taskId = known?.taskId ?? order?.taskId ?? null;
  const retry = Boolean(order) && phase === 'problem' && !final(problem);
  const portal = Boolean(taskId) || Boolean(known?.uncertain);
  const footer = phase === 'starting' || phase === 'filling' ? undefined
    : phase === 'form' && availability === 'ready'
      ? <><Button onClick={onClose}>Avbryt</Button><Button variant="primary" onClick={onStart}><Film aria-hidden="true" />Beställ loop</Button></>
      : <>{phase === 'problem' && retry ? <Button onClick={onRetry}><RefreshCw aria-hidden="true" />Hämta igen</Button> : null}<Button onClick={onClose}>Stäng</Button></>;
  const state = (title: string, text: ReactNode) => <div role="status" className={box}><strong className="text-[15px]">{title}</strong><span className="text-sg-muted">{text}</span></div>;

  return <Dialog open={open} size="lg" busy={phase === 'starting' || phase === 'filling'} ariaBusy={busy} onClose={onClose} footer={footer} title="Skapa bakgrundsloop"
    description="Ett tyst klipp på några sekunder ur bakgrundens zon, registrerat som rörelseklipp för effekten. Inget beställs förrän du klickar Beställ loop.">
    <div className="grid gap-4">
      {phase === 'form' ? <>
        {availability === 'checking' && !statusError ? <p role="status" className="m-0 text-sg-muted">Kontrollerar bakgrundsloopen…</p> : null}
        {statusError ? <p role="alert" className="m-0 text-sg-danger">{statusError}</p> : null}
        {availability === 'off' ? state('Bakgrundsloopen är avstängd på den här servern', <>Servern svarar att funktionen är av. Den slås på med <code className={mono}>CROUPIER_AI_MOTION_ENABLED=1</code> och en vald modell i <code className={mono}>CROUPIER_AI_MOTION_MODEL</code>.</>) : null}
        {availability === 'missing_model' ? state('Ingen modell är vald', <>Servern svarar <code className={mono}>missing_model</code>. Loopen beställs först när <code className={mono}>CROUPIER_AI_MOTION_MODEL</code> är satt (Kling 3.0, Veo 3.1, gen4.5 eller gen4_turbo). Modellen väljs av den som driftar Scoutgaming.</>) : null}
        {availability === 'missing_key' ? state('Inte anslutet', <>Servern svarar <code className={mono}>missing_key</code>: Runway-nyckeln saknas, så ingen loop kan beställas här. Importera ett eget klipp fungerar som vanligt.</>) : null}
        {availability === 'invalid_setting' ? state('Inställningen är ogiltig', <>Servern svarar <code className={mono}>invalid_setting</code>: modellen eller dagsgränsen är felaktigt satt. Kontakta den som driftar Scoutgaming.</>) : null}
        {availability === 'limit' ? state('Dagens gräns är nådd', `0 av ${status?.dailyLimit ?? 0} loopar kvar i dag på den här servern. Försök igen i morgon.`) : null}
        {availability === 'ready' && offer ? <>
          <KV items={[['Bakgrund', `${background.label} · zon ${zone.label}`], ['Modell (från servern)', <code className={mono}>{offer.model}</code>]]} />
          {replaces ? <p role="status" className="m-0 rounded-lg border border-sg-border bg-sg-surface-2 p-3"><strong>Effekten har redan ett klipp.</strong> Det nya klippet ersätter det i utkastet när det är klart; det gamla finns kvar i biblioteket.</p> : null}
          <label className="grid gap-1">
            <span className="font-medium">Beskrivning · valfri</span>
            <textarea className={field} rows={3} maxLength={AI_LOOP_PROMPT_MAX} value={prompt} placeholder="T.ex. lampans ljus andas mjukt och damm driver i strålen, allt annat stilla" onChange={event => onPrompt(event.target.value)} />
            <span className="text-xs text-sg-muted">Högst {AI_LOOP_PROMPT_MAX} tecken. Texten styr bara stämningen: kameran står still och klippet ska börja och sluta på samma bild.</span>
          </label>
          <div className="flex flex-wrap items-start gap-3">
            <div className="relative w-40 shrink-0 overflow-hidden rounded-lg border border-sg-border bg-sg-surface-2" style={{aspectRatio: `${size.width}/${size.height}`}}>
              <img src={background.url} alt={`Zonen ${zone.label} i ${background.label}`} className="absolute max-w-none"
                style={{width: `${100 / width}%`, height: `${100 / height}%`, left: `${-x / width * 100}%`, top: `${-y / height * 100}%`}} />
            </div>
            <div className="grid min-w-0 flex-1 gap-1 text-[13px]">
              <span className="font-medium">Referens · zon {size.width} × {size.height} px</span>
              <span className="text-sg-muted">{offer.loop === 'first-last'
                ? 'Bara zonen skickas. Första och sista bildruta är samma bild, så att loopen sluter.'
                : 'Bara zonen skickas. Modellen tar bara första bildrutan; loopen vilar på beskrivningen och kan få en synlig skarv.'}</span>
            </div>
          </div>
          <div className="rounded-lg border border-sg-border bg-sg-surface-2 p-3">
            <KV items={[['Pris (från servern)', `${formatUsd(offer.usd)} · ${offer.seconds} s (${offer.credits} krediter)`],
              ['Resultat', 'Tyst rörelseklipp (motion-clip) som fyller effektens klipp'],
              ['Dagens gräns', `${status?.remaining ?? 0} av ${status?.dailyLimit ?? 0} kvar i dag på den här servern`]]} />
          </div>
          {formError ? <p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-sg-danger">{formError}</p> : null}
        </> : null}
      </> : null}

      {phase === 'starting' ? <p role="status" className="m-0">Beställer hos Runway… Stäng inte sidan.</p> : null}
      {phase === 'waiting' ? <div role="status" className="grid gap-1">
        <strong>Runway skapar klippet{progress !== null ? ` · ${Math.round(progress * 100)} %` : ''}</strong>
        {taskId ? <span className="text-sg-muted">Jobb <code className={mono}>{taskId}</code></span> : null}
        <span className="text-xs text-sg-muted">Det tar oftast några minuter. Du kan stänga rutan: jobbet fortsätter hos Runway och hämtas när du öppnar Skapa bakgrundsloop på samma zon igen (inte efter att sidan laddats om).</span>
      </div> : null}
      {phase === 'filling' ? <p role="status" className="m-0">Klippet är klart. Registrerar det och fyller effekten…</p> : null}
      {phase === 'done' ? <p role="status" className="m-0 text-sg-ok">Klippet är registrerat i biblioteket och ifyllt i effekten. Klicka Använd i miljöutkast för att spara det i miljön.</p> : null}
      {phase === 'problem' && problem ? <div role="alert" className="grid gap-2 rounded-lg bg-sg-danger-bg px-3 py-2 text-sg-danger">
        <span>{problem.message}{known && !['network', 'unknown', 'timeout', 'refused'].includes(known.code) ? <> <code className={mono}>{known.code}</code></> : null}</span>
        {portal ? <span className="text-sg-text">{taskId ? <>Jobb <code className={mono}>{taskId}</code> kan synas i Runway-portalen.</> : 'Jobbet kan synas i Runway-portalen.'}{known?.step === 'start' && known.uncertain ? ' Beställ inte igen innan du har kontrollerat där.' : ''}</span> : null}
      </div> : null}
    </div>
  </Dialog>;
}
