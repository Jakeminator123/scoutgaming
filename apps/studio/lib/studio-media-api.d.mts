import type { NativeStudioSession } from '../../../packages/studio-access/studio-native-auth.mjs';
import type { NativeStudioConfiguration } from './studio-native-runtime.mjs';
import type { VideoRegistry } from '../../../packages/studio-registry/server/registry-core.mjs';
import type { StudioUploads } from './studio-upload-service.mjs';
import type { MediaTiming } from '../../../packages/presentation/contracts/media-timing.mjs';
import type { LobbyMediaAutoHook } from './dealers/dealer-lobby-media-api.mjs';
export function createStudioMediaApi(options: {
  repository?: any; authorize(request: Request): Promise<NativeStudioSession>;
  config: NativeStudioConfiguration; videoRegistry?(): Promise<VideoRegistry>;
  videoResponse?(id: string, request: Request, options?: {preview: boolean}): Promise<Response>;
  uploads?: StudioUploads;
  mediaDeletion?: {check(body:any):Promise<any>;remove(body:any,context:any):Promise<any>};
  inspectMediaTiming?(record: any, options: {signal: AbortSignal}): Promise<MediaTiming>;
  mutationTransaction?<T>(work: () => Promise<T>): Promise<T>;
  /** A classification that makes a clip a dealer's idle.ready clip lets the dealer get missing lobbymedia after the response. */
  lobbyMediaAuto?: LobbyMediaAutoHook;
}): {handle(request: Request): Promise<Response>};
export function handleNativeStudioMedia(request: Request, options?: {lobbyMediaAuto?: LobbyMediaAutoHook}): Promise<Response>;
