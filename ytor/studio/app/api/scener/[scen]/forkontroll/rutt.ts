import type { Ruttrad } from '../../../ruttrad.ts';

export const RUTT = {
  vag: '/api/scener/[scen]/forkontroll', metod: 'POST', skydd: { yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela' },
} as const satisfies Ruttrad;
