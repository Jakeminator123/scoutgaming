// A table row as Admin saved it before Bordsstandarden (2026-11-07): seven computer seats and the phone's old
// window of three (boxes 2-4), byte for byte the old default. Older engines read only this, so tests of the
// capability versions before v54 use it; the game still shows seven boxes for it (blackjackLayoutSeats).
import {defaultBlackjackTableGeometry} from '../../packages/presentation/contracts/composition-settings.mjs';
export function savedBlackjackTableGeometry(tableId){
  const board=defaultBlackjackTableGeometry(tableId);
  board.mobile.seats=Array.from({length:3},(_,i)=>{const x=.18+.64*i/2,arc=Math.sin(Math.PI*i/2)*.08;return {card:{x,y:.3+arc},bet:{x,y:.48+arc}};});
  return board;
}
