// Komponenterna. Filerna är .tsx, som Node inte kör: ett prov läser i stället ./belopp, ./klassnamn, ./ordlista eller ./ikoner.
export { Bildkort, Bildval } from './bildkort.tsx';
export { Bekrafta, Dialog } from './dialog.tsx';
export { Falt } from './falt.tsx';
export { Ikonknapp, Knapp, knappklass, type Knappval, Lankknapp } from './knapp.tsx';
export { Kort, Sektion } from './kort.tsx';
export { Kvittoplats, useKvitto } from './kvitto.tsx';
export type { Kvittoval } from './kvittolista.ts';
export { Fel, Tomt, Vantar } from './lagen.tsx';
export { Nyckeltal } from './nyckeltal.tsx';
export { Listrad, Marke, Snurra, type Ton } from './rad.tsx';
export { Rullista, type Rullval } from './rullista.tsx';
export { Segment, type Segmentval } from './segment.tsx';
export { type Menyval, Sida, Sidfot, Sidhuvud, Varumarke } from './skal.tsx';
export { type Avdelning, Stegrad } from './stegrad.tsx';
export { Tipstext } from './tipstext.tsx';
export { Valkort } from './valkort.tsx';
