import { lifecycleMessage, type DealerRetirementImpact } from '../../lib/studio-lifecycle.mjs';
import { ConfirmAcknowledgement, ConfirmDialog } from '../ui/dialog';
import { cn, focusRing, plural } from '../ui/kit';

export type DealerRetirementReview = {
  request: number; id: string; name: string; revision: string; replacementDealerId: string|null;
  checking: boolean; impact?: DealerRetirementImpact; discardRestore: boolean; error: string;
};

export function DealerRetirementDialog({review,busy,disabled,stale,onReplacement,onDiscardRestore,onConfirm,onCancel}:{
  review: DealerRetirementReview|null; busy: boolean; disabled: boolean; stale: boolean;
  onReplacement: (id:string|null)=>void; onDiscardRestore: (checked:boolean)=>void; onConfirm: ()=>void; onCancel: ()=>void;
}) {
  const impact=review?.impact;
  const selected=impact?.replacements.find(row=>row.id===review?.replacementDealerId);
  const blocked=Boolean(impact?.blockers.length);
  const ready=Boolean(impact&&!blocked&&(!impact.replacementRequired||selected?.compatible)&&(!impact.restoreRooms.length||review?.discardRestore));
  const error=stale?'Registret har ändrats. Stäng dialogen och granska avvecklingen igen.':review?.error||'';
  const operatorName=(id:string)=>impact?.operators.find(row=>row.id===id)?.name??id;
  const roomName=(room:DealerRetirementImpact['rooms'][number])=>`${room.name} (${room.id}) · ${operatorName(room.operatorId)}`;
  return <ConfirmDialog open={review!==null} title={`Avveckla ${review?.name??'dealer'}`} description="Dealern frikopplas och flyttas till papperskorgen. Berörda kopplingar uppdateras tillsammans. En återställning ger en tom dealer utan tidigare rum eller tal."
    checking={review?.checking} checkingLabel="Kontrollerar spelbord, bolag, scener och återställning…" busy={busy} busyLabel="Avvecklar…" error={error}
    consequences={impact?[
      `${plural(impact.mediaCount,'mediefil','mediefiler')} bevaras i lagringen. Permanent radering är en separat åtgärd i papperskorgen.`,
      impact.rooms.length?`Spelbord som byter dealer: ${impact.rooms.map(roomName).join('; ')}.`:'Inga spelbord behöver byta dealer. Ingen ersättare behövs.',
      impact.operators.length?`Berörda bolag: ${impact.operators.map(row=>`${row.name} (${row.id})`).join(', ')}.`:'Inga bolag berörs.',
      impact.compositions.length?`Berörda scener: ${impact.compositions.map(row=>`${row.label} (${row.id})`).join(', ')}.`:'Inga scener berörs.',
      ...(impact.drafts.length?[`Sparade bolagsutkast uppdateras: ${impact.drafts.map(row=>operatorName(row.operatorId)).join(', ')}.`]:[]),
      ...(impact.restoreRooms.length?[`Sparad återställning släpps för: ${impact.restoreRooms.map(roomName).join('; ')}. Rummen öppnas inte.`]:[]),
    ]:[]}
    confirmLabel={impact&&!error?'Avveckla dealer':undefined} confirmDisabled={disabled||!ready} cancelLabel={error?'Stäng':'Avbryt'} onConfirm={onConfirm} onCancel={onCancel}>
    {impact?.replacementRequired&&<div className="grid gap-2">
      <label className="grid gap-1.5 font-semibold text-sg-text">Ersättare för spelborden
        <select value={review?.replacementDealerId??''} disabled={busy||stale||disabled} onChange={event=>onReplacement(event.target.value||null)} className={cn('h-10 w-full rounded-lg border border-sg-border bg-sg-surface px-3 text-[13.5px] font-normal',focusRing)}>
          <option value="">Välj en kompatibel dealer</option>
          {impact.replacements.map(row=><option key={row.id} value={row.id} disabled={!row.compatible}>{row.label} · {row.id}{row.compatible?'':' · kan inte användas'}</option>)}
        </select>
      </label>
      {!impact.replacements.some(row=>row.compatible)&&<p className="m-0">Ingen kompatibel ersättare finns. Avvecklingen kan inte genomföras.</p>}
      {impact.replacements.some(row=>!row.compatible)&&<ul className="m-0 grid gap-1 pl-4 text-[13px]">{impact.replacements.filter(row=>!row.compatible).map(row=><li key={row.id}>{row.label} · {row.id}: {row.blockers.map(lifecycleMessage).join(' ')}</li>)}</ul>}
    </div>}
    {impact?.blockers.length? <div role="alert" className="rounded-lg bg-sg-warn-bg px-3 py-2 text-[13.5px] text-sg-warn">{impact.blockers.map((code,index)=><p className="m-0" key={index}>{lifecycleMessage(code)}</p>)}</div>:null}
    {impact?.restoreRooms.length?<ConfirmAcknowledgement checked={Boolean(review?.discardRestore)} disabled={busy||stale||disabled} label="Jag godkänner att de angivna spelbordens sparade återställning släpps. De kan inte återställas med den här dealern." onChange={onDiscardRestore}/>:null}
  </ConfirmDialog>;
}
