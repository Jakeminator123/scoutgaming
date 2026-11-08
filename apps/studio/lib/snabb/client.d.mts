export type SnabbStatus = 'vantar' | 'pagar' | 'klart' | 'fel' | 'avbrutet' | 'inte-startat';
export type SnabbLage = 'kontroll' | 'redo' | 'pagar' | 'klar' | 'stoppad';
export type SnabbFoto = { jobb: string; sha256: string; size: number; typ: 'jpg' | 'png' };
export type SnabbStepJob = {
  id: string; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'; startedAt: string | null; finishedAt: string | null; lastError: string | null;
  progress: { steps: { id: string; label: string; status: string }[]; note?: string } | null;
  files: { journal: string; package: string; artifacts: string } | null;
};
export type SnabbStep = { steg: 'plan' | 'portratt' | 'dealer' | 'klippkarta' | 'import'; rubrik: string; text: string; status: SnabbStatus; avbryts: boolean; job: SnabbStepJob | null };
export type SnabbOmgorFack = { klipp: string; grupp: 'vila' | 'bordet' | 'giv'; rubrik: string };
export type SnabbOmgor = {
  id: string; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'; lastError: string | null; startedAt: string | null; finishedAt: string | null;
  klipp: { klipp: string; rubrik: string }[]; files: { journal: string; package: string } | null;
};
export type SnabbOmgorKostnad = { hogst: number; forvantat: number; rader: { klipp: string; rubrik: string; hogst: number; forvantat: number; delar?: { klipp: string; rubrik: string; hogst: number; forvantat: number }[] }[] };
/** Kedjans klippnivå (packages/presentation/contracts/clip-tiers.mjs). */
export type SnabbOmfattning = 'grund' | 'utokad';
/** Påfyllningen av en Grund-kedja till Utökad: omgörningens klipp (niva:utokad), dess delar och kostnaden; kan när kedjan är klar. */
export type SnabbPafyllning = { till: SnabbOmfattning; klipp: string[]; delar: { klipp: string; rubrik: string }[]; kostnad: SnabbOmgorKostnad; kan: boolean };
export type SnabbChain = {
  kedja: string; namn: string; etikett: string; prov: boolean; foto: 'jpg' | 'png' | null; skapad: string | null; lage: SnabbLage; tak: number | null;
  omfattning?: SnabbOmfattning;
  avbryts: boolean; planJobb: string | null; steg: SnabbStep[]; jobb: { id: string; steg: string; status: string }[];
  /** Bara för en riktig kedja: den senaste omgörningen och facken som kan göras om. */
  omgor?: SnabbOmgor | null; omgorFack?: SnabbOmgorFack[]; omgorGrupper?: Record<SnabbOmgorFack['grupp'], string>;
  pafyllning?: SnabbPafyllning | null;
  /** Sant när tal-kroppen (underlaget för talbakningen) saknas; då kan inget tal göras förrän den är påfylld. */
  talkroppSaknas?: boolean;
};
export type SnabbNivaPris = { hogst: number; forvantat: number; fack: number | null };
export type SnabbPlan = {
  schema: 'snabb-plan/1'; namn: string; etikett: string; prov: boolean; foto: boolean;
  omfattning?: SnabbOmfattning; nivaer?: Record<SnabbOmfattning, SnabbNivaPris & { rubrik: string }> | null;
  kostnad: { hogst: number; forvantat: number }; steg: { steg: string; hogst: number; forvantat: number }[];
  tid: { min: number; max: number }; saknas: string[]; tolkning: { dealer: string | null; kladsel: string | null }; varningar: string[];
};
export type SnabbJournal = {
  status: string; summary: string | null; error: string | null;
  entries: { at: string; type: 'PLAN' | 'BETALT' | 'NOTERING'; step?: string; model?: string; credits?: number | null; note?: string }[];
  artifacts: { name: string; size: number; sha256: string; contentType: string }[];
  steps: { id: string; label: string; status: string }[];
};
type Options = { fetchImpl?: typeof fetch; signal?: AbortSignal };

export const SNABB_URL: string;
export const JOBS_URL: string;
export const SNABB_STATUS_TEXT: Readonly<Record<SnabbStatus, string>>;
export class SnabbRequestError extends Error { status: number; code: string | null; constructor(message: string, status?: number, code?: string | null); }
export function snabbErrorMessage(status: number, code?: string | null): string;
export function uploadSnabbPhoto(blob: Blob, options?: Options): Promise<SnabbFoto>;
export const SNABB_OMFATTNINGAR: readonly SnabbOmfattning[];
export const SNABB_OMFATTNING_LABELS: Readonly<Record<SnabbOmfattning, string>>;
export const SNABB_OMFATTNING_TEXT: Readonly<Record<SnabbOmfattning, string>>;
export function createSnabbChain(input: { etikett: string; beskrivning?: string; foto?: SnabbFoto; prov: boolean; omfattning: SnabbOmfattning }, options?: Options): Promise<SnabbChain>;
export function readSnabbChain(kedja: string, options?: Options): Promise<SnabbChain>;
export function listSnabbChains(options?: Options): Promise<{ kedjor: SnabbChain[]; riktigOppen: boolean; takMinst: number | null }>;
export function proceedSnabbChain(kedja: string, input: { omfattning: SnabbOmfattning }, options?: Options): Promise<SnabbChain>;
export function cancelSnabbChain(kedja: string, options?: Options): Promise<SnabbChain>;
export function omgorSnabbKlipp(kedja: string, input: { klipp: string[]; send?: boolean }, options?: Options): Promise<{ klipp: string[]; kostnad: SnabbOmgorKostnad; kedja?: SnabbChain }>;
export function pafyllSnabbKedja(chain: SnabbChain, input?: { bekraftad?: boolean }, options?: Options): Promise<{ klipp: string[]; kostnad: SnabbOmgorKostnad; kedja?: SnabbChain }>;
export function snabbNivaPris(plan: SnabbPlan | null | undefined): Record<SnabbOmfattning, SnabbNivaPris> | null;
export function snabbArtifactUrl(jobId: string, name: string): string;
export function readSnabbPlan(planJob: string, options?: Options): Promise<SnabbPlan>;
export function readSnabbJournal(jobId: string, options?: Options): Promise<SnabbJournal>;
export function snabbArtifactBlob(jobId: string, name: string, options?: Options): Promise<Blob>;
export function tillbordSaknas(journal: SnabbJournal | null | undefined): ('till bord' | 'från bord')[] | null;
export function paidCredits(journals: (SnabbJournal | null | undefined)[]): number;
export function snabbStepError(lastError: string | null | undefined): string | null;
export function requestSnabbLobbyMedia(dealerId: string, options?: Options): Promise<unknown>;
export function snabbAdminLinks(namn: string): Readonly<{ dealer: string; spelbord: string }>;
