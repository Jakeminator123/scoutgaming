import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type {Catalog} from '../connected-studio.mjs';
export type DealerMapContext = {operatorId:string;roomId:string;compositionId:string;game:'blackjack'|'roulette'};
export type SavedDealerMapContext = DealerMapContext & {gameExplicit?:boolean;chosen?:boolean};
export function dealerMapContext(catalog:Catalog|null|undefined,project:StudioProject|null|undefined,dealerId:string):DealerMapContext;
export function readDealerMapContext(dealerId:string,storage?:Pick<Storage,'getItem'>|null):SavedDealerMapContext|null;
export function writeDealerMapContext(dealerId:string,value:SavedDealerMapContext,storage?:Pick<Storage,'setItem'>|null):void;
export function clearDealerMapContexts(storage?:Storage|null):void;
