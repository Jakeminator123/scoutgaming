import type { NativeStudioSession } from '../../../packages/studio-access/studio-native-auth.mjs';
import type { MediaTiming } from '../../../packages/presentation/contracts/media-timing.mjs';
import type { PublicMediaResponse } from '../../../packages/studio-registry/server/media-runtime.mjs';
export interface NativeStudioConfiguration {
  scope: Readonly<{environment: string; workspaceId: string}>;
  connectionString: string; allowedOrigins: string[]; publicHosts: string[];
  apiBase: '/admin-app/api/admin' | '/api/admin'; authBase: '/admin-app/api/auth' | '/api/auth';
}
export function nativeStudioAdminConfiguration(env?: Record<string,string | undefined>): NativeStudioConfiguration | null;
export function assertNativeStudioRequest(request: Request, config: NativeStudioConfiguration | null): void;
export interface MovingDriftControl { status(dealerId: string): Promise<any>; command(dealerId: string, command: Record<string, unknown>): Promise<any> }
export function movingDriftControl(input: {drift: any; scope: Readonly<{environment: string; workspaceId: string}>; mutationTransaction: NativeStudioRuntime['mutationTransaction']}): MovingDriftControl | null;
export function withMovingSpeechDealers<T extends object>(readCatalog: () => Promise<T>, env: Record<string,string | undefined>): () => Promise<T & {movingSpeech:{dealerIds:string[]}}>;
export interface NativeStudioRuntime {
  /** Server-only derived signer; never include in a client payload. */
  readonly speechReceiptKey: Uint8Array;
  config: NativeStudioConfiguration; authorize(request: Request): Promise<NativeStudioSession>;
  api: {handle(request: Request): Promise<Response>; availableActions(session: NativeStudioSession): string[]};
  repository: any; gamePolicy: any;
  replyRepository: any;
  readDesignCatalog(): Promise<unknown>;
  publicMediaResponse: PublicMediaResponse;
  /** Dealers whose moving bank the engine serves (movingSpeechServedDealerIds: env banks and enabled document banks); the project save refuses a new motion reference for others. */
  movingSpeechDealers(): string[];
  mutationTransaction<T>(work: () => Promise<T>): Promise<T>;
  /** Server-only drift state and commands per dealer (movingDriftControl); null without drift configuration. */
  movingDrift?: MovingDriftControl | null;
  validateProjectBindings?: (project: any) => Promise<void>;
  videoRegistry?: () => Promise<any>;
  videoResponse?: (id: string, request: Request) => Promise<Response>;
  uploads?: { prepare(body: any, context: any): Promise<any>; commit(body: any, context: any): Promise<any> };
  layerUploads?: NativeStudioRuntime['uploads'];
  inspectMediaTiming(record: any, options?: {signal?: AbortSignal}): Promise<MediaTiming>;
  authActions: {handle(request: Request): Promise<Response>; availableActions: readonly string[]};
  listLaneOperators?: () => Promise<Array<{ id: string; slug: string; name: string; publishedPackage?: { revision: number; lanes: string[] } | null }>>;
  listOperatorDirectory?: (operatorId: string) => Promise<OperatorDirectoryEntry[]>;
}
export interface OperatorDirectoryRole { id: string; label: string; permissions: string[]; delegable: boolean }
export interface OperatorDirectoryMember { userId: string; username: string | null; roleId: string; status: string; revision: number }
export interface OperatorDirectoryEntry {
  id: string; slug: string; name: string; status: string;
  roles: OperatorDirectoryRole[]; missingRoles: string[]; members: OperatorDirectoryMember[];
}
export function studioNativeRuntime(): Promise<NativeStudioRuntime>;
export function createNativeStudioRequestHandlers(options?: {
  configuration?: () => NativeStudioConfiguration | null;
  runtime?: () => Promise<Pick<NativeStudioRuntime, 'api' | 'authorize'>>;
  clock?: () => number;
}): {
  handleNativeAdmin(request: Request): Promise<Response>;
  handleNativeSession(request: Request): Promise<Response>;
};
export function handleNativeAdmin(request: Request): Promise<Response>;
export function handleNativeAuthAction(request: Request): Promise<Response>;
export function handleNativeSession(request: Request): Promise<Response>;
export function nativeStudioErrorResponse(error: unknown): Response;
