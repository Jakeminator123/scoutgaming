'use client';

// Facket till höger på dealerns sida Klipp: tagningarna med högsta nummer först, spela (tal med ljud), Godkänn tal (för
// en tagning som väntar; talkedjans tagningar är redan godkända och står som Klar), Underkänn och Ta bort bedömning,
// Sätt som standard i facket, Ladda upp klipp och Ta bort. Varje ändring sparas
// direkt; spelborden får den när någon trycker Spara och publicera. Logiken ligger i dealer-slot.mjs.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ClipDeleteAction } from './tools/clip-delete-action';
import { createStudioClient, type VideoInventory, type Workspace } from './lib/admin-client.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { StudioRecordedSpeechVerdict } from '../../../../packages/presentation/contracts/studio-speech.mjs';
import { Badge, Btn, Note, TechnicalDetails, type Tone } from '../portal/ui';
import { ClipScreen, type ReelClip } from './dealer-clip-flow';
import { DealerClipRule } from './dealer-clip-rule-card';
import { BaseLoops, SlotVariant } from './dealer-slot-variants-panel';
import { busyHold, findSlot, reviewChoices, reviewSpeechTake, saveErrorText, saveSlotStandard, slotBank, slotLocks, slotStandard, slotTakes, standardChoice, takeName, uploadToSlot, type SlotTake } from './dealer-slot.mjs';
import { ToolSurface } from './tool-surface';

const client = createStudioClient();

type Props = { row: ReelClip; nav: ReactNode; dealerId: string; workspace: Workspace;
  /** Sidan tar inga ändringar just nu (en publicering pågår). */
  locked: boolean;
  /** Håller sidan upptagen (navigeringsvakten och publiceringsspärren) tills frigöraren anropas; räknas, så flera samtidiga håll släpper inte varandra. */
  holdBusy: () => () => void;
  /** Sidan är upptagen, också av en körregel som fortfarande sparas från ett fack som stängts. */
  pageBusy: boolean;
  onProject: (project: StudioProject) => void;
  onInventory: (inventory: VideoInventory) => void;
  /** Läs dealern igen (efter en borttagning eller en samtidig ändring). */
  onReload: () => void };

/** Tagningen att lyssna på eller se: tal med ljud och spelkontroller, övriga klipp tysta i en slinga. */
function TakeScreen({ take }: { take: SlotTake }) {
  if (!take.available || !take.url) return <div className="clip-screen-empty" role="img" aria-label="Filen går inte att läsa"><b>Filen går inte att läsa</b><span>Läs in igen eller ta bort tagningen</span></div>;
  if (take.image) return <img className="clip-screen-media" src={take.url} alt="" />;
  if (take.audio) return <div className="clip-screen-empty"><audio key={take.url} src={take.url} controls preload="none" aria-label={`Lyssna: ${takeName(take)}`} /></div>;
  if (take.speech) return <video key={take.url} className="clip-screen-media" src={take.url} controls playsInline preload="metadata" aria-label={`Spela med ljud: ${takeName(take)}`} />;
  return <video key={take.url} className="clip-screen-media" src={take.url} autoPlay muted loop playsInline preload="auto" />;
}

export function DealerSlotPanel({ row, nav, dealerId, workspace, locked, holdBusy, pageBusy, onProject, onInventory, onReload }: Props) {
  const { project, inventory, catalog } = workspace;
  const slot = useMemo(() => findSlot(project, inventory, dealerId, row.slotId), [project, inventory, dealerId, row.slotId]);
  const takes = useMemo(() => slotTakes(project, inventory, dealerId, slot), [project, inventory, dealerId, slot]);
  const [chosen, setChosen] = useState(''), [working, setWorking] = useState(''), [notice, setNotice] = useState(''), [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null), abort = useRef<AbortController | null>(null);
  const [ruleSaves, setRuleSaves] = useState(0), [deleting, setDeleting] = useState(false);
  const holdRef = useRef(holdBusy); holdRef.current = holdBusy;
  // Fackets egna åtgärder och borttagningen håller sidan medan de pågår; de avbryts när facket stängs.
  useEffect(() => working ? holdRef.current() : undefined, [working]);
  useEffect(() => deleting ? holdRef.current() : undefined, [deleting]);
  useEffect(() => () => abort.current?.abort(), []);
  // Körregelns sparning håller sidan och facket tills den är klar, också om facket stängs under tiden.
  const holdRuleSave = useMemo(() => busyHold(setRuleSaves), []);
  const holdRule = useCallback(() => { const page = holdRef.current(), own = holdRuleSave(); let open = true; return () => { if (open) { open = false; own(); page(); } }; }, [holdRuleSave]);
  const take = takes.find(item => item.id === chosen) ?? takes.find(item => row.part === 'variant' && item.id === row.clip?.id) ?? takes.find(item => item.standard) ?? takes[0] ?? null;
  // Vilans beteendeklipp och extra grundloopar väljs inte här: Sätt som standard gäller facket och grundloopen.
  const standardAllowed = row.part !== 'variant';
  // Dealerns filmade givbank räknas en gång; valet avgörs per tagning (standardChoice). I givbanken (Maud, Vera …) väljer
  // spelet tagning efter händernas läge: facket säger det och har ingen Sätt som standard.
  const bank = useMemo(() => slotBank(project, inventory, dealerId), [project, inventory, dealerId]);
  // Tagningarnas namn som listan visar dem, för varianterna och grundlooparna.
  const names = useMemo(() => new Map(takes.map(item => [item.id, takeName(item)])), [takes]);
  const choice = standardAllowed && take ? standardChoice({ project, inventory, dealerId, slot, take, bank }) : null;
  const offerStandard = Boolean(choice && choice.code !== 'standard' && choice.code !== 'filmed-bank');
  const review = reviewChoices(take);
  const { disabled, deleteDisabled, switchDisabled } = slotLocks({ locked, working, ruleSaving: ruleSaves > 0, deleting, pageBusy, slot });
  const empty = !takes.length;

  async function act(label: string, action: (signal: AbortSignal) => Promise<string>) {
    if (disabled) return;
    const controller = new AbortController(); abort.current = controller;
    setWorking(label); setError(''); setNotice('');
    try { const text = await action(controller.signal); if (!controller.signal.aborted) setNotice(text); }
    catch (cause) { if (!controller.signal.aborted) setError(saveErrorText(cause)); }
    finally { if (abort.current === controller) { abort.current = null; setWorking(''); } }
  }
  const setStandard = () => act('Sparar…', async signal => {
    onProject(await saveSlotStandard({ client, project, inventory, dealerId, slot: slot!, videoId: take!.id, signal }));
    return 'Tagningen är standard i facket. Spara och publicera när spelborden ska få den.';
  });
  const judge = (verdict: StudioRecordedSpeechVerdict) => act('Sparar bedömningen…', async () => {
    onInventory(await reviewSpeechTake({ speech: take!.speech!, dealerId, verdict }));
    return verdict === 'approved' ? 'Talet är godkänt.' : verdict === 'rejected' ? 'Tagningen är underkänd och spelas inte.' : 'Bedömningen är borttagen. Tagningen väntar på granskning.';
  });
  const upload = (picked: File) => act('Laddar upp…', async signal => {
    const result = await uploadToSlot({ file: picked, project, dealerId, slot: slot!, signal });
    onInventory(result.inventory); setChosen(result.videoId);
    const fit = result.fit ? ` ${result.fit}` : '';
    // Ett tomt fack får det nya klippet som standard direkt (förvalet); annars väljer man själv.
    if (standardAllowed && !slotStandard(project, result.inventory, dealerId, slot!)) {
      try {
        onProject(await saveSlotStandard({ client, project, inventory: result.inventory, dealerId, slot: slot!, videoId: result.videoId, signal }));
        return `Klippet är uppladdat och är standard i facket.${fit}`;
      } catch (cause) { if (signal.aborted) throw cause; return `Klippet är uppladdat, men kunde inte bli standard: ${saveErrorText(cause)}${fit}`; }
    }
    return `Klippet är uppladdat. Tryck Sätt som standard i facket för att använda det.${fit}`;
  });

  return <>
    <div className="clip-screen">{take ? <TakeScreen key={take.id} take={take} /> : <ClipScreen row={row} playing muted loop />}</div>
    <h3>{row.label}</h3>
    <p className="clip-panel-when">{row.when}</p>
    {nav}
    {!slot ? <Note tone="warn" role="status">Facket kunde inte läsas. Läs in sidan igen.</Note> : <>
      <section className="clip-takes" aria-label="Tagningar i facket">
        <h4>Tagningar <span className="muted">{takes.length}</span></h4>
        {empty ? <p className="small muted">Inga klipp i facket än.</p>
          : <ul>{takes.map(item => <li key={item.id}><button type="button" className="clip-take" aria-pressed={item.id === take?.id} disabled={switchDisabled} onClick={() => { setChosen(item.id); setNotice(''); setError(''); }}>
            <span className="clip-take-name">{takeName(item)}{item.language ? <span className="muted"> · {item.language.split('-')[0].toUpperCase()}</span> : null}</span>
            <span className="clip-take-chips">{item.standard ? <Badge tone="ok">Standard</Badge> : null}{item.review ? <Badge tone={item.review.tone as Tone}>{item.review.label}</Badge> : null}</span>
          </button></li>)}</ul>}
      </section>
      {review ? <div className="clip-review" role="group" aria-label="Bedöm talet">
        <p className="small muted">Talkedjans tagningar godkänns automatiskt. Underkänn en tagning som inte ska spelas, eller välj en annan som standard.</p>
        <div className="actions">
          <Btn small disabled={disabled || !review.approve} onClick={() => void judge('approved')}>Godkänn tal</Btn>
          <Btn small disabled={disabled || !review.reject} onClick={() => void judge('rejected')}>Underkänn</Btn>
          {review.clear ? <Btn small disabled={disabled} onClick={() => void judge(null)}>Ta bort bedömning</Btn> : null}
        </div>
      </div> : null}
      {slot.eventId === 'idle.ready' && take ? <DealerClipRule key={take.id} project={project} inventory={inventory} dealerId={dealerId} slot={slot} videoId={take.id} disabled={disabled} hold={holdRule} onProject={onProject} /> : null}
      {/* Nyckeln är det klickade valet, inte den visade tagningen: Gör till huvudklipp byter standarden och därmed den
          visade tagningen, och då ska kvittot stå kvar; ett eget tagningsbyte, en uppladdning eller borttagning rensar det. */}
      {slot.eventId === 'idle.ready' && standardAllowed ? <BaseLoops key={chosen} project={project} inventory={inventory} dealerId={dealerId} slot={slot} takeId={take?.id ?? ''} disabled={disabled} hold={holdRule} onProject={onProject} names={names} /> : null}
      {slot.eventId !== 'idle.ready' && take ? <SlotVariant key={take.id} project={project} inventory={inventory} dealerId={dealerId} slot={slot} takeId={take.id} bank={bank} disabled={disabled} hold={holdRule} onProject={onProject} names={names} /> : null}
      <div className="actions clip-slot-actions">
        {offerStandard ? <Btn small tone="primary" disabled={disabled || choice?.code !== ''} onClick={() => void setStandard()}>Sätt som standard i facket</Btn> : null}
        <Btn small tone={empty ? 'primary' : 'default'} disabled={disabled} onClick={() => file.current?.click()}>Ladda upp klipp</Btn>
        <input ref={file} type="file" hidden accept=".mp4,.webm,video/mp4,video/webm" aria-label={`Ladda upp klipp till ${row.label}`}
          onChange={event => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) void upload(picked); }} />
        {take ? <ToolSurface><ClipDeleteAction key={take.id} inventory={inventory} catalog={catalog} dealerId={dealerId} videoId={take.id} disabled={deleteDisabled}
          onBusyChange={setDeleting} onDone={result => { if (result.kind === 'deleted') { setChosen(''); setNotice(result.notice); onReload(); } }} /></ToolSurface> : null}
      </div>
      {choice?.text && !(choice.code === 'filmed-bank' && locked) ? <p className="small muted">{choice.text}</p> : null}
      {working ? <p className="small muted" role="status">{working}</p> : null}
      {notice ? <p className="small" role="status">{notice}</p> : null}
      {error ? <Note tone="danger" role="alert">{error} <Btn small tone="ghost" onClick={onReload}>Läs in igen</Btn></Note> : null}
      {take?.speech?.exactText ? <p className="small clip-take-text">”{take.speech.exactText}”</p> : null}
      {take ? <TechnicalDetails items={[['Fil', take.label], ['Klippets id', take.id]]} /> : null}
    </>}
  </>;
}
