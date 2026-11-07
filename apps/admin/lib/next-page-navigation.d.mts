export function nextStudioLoginRedirect(returnTo?: unknown, publicOrigin?: string): string;

export function nextStudioAuthEntryRedirect(request:Request,config: {
  allowedOrigins:readonly string[];publicHosts:readonly string[];
  apiBase:'/admin-app/api/admin'|'/api/admin';authBase:'/admin-app/api/auth'|'/api/auth';
},options?:{mode?:'login'|'set-password';returnTo?:unknown;token?:unknown}):string|null;
