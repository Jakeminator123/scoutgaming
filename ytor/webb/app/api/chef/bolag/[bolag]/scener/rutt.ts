import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/scener', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'scen.tilldela' },
} as const satisfies Ruttrad;
