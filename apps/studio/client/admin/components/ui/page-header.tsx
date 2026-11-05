import type {ReactNode} from 'react';
import {cn} from './kit';

// The one page template (docs/design/README.md, R6): eyebrow (mono 11px, capitals: Crumbs or the menu section)
// → title (display face 30px) with its status chips beside it, never inside the <h1> → intro → actions on the
// right, at most one primary (R1) → the tab row → a quiet note last (what the open tab holds).
export function PageHeader({eyebrow,title,chip,intro,actions,tabs,note,className}:{eyebrow?:ReactNode;title:ReactNode;chip?:ReactNode;intro?:ReactNode;actions?:ReactNode;tabs?:ReactNode;note?:ReactNode;className?:string}) {
  return <header className={cn('mb-6',className)}>
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 flex-[1_1_320px]">
        {eyebrow&&<div className="mb-2 font-mono text-[11px] font-medium uppercase leading-4 tracking-[0.08em] text-sg-faint">{eyebrow}</div>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="m-0 min-w-0 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] text-sg-text [overflow-wrap:anywhere] max-md:text-[24px]">{title}</h1>
          {chip&&<div className="flex flex-wrap items-center gap-1.5" data-page-status="">{chip}</div>}
        </div>
        {intro&&<p className="mb-0 mt-2 max-w-[72ch] text-[14px] leading-normal text-sg-muted">{intro}</p>}
      </div>
      {actions&&<div className="flex flex-wrap items-center gap-2" data-page-actions="">{actions}</div>}
    </div>
    {tabs&&<div className="mt-6 [&>nav]:mb-0">{tabs}</div>}
    {note&&<p className="mb-0 mt-3 max-w-[90ch] text-[13px] text-sg-muted">{note}</p>}
  </header>;
}
