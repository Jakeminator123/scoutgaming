// Dörren till kontrollen av en dockas 3D-fil. Den läser bara filens egna uppgifter och når varken three eller figur/, så att
// den går att använda i webbläsaren. Båda kastar ett fel med en mening om vad som är fel.
export { kontrolleraHud, kontrolleraLeder } from './glb.ts';
