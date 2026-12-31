import type { Ruttrad } from '../../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/team/medlem', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'team.lage' },
} as const satisfies Ruttrad;
