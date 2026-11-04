import {useEffect,useState} from 'react';
import {HubPage,Tabs} from '../ui/hub';
import {Footnote} from '../ui/kit';
import {adminAccountTabs} from '../../lib/admin-navigation';
import {Administration,EconomyPanel} from './connected-services';

// Konton (/admin/accounts): Spelarkonton (every company, for support, until step F gives players per
// company) and Scoutgamings personal. Visited tabs stay mounted so the native forms keep their drafts.
export function AccountsPage({active,tab}:{active:boolean;tab:string}) {
  const [visited,setVisited]=useState<string[]>([tab]);
  useEffect(()=>{if(active)setVisited(current=>current.includes(tab)?current:[...current,tab]);},[active,tab]);
  const panel=(id:string,content:React.ReactNode)=>visited.includes(id)?<div key={id} hidden={tab!==id}>{content}</div>:null;
  return <HubPage wide title="Konton" intro="Spelarnas konton och Scoutgamings egna konton. Bolagens team finns under respektive bolag.">
    <Tabs items={adminAccountTabs} active={tab}/>
    {panel('spelare',<><Footnote className="mb-4 mt-0">Alla spelare oavsett bolag, för support. Spelare knyts till bolag i ett senare steg; då flyttar vyn till bolagets egen sida.</Footnote><Administration group="accounts" section="players"/><EconomyPanel active={active&&tab==='spelare'}/></>)}
    {panel('personal',<><Footnote className="mb-4 mt-0">Scoutgamings egna konton: administratörer och personal. Bolagens medlemmar bjuds in under bolagets flik Team.</Footnote><Administration group="accounts" section="users"/></>)}
  </HubPage>;
}
