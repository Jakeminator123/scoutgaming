export type RegisteredFilmedProfile = {
  id:string;
  positions:Record<string,{cx:number;cy:number}>;
  card:{width:number;height:number};
  takes:{key:string;sha256:string;target:string;variant:string;startPose:'VILA'|'REDO';endPose:'VILA'|'REDO'}[];
  [key:string]:unknown;
};
export function registeredFilmedProfile(dealerId:string): RegisteredFilmedProfile|null;
export function registeredFilmedProfileById(profileId:string): RegisteredFilmedProfile|null;
export function filmedProfileOrPaow(dealerId:string): (RegisteredFilmedProfile & {inherited?:'paow'})|null;
/** A film bank's standard table graphic, by its exact bytes; its placement lives in that image's V3 manifest. */
export type TableStandard = {tableSha256:string;label:string;alternatives?:{tableSha256:string;label:string}[]};
export function validateTableStandard(value:unknown): TableStandard;
export function filmBankLabel(bankId:string): string;
export function registeredDetails(bankId:string): Readonly<Record<string,Readonly<{x:number;y:number;width:number}>>>;
export function registeredTableStandard(bankId:string): Readonly<TableStandard>|null;
