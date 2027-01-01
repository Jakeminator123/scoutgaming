// Samma program som pahittad.ts, mot två påhittade lager i stället för leverantören: bara nätets fetch är utbytt, så inget
// härifrån når nätet. Används av program.test.ts, som läser lagren och anropen ur mappen i PROVETS_MOLN.
import process from 'node:process';
import { pahittatMoln } from './pahittat-moln.ts';

const rot = process.env.PROVETS_MOLN;
if (!rot) throw new Error('PROVETS_MOLN saknas');
globalThis.fetch = pahittatMoln(rot).hamta;
// Efter bytet, så att inget hinner läsa den riktiga.
await import('./pahittad.ts');
