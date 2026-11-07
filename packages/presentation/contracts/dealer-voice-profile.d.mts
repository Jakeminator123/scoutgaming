import type {DealerSpeechProfile} from './dealer-speech-profile.mjs';
export type DealerVoice=NonNullable<DealerSpeechProfile['voice']>;
export interface DealerVoiceRequest {provider:'elevenlabs';voiceId:string;modelId?:string;language?:string;settings?:DealerVoice['settings']}
export type DealerVoiceGender='female'|'male'|'neutral';
export interface DealerVoiceProfileView {source:'saved'|'catalog'|'random'|'none';name:string|null;provider:string|null;voiceId:string|null;modelId:string|null;gender?:DealerVoiceGender}
/** A voice drawn from the pool of ElevenLabs' own premade voices. */
export interface DealerPoolVoice {provider:'elevenlabs';voiceId:string;modelId:string;name:string;gender:DealerVoiceGender}
export const DEALER_VOICE_DEFAULT_MODEL:string;
export const DEALER_VOICE_GENDERS:Readonly<Record<DealerVoiceGender,string>>;
export const DEALER_VOICE_POOL:readonly {label:string;voiceId:string;gender:DealerVoiceGender}[];
export function randomDealerVoice(options?:{gender?:DealerVoiceGender|'any';exclude?:string|null;random?:()=>number}):DealerPoolVoice|null;
export function suggestedRandomDealerVoice(dealer:{id:string}|undefined):DealerPoolVoice|null;
export function validElevenLabsVoiceId(value:unknown):boolean;
export function validElevenLabsModelId(value:unknown):boolean;
export function dealerVoiceFromRequest(input:unknown,current?:DealerVoice|null):DealerVoice;
export function applyDealerVoiceProfile<T extends {dealers:{id:string;speechProfile?:unknown}[]}>(project:T,dealerId:string,voice:DealerVoiceRequest):T;
export function dealerVoiceProfileView(dealer:{id:string;label?:string;speechProfile?:unknown}|undefined):DealerVoiceProfileView;
