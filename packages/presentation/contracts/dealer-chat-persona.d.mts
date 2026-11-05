export interface DealerPersonaProfile { version: 1; language: 'sv' | 'en'; persona: string; replyStyle: {maxSentences:number; maxCharacters:number}; presentationStyle:string }
export interface DealerPersonaContext { displayName:string; profile:DealerPersonaProfile; revision:string; scope:string }
export const DEALER_CHAT_LANGUAGES: readonly ('sv' | 'en')[];
export const DEFAULT_DEALER_CHAT_LANGUAGE: 'en';
export const DEALER_PERSONA_LIMITS: Readonly<{persona:number; presentationStyle:number}>;
export const DEALER_REPLY_STYLE_LIMITS: Readonly<{maxSentences:Readonly<{min:number;max:number}>; maxCharacters:Readonly<{min:number;max:number}>}>;
export const DEALER_TABLE_RULES: readonly string[];
export function normalizeDealerPersonaProfile(value:unknown):DealerPersonaProfile;
export function dealerPersonaProfileView(dealer:{id:string; personaProfile?:DealerPersonaProfile}):{source:'saved'|'default';profile:DealerPersonaProfile};
export function canonicalDealerPersona(displayName:string, profile:DealerPersonaProfile):string;
export function dealerChatLanguage(dealerId:string):'sv'|'en';
export function dealerChatSystemText(dealerId:string):string;
export function dealerChatPersona(dealerId:string):{displayName:string;language:'sv'|'en';persona:string|null;replyStyle:DealerPersonaProfile['replyStyle']|null;languageRule:string}|null;
export const DEALER_CHAT_PERSONAS:Readonly<Record<string,NonNullable<ReturnType<typeof dealerChatPersona>>>>;
