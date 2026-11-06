import {useEffect,useRef,type RefObject} from 'react';

export {companyFailure,isCompanyIdentity,isCompanyTeam,isStandardRole,operatorMemberInput,suggestOperatorSlug} from './admin/company-rules.mjs';
export type {CompanyIdentity,StandardOperatorRole} from './admin/company-rules.mjs';

// Company-to-company navigation retains Team's draft map. Leaving that mounted view
// requires confirmation; writes block navigation synchronously, before React renders.
export function useCompanyFormGuard(dirty:boolean,pending:RefObject<boolean>,retainTeam=false) {
  const latest=useRef({dirty,retainTeam});latest.current={dirty,retainTeam};
  useEffect(()=>{
    const unload=(event:BeforeUnloadEvent)=>{if(latest.current.dirty||pending.current){event.preventDefault();event.returnValue='';}};
    const leave=(event:Event)=>{
      const href=(event as CustomEvent<{href:string}>).detail?.href;
      const next=href?new URL(href,window.location.href):null;
      const retained=latest.current.retainTeam&&next?.origin===window.location.origin&&/^\/(?:studio\/)?admin\/companies\/[^/]+$/.test(next.pathname);
      if(pending.current||(latest.current.dirty&&!retained&&!window.confirm('Lämna osparade bolagsuppgifter?')))event.preventDefault();
    };
    window.addEventListener('beforeunload',unload);window.addEventListener('scout:navigate',leave);
    return()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('scout:navigate',leave);};
  },[pending]);
  return ()=>{latest.current.dirty=false;};
}
