import {useEffect,useState,type ReactNode} from 'react';
import Link from '../../../runtime/navigation';
import {HubPage,Tabs} from '../ui/hub';
import {textLinkClass} from '../ui/kit';
import {adminAccountTabs} from '../../lib/admin-navigation';
import {Administration,EconomyPanel} from './connected-services';

// Konton (/admin/accounts): Spelarkonton (every company, for support) and Scoutgamings personal. The tab row
// and a quiet note per tab sit in the page template; the native readers below are sections of this page.
// Visited tabs stay mounted so the native forms keep their drafts.
export function AccountsPage({active,tab}:{active:boolean;tab:string}) {
  const [visited,setVisited]=useState<string[]>([tab]);
  useEffect(()=>{if(active)setVisited(current=>current.includes(tab)?current:[...current,tab]);},[active,tab]);
  const panel=(id:string,content:ReactNode)=>visited.includes(id)?<div key={id} className="admin-tab-panel" hidden={tab!==id}>{content}</div>:null;
  const notes:Record<string,ReactNode>={
    spelare:'Alla spelare oavsett bolag, för support, och under dem ekonomin och betalningsjournalen för alla bolag.',
    personal:<>Scoutgamings egna konton: administratörer och personal. Bolagens medlemmar bjuds in under <Link href="/admin/companies" className={textLinkClass}>Bolag och spelbord</Link>, på bolagets flik Team.</>,
  };
  return <HubPage wide eyebrow="Konton" title="Konton" intro="Spelarnas konton och Scoutgamings egna konton. Bolagens team finns under respektive bolag."
    tabs={<Tabs items={adminAccountTabs} active={tab}/>} note={notes[tab]}>
    {panel('spelare',<><Administration group="accounts" section="players"/><EconomyPanel active={active&&tab==='spelare'}/></>)}
    {panel('personal',<Administration group="accounts" section="users"/>)}
  </HubPage>;
}
