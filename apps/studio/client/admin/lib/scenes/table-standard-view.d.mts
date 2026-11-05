import type {TableStandard,TableStandardReason} from '../../../../../../packages/presentation/contracts/table-standard.mjs';
import type {StudioLane} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
export const TABLE_STANDARD_RESET:'Återställ till standarden';
/** GET /api/forge/<dealer>/studio/table-standard/<environment>[/<table graphic>]: nothing is written; prefill and reset are the saved environment's. */
export type TableStandardRead={standard:TableStandard|null;bankStandard:TableStandard|null;revision:string;prefill:StudioLane|null;prefillReason:TableStandardReason|null;
  reset:StudioLane|null;resetReason:TableStandardReason|null;inUse:boolean;dealerSplit:{y:number;applied:false}|null};
export type TableStandardView={tone:'warn'|'ok'|'neutral';text:string;detail:string;action:boolean;note:string|null};
export function tableStandardPath(dealerId:string,options?:{compositionId?:string;tableId?:string}):string;
export function tableStandardView(standard:TableStandard|null|undefined,options?:{reset?:{changed:boolean;reason:TableStandardReason|null}|null;inUse?:boolean;dealerSplit?:{y:number}|null}):TableStandardView|null;
