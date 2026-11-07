export type RegisteredFilmedProfile = {
  id:string;
  positions:Record<string,{cx:number;cy:number}>;
  card:{width:number;height:number};
  takes:{key:string;sha256:string;target:string;variant:string;startPose:'VILA'|'REDO';endPose:'VILA'|'REDO'}[];
  [key:string]:unknown;
};
export function registeredFilmedProfile(dealerId:string): RegisteredFilmedProfile|null;
export function registeredFilmedProfileById(profileId:string): RegisteredFilmedProfile|null;
/** The standard film bank's profile id: the bank new dealers are made from. */
export const STANDARD_FILM_BANK_ID: string;
/** The reserve a dealer without a profile of its own inherits (PAOW, frozen); not the standard for new dealers. */
export const INHERITED_FILM_BANK_ID: string;
/** The dealer's code profile, else the standard bank's marked inherited (the marker's value is frozen). */
export function filmedProfileOrStandard(dealerId:string): (RegisteredFilmedProfile & {inherited?:'paow'})|null;
/** A film bank's standard table graphic, by its exact bytes; its placement lives in that image's V3 manifest. One table, no alternatives. */
export type TableStandard = {tableSha256:string;label:string};
export function validateTableStandard(value:unknown): TableStandard;
export function filmBankLabel(bankId:string): string;
export function registeredDetails(bankId:string): Readonly<Record<string,Readonly<{x:number;y:number;width:number;behind?:true}>>>;
/** The saved dealers whose own clips are the bank's film: they alone may bind its bytes, each to the same take. */
export function filmBankOwnDealers(bankId:string): readonly string[];
export function registeredTableStandard(bankId:string): Readonly<TableStandard>|null;
