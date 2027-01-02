// Handens punkter och fingrar.
// Speglad ur games (gemensamt/rigg/hand.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import standard from '../leder.json' with {type:"json"};

export const hand = standard.hand;
export const fingerleder = ["Grundled (MCP)", "Mellanled (PIP)", "Ytterled (DIP)"] as const;
export const tumleder = ["Tumbas (CMC)", "Grundled (MCP)", "Tumled (IP)"] as const;
export const fingrar = hand.fingrar.map((namn,i)=>
  [namn,1 + i * (hand.styrleder.length + 1)] as const);
export const handpunkter = 1 + fingrar.length * (hand.styrleder.length + 1);
export const fingerkedjor = fingrar.map(([,start])=>
  Array.from({length:hand.styrleder.length+1},(_,i)=>start+i));
export const fingertoppar = fingerkedjor.map(led=>led.at(-1)!);

type Arm = {w:number[]; p:number[][]};
function xyz(v:number[]) {
  return Array.isArray(v) && v.length===3 && v.every(Number.isFinite);
}

export function kontrolleraHand(arm:Arm, varifrån:string) {
  if(!arm || !xyz(arm.w) || !Array.isArray(arm.p) || arm.p.length!==handpunkter ||
     !arm.p.every(xyz))
    throw Error(`${varifrån} saknar handled eller någon av ${handpunkter} handpunkter.`);
  const start=arm.p[hand.handled];
  if(Math.hypot(start![0]!-arm.w[0]!,start![1]!-arm.w[1]!,start![2]!-arm.w[2]!)>1e-6)
    throw Error(`${varifrån} har olika handledslägen i armen och handen.`);
}
