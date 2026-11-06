'use client';

// Portalens lämna-vakt på en Admin-sida: länkar till en annan sida frågar först, och en sidladdning stoppas av
// webbläsaren. Länkar inom samma sida byter bara frågeparametrar och lämnar inget.
import { useEffect, useRef } from 'react';
import { createPartnerLeaveGuard } from '../partner/partner-navigation-guard.mjs';

export function useLeaveGuard(dirty: boolean, message: string) {
  const state = useRef({ dirty, message });
  state.current = { dirty, message };
  useEffect(() => {
    const guard = createPartnerLeaveGuard({ isDirty: () => state.current.dirty, confirmLeave: () => window.confirm(state.current.message) });
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target || new URL(anchor.href, location.href).pathname === location.pathname) return;
      if (!guard.requestLeave()) { event.preventDefault(); event.stopPropagation(); }
    };
    const reset = () => guard.reset();
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', guard.beforeUnload);
    window.addEventListener('pageshow', reset);
    return () => {
      document.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', guard.beforeUnload);
      window.removeEventListener('pageshow', reset);
    };
  }, []);
}
