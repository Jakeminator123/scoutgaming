import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/team', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'team.administrator' },
} as const satisfies Ruttrad;
