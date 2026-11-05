export function handleDealerLobbyMediaRequest(request: Request): Promise<Response>;
/** Lobbymedia after a save: which dealers just got a base loop, and the automatic run for them after the response. */
export interface LobbyMediaAutoHook {
  candidates(project: unknown): string[];
  changes(before: unknown, after: unknown): string[];
  classified(previous: unknown, next: unknown): string | null;
  schedule(options: { request: Request; dealerIds: string[] }): void;
}
/** `schedule` is Next's after(); without it there is no hook. */
export function lobbyMediaAutoScheduler(schedule: (task: () => Promise<void>) => void): LobbyMediaAutoHook | undefined;
