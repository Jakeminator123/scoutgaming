"use client"

import {useEffect,useRef,useState} from 'react'
import {dealerPersonaProfileView,normalizeDealerPersonaProfile,DEALER_PERSONA_LIMITS,type DealerPersonaProfile as Profile} from '../../../../../../packages/presentation/contracts/dealer-chat-persona.mjs'
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs'

const errors:Record<string,string>={
  studio_conflict:'Projektet har ändrats. Läs om innan du sparar.',
  studio_dealer_persona_invalid:'Kontrollera språk och personlighetens textlängd.',
  studio_dealer_missing:'Dealern finns inte längre i projektet.',
  studio_login_required:'Logga in igen.',
  studio_request_rejected:'Du saknar behörighet att ändra personligheten.',
}
export function DealerPersonaProfile({project,dealer,blocked=false,projectDirty=false,onSaved,onBusyChange,onDirtyChange}:{project:StudioProject;dealer:StudioProject['dealers'][number];blocked?:boolean;projectDirty?:boolean;onSaved:(project:StudioProject)=>void;onBusyChange?:(busy:boolean)=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const view=dealerPersonaProfileView(dealer)
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Profile>(view.profile)
  const [expectedRevision,setExpectedRevision]=useState(project.revision)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const pending=useRef<AbortController|null>(null),latest=useRef({project,dealerId:dealer.id,projectDirty,onSaved,onBusyChange,onDirtyChange})
  latest.current={project,dealerId:dealer.id,projectDirty,onSaved,onBusyChange,onDirtyChange}
  const dirty=editing&&JSON.stringify(draft)!==JSON.stringify(view.profile)
  useEffect(()=>{onDirtyChange?.(dirty)},[dirty,onDirtyChange])
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;latest.current.onBusyChange?.(false);latest.current.onDirtyChange?.(false)},[])
  const disabled=blocked||projectDirty||busy
  function open(){if(disabled)return;setDraft(view.profile);setExpectedRevision(project.revision);setError('');setNotice('');setEditing(true)}
  async function save(){
    if(disabled||pending.current)return
    if(project.revision!==expectedRevision){setError(errors.studio_conflict);return}
    let personaProfile:Profile
    try{personaProfile=normalizeDealerPersonaProfile(draft)}catch{setError(errors.studio_dealer_persona_invalid);return}
    const controller=new AbortController(),startingProject=project,startingDealer=dealer.id
    pending.current=controller;setBusy(true);onBusyChange?.(true);setError('');setNotice('')
    try{
      const response=await fetch('/studio/api/dealers/persona',{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({dealerId:dealer.id,expectedRevision,personaProfile})})
      const result=await response.json().catch(()=>({}))
      if(pending.current!==controller)return
      if(latest.current.project!==startingProject||latest.current.dealerId!==startingDealer||latest.current.projectDirty)throw Error(errors.studio_conflict)
      if(!response.ok||!result.project)throw Error(errors[result.code]??errors[result.error]??'Personligheten kunde inte sparas.')
      latest.current.onSaved(result.project);setEditing(false);setNotice('Personligheten är sparad. Publicera som vanligt för att använda den vid spelborden.')
    }catch(cause){if(pending.current===controller)setError(cause instanceof Error?cause.message:'Personligheten kunde inte sparas.')}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);latest.current.onBusyChange?.(false)}}
  }
  return <section className="mt-4 space-y-2 rounded-lg border border-border p-3" aria-label="Personlighet och beteende">
    <p className="text-sm"><strong>Personlighet och beteende</strong> · {view.source==='saved'?'Sparad':'Standardförslag'}</p>
    <p className="text-xs text-muted-foreground">Styr textchatt och val bland godkända reaktionsklipp i delade blackjackrum. Börjar gälla efter publicering.</p>
    {projectDirty&&<p className="text-xs text-muted-foreground">Spara eller återställ utkastet först.</p>}
    {!editing&&<><p className="text-sm whitespace-pre-wrap">{view.profile.persona}</p><button type="button" className="studio-button" disabled={disabled} onClick={open}>Ändra personlighet</button></>}
    {editing&&<form className="space-y-2" onSubmit={event=>{event.preventDefault();void save()}}>
      <label className="studio-field">Språk<select disabled={disabled} value={draft.language} onChange={event=>setDraft({...draft,language:event.target.value as Profile['language']})}><option value="sv">Svenska</option><option value="en">Engelska</option></select></label>
      <label className="studio-field">Ton och personlighet<textarea disabled={disabled} value={draft.persona} maxLength={DEALER_PERSONA_LIMITS.persona} rows={5} onChange={event=>setDraft({...draft,persona:event.target.value})}/></label>
      <label className="studio-field">Stil vid klippval (valfritt)<textarea disabled={disabled} value={draft.presentationStyle} maxLength={DEALER_PERSONA_LIMITS.presentationStyle} rows={3} onChange={event=>setDraft({...draft,presentationStyle:event.target.value})} placeholder="Till exempel lugna nickningar och försiktiga leenden"/></label>
      <p className="text-xs text-muted-foreground">Svar hålls korta, högst två meningar. Ton och stil väljer bland tillåtna klipp. Exakta villkor ställs på klippen: vad spelaren skrev och vad dealern har sagt är olika händelser. Personligheten ändrar inga spelregler.</p>
      <div className="flex flex-wrap gap-2"><button className="studio-button" type="submit" disabled={disabled||!draft.persona.trim()}>Spara personlighet</button><button className="studio-button" type="button" disabled={busy} onClick={()=>setEditing(false)}>Avbryt</button></div>
    </form>}
    {busy&&<p role="status" className="text-xs">Sparar personligheten…</p>}{notice&&<p role="status" className="text-xs">{notice}</p>}{error&&<p role="alert" className="text-xs text-red-400">{error}</p>}
  </section>
}
