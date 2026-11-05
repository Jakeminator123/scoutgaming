import {useEffect,useState} from 'react';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {TABLE_STANDARD_RESET,tableStandardPath,type TableStandardRead,type TableStandardView} from '../../lib/scenes/table-standard-view.mjs';

/** The film bank's Standardbord for the dealer and table graphic in view, read while Placera is shown. Never
 *  writes: a failed read shows no row, since the environment is placed by hand as before. */
export function useTableStandard({dealerId,compositionId,tableId,refreshKey}:{dealerId:string;compositionId?:string;tableId?:string;refreshKey?:string|number|null}):TableStandardRead|null {
  const [read,setRead]=useState<{key:string;value:TableStandardRead}|null>(null);
  const key=[dealerId,compositionId??'',tableId??'',refreshKey??''].join('\n');
  useEffect(()=>{
    if(!dealerId||!compositionId)return;
    const controller=new AbortController();
    void fetch(labUrl(tableStandardPath(dealerId,{compositionId,tableId})),{credentials:'same-origin',signal:controller.signal})
      .then(async response=>{const body=await response.json().catch(()=>null);if(!controller.signal.aborted&&response.ok&&body&&'standard' in body)setRead({key,value:body});})
      .catch(()=>{});
    return ()=>controller.abort();
  },[key]);
  return read?.key===key?read.value:null;
}

/** One quiet row under the material selects: the standard's state first, then the secondary
 *  Återställ till standarden only when it would change the draft (docs/design R1, R3). */
export function TableStandardRow({view,disabled,onReset}:{view:TableStandardView|null;disabled:boolean;onReset:()=>void}) {
  if(!view)return null;
  const tone=view.tone==='warn'?'bg-sg-warn-bg text-sg-warn':view.tone==='ok'?'bg-sg-ok-bg text-sg-ok':'bg-sg-surface-2 text-sg-muted';
  return <div role="status" data-table-standard="" className={'flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-[13px] '+tone}>
    <p className="m-0 grid gap-0.5"><span>{view.text}</span><small>{view.detail}</small>{view.note&&<small>{view.note}</small>}</p>
    {view.action&&<button type="button" className="studio-button" data-action="table-standard-reset" disabled={disabled} onClick={onReset}>{TABLE_STANDARD_RESET}</button>}
  </div>;
}
