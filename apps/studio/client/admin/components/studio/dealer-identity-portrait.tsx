"use client";

import { useState } from 'react';

type DealerIdentityPortraitProps = { dealer: { id: string; label: string }; className?: string };

/** Identity placeholder only: the dealer's initials on a colour derived from the name. No catalogue
 * mutation, speech take or room permission; the lobby shows the catalogue's own lobbymedia. */
export function DealerIdentityPortrait({ dealer, className = '' }: DealerIdentityPortraitProps) {
  return <div className={`relative overflow-hidden rounded-lg bg-sg-surface-2 ${className}`} style={{ aspectRatio: '1' }}>
    <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-white" style={{background:dealerTone(dealer.label)}} role="img" aria-label={`Lobbybild saknas för ${dealer.label}`}>{dealerInitials(dealer.label)}</span>
  </div>;
}

// Card avatar: a still from the dealer's bound idle clip, else initials on a colour derived from the name.
// Pure presentation; reads no register of its own.
const avatarTones=['#7c8cff','#ff8f5a','#4fd1a5','#f5b83d','#c084fc','#5ec4ff','#f472b6'];
export const dealerInitials=(label:string)=>label.split(/\s+/).filter(Boolean).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase()||'?';
export const dealerTone=(label:string)=>avatarTones[[...label].reduce((sum,char)=>sum+char.charCodeAt(0),0)%avatarTones.length];
export function DealerAvatar({dealer,still,size=56,className='',round=false}:{dealer:{id:string;label:string};still?:{url:string;image:boolean}|null;size?:number;className?:string;round?:boolean}) {
  const [failed,setFailed]=useState('');
  const box={width:size,height:size,minWidth:size};
  const shape=round?'rounded-full':size<40?'rounded-lg':'rounded-xl';
  if(still&&failed!==still.url)return <span className={`relative block overflow-hidden bg-sg-ink ${shape} ${className}`} style={box}>
    {still.image?<img src={still.url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" onError={()=>setFailed(still.url)}/>
      :<video src={still.url+'#t=1'} muted playsInline preload="metadata" aria-hidden="true" className="absolute inset-0 size-full object-cover" onError={()=>setFailed(still.url)}/>}
  </span>;
  return <span aria-hidden="true" className={`grid place-items-center font-bold text-white ${shape} ${className}`} style={{...box,background:dealerTone(dealer.label),fontSize:Math.round(size*0.36)}}>{dealerInitials(dealer.label)}</span>;
}

/** A dealer list as overlapping round portraits followed by the names: rooms, scene templates and the package. */
export function DealerFaces({dealers,size=24,max=4,names=true,empty='–'}:{dealers:{id:string;label:string}[];size?:number;max?:number;names?:boolean;empty?:string}) {
  if(!dealers.length)return <span className="text-sg-muted">{empty}</span>;
  const shown=dealers.slice(0,max),rest=dealers.length-shown.length;
  return <span className="inline-flex min-w-0 items-center gap-2">
    <span className="flex shrink-0 items-center" aria-hidden="true">{shown.map((dealer,index)=><DealerAvatar key={dealer.id} dealer={dealer} size={size} round className={index?'-ml-1.5 ring-2 ring-sg-surface':'ring-2 ring-sg-surface'}/>)}
      {rest>0&&<span className="-ml-1.5 grid place-items-center rounded-full bg-sg-hover text-[10.5px] font-semibold text-sg-muted ring-2 ring-sg-surface" style={{width:size,height:size}}>+{rest}</span>}</span>
    {names&&<span className="min-w-0 truncate">{dealers.map(dealer=>dealer.label).join(', ')}</span>}
  </span>;
}
