"use client"

import {useEffect,useRef,useState} from 'react'
import {dealerPersonaProfileView,normalizeDealerPersonaProfile,DEALER_PERSONA_LIMITS,DEALER_REPLY_STYLE_LIMITS,DEALER_TABLE_RULES,type DealerPersonaProfile as Profile} from '../../../../../../packages/presentation/contracts/dealer-chat-persona.mjs'
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs'

const errors:Record<string,string>={
  studio_conflict:'Projektet har ändrats. Läs om innan du sparar.',
  studio_persona_changed:'Någon annan har ändrat personligheten under tiden. Din text är kvar; Spara personlighet en gång till skriver över den.',
  studio_dealer_persona_invalid:'Kontrollera språk, svarslängd och personlighetens textlängd.',
  studio_dealer_missing:'Dealern finns inte längre i projektet.',
  studio_login_required:'Logga in igen.',
  studio_request_rejected:'Du saknar behörighet att ändra personligheten.',
}
/** Personlighet: saved straight into the project with the project's current
 * revision. A revision someone else moved meanwhile is re-read through
 * `onRefresh` and the save retried once; only a persona that someone else
 * changed stops the save, with the typed text kept. */
export function DealerPersonaProfile({project,dealer,blocked=false,projectDirty=false,onSaved,onBusyChange,onDirtyChange,onRefresh}:{project:StudioProject;dealer:StudioProject['dealers'][number];blocked?:boolean;projectDirty?:boolean;onSaved:(project:StudioProject)=>void;onBusyChange?:(busy:boolean)=>void;onDirtyChange?:(dirty:boolean)=>void;onRefresh?:()=>Promise<StudioProject|null>}){
  const view=dealerPersonaProfileView(dealer)
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Profile>(view.profile)
  // The persona the form was opened from: a saved persona that no longer matches it was changed by someone else.
  const [opened,setOpened]=useState(()=>JSON.stringify(view.profile))
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const pending=useRef<AbortController|null>(null),latest=useRef({project,dealerId:dealer.id,projectDirty,onSaved,onBusyChange,onDirtyChange,onRefresh})
  latest.current={project,dealerId:dealer.id,projectDirty,onSaved,onBusyChange,onDirtyChange,onRefresh}
  const dirty=editing&&JSON.stringify(draft)!==JSON.stringify(view.profile)
  useEffect(()=>{onDirtyChange?.(dirty)},[dirty,onDirtyChange])
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;latest.current.onBusyChange?.(false);latest.current.onDirtyChange?.(false)},[])
  const disabled=blocked||projectDirty||busy
  function open(){if(disabled)return;setDraft(view.profile);setOpened(JSON.stringify(view.profile));setError('');setNotice('');setEditing(true)}
  const personaOf=(source:StudioProject)=>{const row=source.dealers.find(item=>item.id===dealer.id);return row?JSON.stringify(dealerPersonaProfileView(row).profile):null}
  async function save(){
    if(disabled||pending.current)return
    // A persona someone else saved since the form opened is said once; the next save writes over it on purpose.
    const current=personaOf(project)
    if(current!==null&&current!==opened){setOpened(current);setError(errors.studio_persona_changed);return}
    let personaProfile:Profile
    try{personaProfile=normalizeDealerPersonaProfile(draft)}catch{setError(errors.studio_dealer_persona_invalid);return}
    // The project the save was made against. A late answer never replaces a project, dealer or draft that moved
    // meanwhile; a re-read through onRefresh moves it on purpose.
    const controller=new AbortController(),startingDealer=dealer.id;let expected=project
    pending.current=controller;setBusy(true);onBusyChange?.(true);setError('');setNotice('')
    const post=async(revision:string)=>{
      const response=await fetch('/admin-app/api/dealers/persona',{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({dealerId:dealer.id,expectedRevision:revision,personaProfile})})
      const result=await response.json().catch(()=>({}))
      return {ok:response.ok,result,code:result.code??result.error}
    }
    try{
      let outcome=await post(expected.revision)
      if(pending.current!==controller)return
      if(!outcome.ok&&outcome.code==='studio_conflict'&&latest.current.onRefresh&&latest.current.project===expected){
        // A re-read that fails keeps the conflict's own words; a draft that went dirty meanwhile is not saved over.
        let fresh:StudioProject|null=null
        try{fresh=await latest.current.onRefresh()}catch{fresh=null}
        if(pending.current!==controller)return
        if(fresh&&!latest.current.projectDirty){
          const refreshed=personaOf(fresh)
          if(refreshed!==null&&refreshed!==opened){setOpened(refreshed);throw Error(errors.studio_persona_changed)}
          expected=fresh
          outcome=await post(fresh.revision)
          if(pending.current!==controller)return
        }
      }
      if(latest.current.project!==expected||latest.current.dealerId!==startingDealer||latest.current.projectDirty)throw Error(errors.studio_conflict)
      if(!outcome.ok||!outcome.result.project)throw Error(errors[outcome.code]??'Personligheten kunde inte sparas.')
      latest.current.onSaved(outcome.result.project);setEditing(false);setNotice('Personligheten är sparad. Publicera som vanligt för att använda den vid spelborden.')
    }catch(cause){if(pending.current===controller)setError(cause instanceof Error?cause.message:'Personligheten kunde inte sparas.')}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);latest.current.onBusyChange?.(false)}}
  }
  return <section className="mt-4 space-y-2 rounded-lg border border-border p-3" aria-label="Personlighet och beteende">
    <p className="text-sm"><strong>Personlighet och beteende</strong> · {view.source==='saved'?'Sparad':view.source==='automatic'?'Automatisk persona · redigera för att anpassa':'Standardförslag'}</p>
    <p className="text-xs text-muted-foreground">Styr textchatt och val bland godkända reaktionsklipp i delade blackjackrum. OpenClaw får texten som dealerns personlighet, aldrig som regler. Börjar gälla efter publicering.</p>
    {projectDirty&&<p className="text-xs text-muted-foreground">Spara eller återställ utkastet först.</p>}
    {!editing&&<><p className="text-xs text-muted-foreground">{view.source==='automatic'?'Spelbordets språk':view.profile.language==='sv'?'Svenska':'Engelska'} · högst {view.profile.replyStyle.maxSentences===1?'en mening':`${view.profile.replyStyle.maxSentences} meningar`} och {view.profile.replyStyle.maxCharacters} tecken</p><p className="text-sm whitespace-pre-wrap">{view.profile.persona}</p><button type="button" className="studio-button" disabled={disabled} onClick={open}>Ändra personlighet</button></>}
    {editing&&<form className="space-y-2" onSubmit={event=>{event.preventDefault();void save()}}>
      <label className="studio-field">Språk<select disabled={disabled} value={draft.language} onChange={event=>setDraft({...draft,language:event.target.value as Profile['language']})}><option value="sv">Svenska</option><option value="en">Engelska</option></select></label>
      <label className="studio-field">Ton och personlighet<textarea disabled={disabled} value={draft.persona} maxLength={DEALER_PERSONA_LIMITS.persona} rows={5} onChange={event=>setDraft({...draft,persona:event.target.value})}/></label>
      <label className="studio-field">Stil vid klippval (valfritt)<textarea disabled={disabled} value={draft.presentationStyle} maxLength={DEALER_PERSONA_LIMITS.presentationStyle} rows={3} onChange={event=>setDraft({...draft,presentationStyle:event.target.value})} placeholder="Till exempel lugna nickningar och försiktiga leenden"/></label>
      <fieldset className="grid grid-cols-2 gap-2" disabled={disabled}><legend className="text-sm">Svarslängd i chatten</legend>
        <label className="studio-field">Meningar<select value={draft.replyStyle.maxSentences} onChange={event=>setDraft({...draft,replyStyle:{...draft.replyStyle,maxSentences:Number(event.target.value)}})}>{Array.from({length:DEALER_REPLY_STYLE_LIMITS.maxSentences.max-DEALER_REPLY_STYLE_LIMITS.maxSentences.min+1},(_,i)=>DEALER_REPLY_STYLE_LIMITS.maxSentences.min+i).map(count=><option key={count} value={count}>{count===1?'Högst en':`Högst ${count}`}</option>)}</select></label>
        <label className="studio-field">Tecken<input type="number" inputMode="numeric" min={DEALER_REPLY_STYLE_LIMITS.maxCharacters.min} max={DEALER_REPLY_STYLE_LIMITS.maxCharacters.max} step={10} value={draft.replyStyle.maxCharacters} onChange={event=>setDraft({...draft,replyStyle:{...draft.replyStyle,maxCharacters:Number(event.target.value)}})}/></label>
      </fieldset>
      <section aria-label="Regler för bordet" className="space-y-1 rounded border border-border p-2"><p className="text-sm"><strong>Regler för bordet</strong> · gäller alltid</p>
        <ul className="list-disc pl-4 text-xs text-muted-foreground">{DEALER_TABLE_RULES.map(rule=><li key={rule}>{rule}</li>)}</ul>
        <p className="text-xs text-muted-foreground">Reglerna ligger i servern och kan inte ändras här. Text i personligheten som säger emot dem följs inte.</p></section>
      <p className="text-xs text-muted-foreground">Ton och stil väljer bland tillåtna klipp. Exakta villkor ställs på klippen: vad spelaren skrev och vad dealern har sagt är olika händelser. Personligheten ändrar inga spelregler.</p>
      <div className="flex flex-wrap gap-2"><button className="studio-button" type="submit" disabled={disabled||!draft.persona.trim()}>Spara personlighet</button><button className="studio-button" type="button" disabled={busy} onClick={()=>setEditing(false)}>Avbryt</button></div>
    </form>}
    {busy&&<p role="status" className="text-xs">Sparar personligheten…</p>}{notice&&<p role="status" className="text-xs">{notice}</p>}{error&&<p role="alert" className="text-xs text-red-400">{error}</p>}
  </section>
}
