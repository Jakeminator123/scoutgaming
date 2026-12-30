import type { Ruttrad } from '../../../../sidor.ts';

export const RUTT = { vag: '/api/konto/registrera', metod: 'POST', skydd: 'oppen' } as const satisfies Ruttrad;
