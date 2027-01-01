import type { Granskning } from '@scout/innehall-dockor/format';
import { Marke } from '@scout/visning-utseende';
import { granska as ord } from '../../../texter/granska.ts';

const TON = { vantar: 'accent', godkand: 'godkant', underkand: 'fel' } as const;

/** Svaret på dockans senaste version, i listan och ovanför provet. Ritas av både servern och webbläsaren, så utan 'use client'. */
export const Lagesmarke = ({ lage }: { lage: Granskning['lage'] }) => <Marke ton={TON[lage]}>{ord.lagen[lage]}</Marke>;
