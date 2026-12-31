import type { Ruttrad } from '../../../../../../../sidor.ts';

export const RUTT = { vag: '/api/spelbolag/[bolag]/spel/[spel]/lage', metod: 'POST', skydd: { yta: 'operator' } } as const satisfies Ruttrad;
