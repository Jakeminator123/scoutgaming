'use client';

import { useEffect, useRef } from 'react';
import { createPartnerLeaveGuard } from '../partner/partner-navigation-guard.mjs';

/** Länkarna är vanliga <a href>, så webbläsarens egen fråga räcker. Svaret stänger vakten inför en egen sidväxling. */
export function useLeaveGuard(dirty: boolean) {
  const latest = useRef(dirty);
  latest.current = dirty;
  useEffect(() => {
    const guard = createPartnerLeaveGuard({ isDirty: () => latest.current, confirmLeave: () => true });
    const unload = (event: BeforeUnloadEvent) => guard.beforeUnload(event);
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, []);
  return () => { latest.current = false; };
}
