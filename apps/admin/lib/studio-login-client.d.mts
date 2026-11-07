export type StudioLoginReturnTo = '/admin-app'|'/admin-app/administration';
export function studioLoginReturnTo(value:unknown):StudioLoginReturnTo;
export function studioLoginDestination(value:unknown,authBase?:'/admin-app/api/auth'|'/api/auth'|'/admin-app/api/partner'|'/api/partner'):string;
export function studioPasswordToken(value:unknown):string|null;
export class StudioLoginUiError extends Error { status:number; constructor(status?:number); }
export function createStudioLoginClient(options?:{authBase?:'/admin-app/api/auth'|'/api/auth'|'/admin-app/api/partner'|'/api/partner';fetchImpl?:typeof fetch}): {
  request(action:'login'|'logout'|'reset-request'|'set-password',body:Record<string,unknown>):Promise<{ok:true}>;
};
