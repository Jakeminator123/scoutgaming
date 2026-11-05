import {useState} from 'react';
import {Clapperboard,Moon,Sun,type LucideIcon} from 'lucide-react';
import {applyThemeMode,readThemeMode,type ThemeMode} from '../../../../lib/theme-mode.mjs';

// Lägesvalet i Admins sidomeny (lib/theme-mode.mjs): Mörkt är standard, Ljust och tillvalstemat Skapa
// (videostudions mörkgröna yta med mässing) väljs här. Valet sparas i webbläsaren och gäller hela
// domänen, också Partnerportalen och lobbyn. Tre vanliga knappar med aria-pressed: Tab når varje
// val, Enter och mellanslag väljer. Det valda har egen yta, fet text och limekant, så det syns utan
// färg (R10), och i högkontrastläge (forced colors) systemets markeringsfärg. Under 900 px, där
// menyn är smalare, står valen under varandra; i ikonmenyn (≤760 px) döljer menyn texten och
// knappens namn bär ordet.
const choices:readonly {mode:ThemeMode;label:string;title:string;Icon:LucideIcon}[]=[
  {mode:'dark',label:'Mörkt',title:'Mörkt tema',Icon:Moon},
  {mode:'light',label:'Ljust',title:'Ljust tema',Icon:Sun},
  {mode:'skapa',label:'Skapa',title:'Skapa-temat: mörkgrönt med mässing',Icon:Clapperboard},
];

export function ThemeToggle() {
  const [mode,setMode]=useState<ThemeMode>(()=>readThemeMode());
  return <div role="group" aria-label="Tema" className="mb-1 grid grid-cols-3 gap-1 max-[900px]:grid-cols-1">
    {choices.map(({mode:choice,label,title,Icon})=>{
      const pressed=mode===choice;
      return <button key={choice} type="button" aria-pressed={pressed} aria-label={label} title={title} onClick={()=>setMode(applyThemeMode(choice))}
        className={'flex min-h-10 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1.5 text-[12.5px] leading-tight '
          +(pressed?'bg-sg-side-2 font-semibold text-sg-side-text shadow-[inset_0_-2px_0_var(--sg-lime)] forced-colors:bg-[color:Highlight] forced-colors:text-[color:HighlightText]':'text-[var(--sg-side-muted)] hover:bg-sg-side-2 hover:text-sg-side-text')}>
        <Icon size={15} aria-hidden="true"/><span>{label}</span></button>;
    })}
  </div>;
}
