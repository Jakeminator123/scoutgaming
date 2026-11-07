// Ersätt: valet av ersättare och bekräftelsen med det servern kontrollerat. Båda är rena funktioner som ger kitets
// dialoger, så att materialbiblioteket (registered-material-library.tsx) och nya Admins Material (components/admin/
// material-replace-tool.tsx) visar samma steg. Själva ersättningen går genom LayerAssetManager.
import type {LayerAsset} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type {MaterialReplacePlanView} from '../../../../components/layer-asset-manager';
import {ConfirmDialog,Dialog} from '../ui/dialog';
import {Button,plural} from '../ui/kit';

export type MaterialReplaceChoice={open:boolean;label:string;role:LayerAsset['role'];standard:boolean;replacements:{id:string;label:string}[];choice:string;disabled:boolean;
  description?:string;onChoice:(id:string)=>void;onClose:()=>void;onReplace:(id:string)=>void};

/** Steg 1: välj ersättaren. "Visa vad som ändras" stänger valet och låter servern kontrollera. */
export function replaceChoiceDialog({open,label,role,standard,replacements,choice,disabled,description='Alla aktiva val av filen flyttas till ersättaren. Originalet finns kvar.',onChoice,onClose,onReplace}:MaterialReplaceChoice){
  return <Dialog open={open} title={'Ersätt '+label} description={description} onClose={onClose}
    footer={<><Button onClick={onClose}>Avbryt</Button><Button disabled={disabled||!choice} onClick={()=>{onClose();onReplace(choice);}}>Visa vad som ändras</Button></>}>
    <label className="grid gap-1.5 text-[13.5px] font-semibold">Ersättare<select className="h-10 rounded-lg border border-sg-border bg-sg-surface px-3 font-normal" value={choice} onChange={event=>onChoice(event.target.value)}>
      <option value="">Välj material</option>{standard&&<option value="@standard">Standardmaterialvalets {role==='table'?'bordsgrafik':'bakgrund'}</option>}
      {replacements.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
  </Dialog>;
}

/** Steg 2: det servern kontrollerat (miljöer, publicerade spelbord, bolag); Ersätt skickar just den kontrollen. */
export function replacePlanDialog(plan:MaterialReplacePlanView){
  const impact=plan.impact,rooms=impact.rooms.map(room=>`${room.name} · ${impact.operators.find(operator=>operator.id===room.operatorId)?.name??'okänt bolag'}`);
  return <ConfirmDialog open title={`Ersätt ${impact.label}?`} busy={plan.busy} busyLabel="Sparar…"
    description={`Aktiva val ersätts med ${impact.replacement?.label??'ersättaren'}. Originalet finns kvar och kan tas bort separat. Historiken behålls.`}
    consequences={[`Ersätts i ${plural(impact.compositions.length,'miljö','miljöer')}${impact.compositions.length?': '+impact.compositions.map(row=>row.label).join(', '):''}`,
      rooms.length?`${plural(rooms.length,'publicerat spelbord','publicerade spelbord')} får ersättaren: ${rooms.join(', ')}`:'Inga publicerade spelbord påverkas',
      'Händelsestyrda klipp för den gamla filen tas bort från de nya valen. Arkiverade dealerutkast behålls.',
      ...(impact.standardAppearance?[`Standardmaterialvalets ${impact.role==='table'?'bordsgrafik':'bakgrund'} används. ${impact.retainedWindows??0} låsta spelfönster behåller originalet.`]:[]),
      ...(impact.operators.length?[`Publiceringen ändras hos ${impact.operators.map(row=>row.name).join(', ')}`]:[])]}
    confirmLabel="Ersätt" confirmDisabled={impact.archiveBlocked} danger={false} onConfirm={plan.onConfirm} onCancel={plan.onCancel}>
    {plan.replacementControl}
  </ConfirmDialog>;
}
