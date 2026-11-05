import {useEffect,useRef,useState} from 'react';
import {ExternalLink} from 'lucide-react';
import Link from '../../../runtime/navigation';
import {Badge,Button,cn,TechnicalDetails} from '../ui/kit';
import {Dialog} from '../ui/dialog';
import {publishRoomRelease,readRoomRelease,roomReleaseAreas,roomReleaseBlocker,roomReleaseButton,roomReleaseCanPublish,roomReleaseNotice,roomReleaseReceiptText,
  type RoomReleasePreview,type RoomReleaseReceipt} from '../../lib/room-release.mjs';
import {runBlockerAction} from '../../lib/blocker-view.mjs';

// Spelbordets enda publicering (ADMIN-FORENKLING §7): en tyst statusrad under spelbordets flikar med vyns enda
// primära knapp, rutan "Det här ändras jämfört med det publicerade" och ett kvitto. Kan publiceringen inte göras
// säger raden varför i stället för att visa en inaktiv knapp (docs/design/README.md, R1 och R3). Servern
// (lib/rooms/room-release.mjs) gör alla kontroller; här skickas förhandsvisningens token och revisioner, och inget
// försök upprepas automatiskt. Föräldern sätter `key` per bolag och spelbord, så kvitto, fel och ruta aldrig följer
// med till ett annat spelbord.
type Status='idle'|'loading'|'ready'|'error';
export type RoomReleaseProps={operatorId:string;roomId:string;roomName:string;
  /** Öppet, publicerat blackjack-spelbord; annars svarar servern 404 och inget läses. */
  eligible:boolean;
  /** Varför publiceringen väntar (osparade ändringar, pågående sparning); tom när den kan göras. */
  blockedBy?:string;
  /** Ändras när editorn sparat eller registret lästs om: jämförelsen läses då igen. */
  refreshKey?:string;
  playUrl?:string|null;rooms?:{id:string;name:string}[];
  /** Dealerns namn ur registret; bakgrund och bordsgrafik visas med id. */
  dealerName?:(id:string)=>string;
  onBusyChange?:(busy:boolean)=>void;onPublished?:(receipt:RoomReleaseReceipt)=>void};

const linkClass='inline-flex items-center gap-1 font-semibold text-sg-accent-text no-underline hover:underline [&_svg]:size-3.5';
// The quiet row under the tabs: what the room's publication state is, and Publicera only when it works.
const rowClass='flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-sg-line-2 pb-3 text-[13px]';
const lower=(text:string)=>text.charAt(0).toLowerCase()+text.slice(1);

export function RoomRelease({operatorId,roomId,roomName,eligible,blockedBy='',refreshKey='',playUrl,rooms=[],dealerName,onBusyChange,onPublished}:RoomReleaseProps) {
  const [status,setStatus]=useState<Status>('idle');
  const [preview,setPreview]=useState<RoomReleasePreview|null>(null);
  const [readError,setReadError]=useState('');
  const [open,setOpen]=useState(false);
  const [publishing,setPublishing]=useState(false);
  const [publishError,setPublishError]=useState('');
  const [notice,setNotice]=useState('');
  // Ett hinder med en knapp som åtgärdar det direkt (Mät omätta klipp): räknare, sedan ny jämförelse.
  const [fixing,setFixing]=useState('');
  // Efter ett fel (eller okänt utfall) måste förhandsvisningen läsas in igen innan nästa försök.
  const [mustReload,setMustReload]=useState(false);
  const [receipt,setReceipt]=useState<RoomReleaseReceipt|null>(null);
  const [reads,setReads]=useState(0);
  const lock=useRef(false),callbacks=useRef({onBusyChange,onPublished});
  callbacks.current={onBusyChange,onPublished};
  const receiptRef=useRef<HTMLDivElement>(null),announced=useRef('');
  // Whether the last finished read offered Publicera: a re-read (after a save, or when the dialog opens) keeps the
  // button in place, so it does not flicker away and the dialog can return focus to it.
  const offeredBefore=useRef(false);
  // Efter en lyckad publicering flyttas fokus till kvittot (rutan har stängts).
  useEffect(()=>{if(receipt)receiptRef.current?.focus();},[receipt]);

  useEffect(()=>{
    if(!eligible){setStatus('idle');setPreview(null);return undefined;}
    const controller=new AbortController();
    setStatus('loading');setReadError('');
    readRoomRelease({operatorId,roomId,signal:controller.signal}).then(result=>{
      if(controller.signal.aborted)return;
      if(result.ok){setPreview(result.preview);setStatus('ready');setMustReload(false);}
      else{setPreview(null);setReadError(result.error);setStatus('error');}
    }).catch(()=>{});
    return ()=>controller.abort();
  },[operatorId,roomId,eligible,refreshKey,reads]);

  if(!eligible)return <section aria-label="Spelbordets publicering" data-release-state="unavailable" className={cn(rowClass,'mb-1')}>
    <p className="m-0 flex flex-wrap items-center gap-2 text-sg-muted"><Badge tone="off" dot>Kan inte publiceras</Badge>
      <span>Spelbordet publiceras här när det är öppet och ingår i bolagets publicerade tilldelning.</span></p>
  </section>;

  const button=roomReleaseButton({status,preview,blockedBy});
  const reload=()=>{setPublishError('');setNotice('');setReads(value=>value+1);};
  async function fix(dealerIds:string[]){
    if(lock.current)return;
    lock.current=true;setFixing('Mäter…');
    try{const result=await runBlockerAction({label:'',href:null,run:'measure'},{dealerIds,onProgress:({done,total})=>setFixing(`Mäter ${done}/${total}…`)});
      reload();setFixing(result.ok?result.message??'':'');if(!result.ok)setPublishError(result.error??'');}
    finally{lock.current=false;}
  }
  function openDialog(){setPublishError('');setOpen(true);reload();}
  async function publish(){
    if(!preview||lock.current||mustReload||blockedBy||!roomReleaseCanPublish(preview))return;
    lock.current=true;setPublishing(true);setPublishError('');callbacks.current.onBusyChange?.(true);
    try{
      const result=await publishRoomRelease({preview});
      if(!result.ok){if(roomReleaseNotice(result))setNotice(result.error);else setPublishError(result.error);setMustReload(true);return;}
      setReceipt(result.receipt);setOpen(false);
      callbacks.current.onPublished?.(result.receipt);
      reload();
    }finally{lock.current=false;setPublishing(false);callbacks.current.onBusyChange?.(false);}
  }
  const dealerId=preview?.candidate?.dealerId??preview?.live?.dealerId??null;
  // Spelbordens namn för området Utseende (bolagets utkast kan gälla flera spelbord).
  const areas=roomReleaseAreas(preview,{dealerName,rooms});
  const blockers=preview?.blockers??[];
  const canPublish=status==='ready'&&!mustReload&&!blockedBy&&!publishing&&roomReleaseCanPublish(preview);
  // Statusregionen annonserar bara slutlägen och fel, inte "Jämför…" vid varje omläsning.
  if(status==='ready'||status==='error')announced.current=status==='error'?readError:button.hint;
  // Publicera is the view's one primary and is shown only when it opens the comparison; otherwise the row says why.
  // While a re-read runs, the button stays if the last read offered it (or the dialog is open over it).
  const loading=status==='loading'||status==='idle';
  const offered=publishing||open||(loading?offeredBefore.current&&!blockedBy:!button.disabled);
  if(!loading)offeredBefore.current=!button.disabled;
  const state=status==='error'?readError:offered||loading?button.hint
    :blockedBy?'Kan inte publiceras än: '+lower(blockedBy):button.label+': '+lower(button.hint);
  // Nothing to publish can go stale (a save elsewhere, another publication): the row can read the comparison again.
  const canReread=!offered&&!loading&&!blockedBy;

  return <section aria-label="Spelbordets publicering" className="mb-1 grid gap-3">
    <div className={rowClass} data-release-state={offered?'ready':loading?'loading':'waiting'}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {preview&&<Badge tone="live" dot>Publicerad version {preview.revisions.package}</Badge>}
        <p className="m-0 text-sg-muted" aria-hidden="true">{state}</p>
        <p role="status" className="sr-only">{announced.current}</p>
      </div>
      {offered&&<Button variant="primary" data-action="room-release" disabled={publishing} onClick={openDialog}>{publishing?'Publicerar…':'Publicera'}</Button>}
      {canReread&&<Button variant="ghost" size="sm" data-action="room-release-reload" onClick={reload}>Läs in igen</Button>}
    </div>
    <div role="status" data-release-receipt="">{receipt&&<div ref={receiptRef} tabIndex={-1} className="grid gap-1 rounded-lg bg-sg-ok-bg px-3.5 py-2.5 text-[13px] text-sg-ok outline-none">
      <p className="m-0"><strong className="font-semibold">{roomReleaseReceiptText(receipt)}</strong></p>
      {playUrl&&<p className="m-0"><a className={linkClass} href={playUrl} target="_blank" rel="noopener">Öppna i spelet<ExternalLink aria-hidden="true"/></a></p>}
      <TechnicalDetails className="mt-1" items={[['configVersion',receipt.configVersion],['Publicerad version före',String(receipt.previousPackageRevision)],
        ['Publicerad version efter',String(receipt.packageRevision)],['Publicerat (UTC)',receipt.publishedAt],['Av',receipt.actor]]}/>
    </div>}</div>
    <Dialog open={open} size="lg" busy={publishing} ariaBusy={status==='loading'||publishing} onClose={()=>setOpen(false)}
      title="Det här ändras jämfört med det publicerade"
      description={`${roomName}${preview?` · publicerad version ${preview.revisions.package}`:''}`}
      footer={<>
        <Button onClick={()=>setOpen(false)} disabled={publishing}>Avbryt</Button>
        <Button onClick={reload} disabled={publishing||status==='loading'}>Läs in igen</Button>
        <Button variant="primary" data-action="room-release-confirm" disabled={!canPublish} onClick={()=>void publish()}>{publishing?'Publicerar…':'Publicera nu'}</Button>
      </>}>
      {status==='loading'?<p role="status" className="m-0 text-sg-muted">Jämför sparat läge med det publicerade…</p>
        :status==='error'?<p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-sg-danger">{readError}</p>
        :preview&&<div className="grid gap-4">
          {blockers.length>0&&<div role="alert" className="grid gap-1.5 rounded-lg border border-sg-danger-line bg-sg-danger-bg px-3.5 py-3 text-[13.5px] text-sg-danger">
            <p className="m-0 font-semibold">{blockers.length===1?'Ett hinder':blockers.length+' hinder'} före publicering</p>
            <ul className="m-0 grid gap-1 pl-4">{blockers.map((blocker,index)=>{const view=roomReleaseBlocker(blocker,{roomId,dealerId,dealerName:dealerId&&dealerName?dealerName(dealerId):'',rooms,language:preview.gameConfig?.language});
              return <li key={index} data-blocker={blocker.code}>{view.text}{view.run==='measure'&&dealerId?<> <Button size="sm" data-action="blocker-measure" disabled={fixing.endsWith('…')||publishing} onClick={()=>void fix([dealerId])}>{view.linkLabel}</Button></>
                :view.run==='reload'?<> <Button size="sm" onClick={reload} disabled={publishing}>{view.linkLabel}</Button></>
                :view.href&&<> <Link className={cn(linkClass,'text-sg-danger underline')} href={view.href}>{view.linkLabel}</Link></>}</li>;})}</ul>
            {fixing&&<p role="status" className="m-0 text-sg-text">{fixing}</p>}
          </div>}
          {!preview.changed&&!blockers.length&&<p className="m-0 text-sg-muted">Sparat läge är detsamma som det publicerade. Inget att publicera.</p>}
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2.5">
            {areas.map(area=><div key={area.area} className="contents" data-area={area.area} data-changed={area.changed||undefined}>
              <dt className="font-semibold text-sg-text">{area.label}</dt>
              <dd className="m-0 min-w-0">{area.changed?<ul className="m-0 grid gap-0.5 pl-4">{area.rows.map((row,index)=><li key={index}>{row}</li>)}</ul>
                :<span className="text-sg-muted">oförändrat</span>}</dd>
            </div>)}
          </dl>
          {(preview.materialWarnings?.length??0)>0&&<p role="note" className="m-0 rounded-lg bg-sg-warn-bg px-3 py-2 text-[13px] text-sg-warn">Bolagsmaterialet har varningar som följer med publiceringen.</p>}
        </div>}
      {notice&&<p role="status" data-release-notice="" className="mb-0 mt-3 rounded-lg bg-sg-surface-2 px-3 py-2 text-[13.5px] text-sg-muted">{notice}</p>}
      {publishError&&<p role="alert" className="mb-0 mt-3 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13.5px] text-sg-danger">{publishError}</p>}
    </Dialog>
  </section>;
}
