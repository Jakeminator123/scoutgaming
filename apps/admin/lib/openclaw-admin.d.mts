import type { NativeStudioConfiguration } from './studio-native-runtime.mjs';
import type { NativeStudioSession } from '../../../packages/studio-access/studio-native-auth.mjs';
export interface OpenClawAdminModel {primary:string;fallbacks:string[];}
export type OpenClawRoleFileName = 'SOUL.md' | 'IDENTITY.md' | 'USER.md' | 'MEMORY.md' | 'AGENTS.md';
/** unavailable: Director could not read the file this time; it has no content and cannot be saved until a later read. */
export interface OpenClawRoleFile {name:OpenClawRoleFileName;missing:boolean;hash:string|null;size:number;tooLarge:boolean;content:string|null;unavailable?:true;}
export type OpenClawToolChoice = 'none' | 'read' | 'write';
export interface OpenClawRoleTools {choice:OpenClawToolChoice|'custom';profile:string|null;allow:string[];deny:string[];}
/** Version 2 only: the role's five files, tool choice and skills (null: no list; 'custom': set elsewhere). */
export interface OpenClawRoleFields {files:OpenClawRoleFile[];tools:OpenClawRoleTools;skills:string[]|null|'custom';}
export interface OpenClawAdminAgent extends Partial<OpenClawRoleFields> {id:string;model:OpenClawAdminModel;}
export interface OpenClawAdminSnapshot {
  version:1|2; baseHash:string; gateway:{connected:true;version:string;applied:boolean|null};
  agents:OpenClawAdminAgent[]; models:{id:string;provider:string}[];
  /** Admin fell back to version 1 because the version 2 read failed: models only, roles could not be read. */
  rolesUnavailable?:true;
}
export interface OpenClawAdminPatch {version:1;baseHash:string;agentId:string;model:OpenClawAdminModel;}
export interface OpenClawAdminReceipt {saved:true;baseHash:string;agentId:string;model:OpenClawAdminModel;restartScheduled:boolean;verifiedAt:string;}
export type OpenClawRoleChange =
  | {version:2;kind:'file';agentId:string;name:Exclude<OpenClawRoleFileName,'AGENTS.md'>;content:string;expectedHash:string|null}
  | {version:2;kind:'tools';baseHash:string;agentId:string;choice:OpenClawToolChoice}
  | {version:2;kind:'skills';baseHash:string;agentId:string;skills:string[]};
export function handleOpenClawAdmin(request:Request):Promise<Response>;
export function createOpenClawAdminApi(options:{config:NativeStudioConfiguration;authorize(request:Request):Promise<NativeStudioSession>;
  settings?:()=>Record<string,unknown>;fetchImpl?:typeof fetch}):{handle(request:Request):Promise<Response>};
