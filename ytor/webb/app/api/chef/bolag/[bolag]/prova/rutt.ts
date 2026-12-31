import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = {
  vag: '/api/chef/bolag/[bolag]/prova', metod: 'POST', skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.tabort' },
} as const satisfies Ruttrad;
