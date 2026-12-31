import type { Ruttrad } from '../../../../../../sidor.ts';

export const RUTT = { vag: '/api/spelbolag/[bolag]/team/medlem', metod: 'POST', skydd: { yta: 'operator' } } as const satisfies Ruttrad;
