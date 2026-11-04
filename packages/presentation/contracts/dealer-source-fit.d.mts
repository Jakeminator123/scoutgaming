export interface DealerSourceFit {schemaVersion:1;plane:{width:number;height:number;fps:number};lead:number;cuts:number[];fits:[number,number,number][]}
export function validateDealerSourceFit(value:unknown):DealerSourceFit;
export function sourceFitFrame(fit:DealerSourceFit,mediaTime:number):number;
export function sourceFitHolds(fit:DealerSourceFit|null|undefined,frame:number):boolean;
export function sourceFitAt(fit:DealerSourceFit,frame:number):[number,number,number];
export function sourceFitMatches(fit:DealerSourceFit|null|undefined,sourceWidth:number,sourceHeight:number):boolean;
export function sourceFitFitsTiming(fit:DealerSourceFit|null|undefined,timing:{fps:number;frameCount:number}):boolean;
export function fittedDealerRect(rect:[number,number,number,number],fit:DealerSourceFit,frame:number,sourceWidth:number,sourceHeight:number):[number,number,number,number];
