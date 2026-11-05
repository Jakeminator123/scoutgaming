export type RecipeFieldOption = { value: string; label: string };
export type RecipeField = {
  id: string; label: string; kind: 'text' | 'textarea' | 'select' | 'coordinate';
  max?: number; default?: string; options?: RecipeFieldOption[]; dir?: 'tables' | 'dealers'; pattern?: string;
};
export type RecipeReference = { id: string; label: string; tag: string | null; types: string[]; min: number; max: number; probe?: boolean; models?: string[] };
export type ClipVariant = 'base' | 'i' | 'v' | 'iv';
export type ClipPose = 'VILA' | 'REDO';
export type RecipeSlot = {
  id: string; label: string; start?: ClipPose; end?: ClipPose; motion?: string; target?: string; faceDown?: boolean; frames?: number; line?: string; text?: string;
  variants?: ClipVariant[]; lastFrame?: boolean;
};
export type RecipeOutput = { v3Kind: string; media: 'image' | 'video'; fit?: { width: number; height: number }; mask?: string; requireSilent?: boolean; use?: 'backgrounds' | 'tables' | 'chairs'; dealerClip?: boolean };
export type RecipeEstimate = { credits: number; usd: number; model: string; formula: string; checked: string; label: string; source: string; unverified: boolean };
export type PublicRecipe = {
  id: string; version: number; label: string; summary: string; recommended: boolean; endpoint: string;
  models: string[]; defaultModel: string | null; ratios: Record<string, string[]>; durations: Record<string, number[]> | null;
  seed: Record<string, boolean>; promptMax: Record<string, number>; slots: RecipeSlot[] | null; defaultSlot: string | null;
  fields: RecipeField[]; references: RecipeReference[]; output: RecipeOutput; notes: string[]; unverified: string[];
  cardTargets: boolean; prices: Record<string, { checked: string; source: string }>;
};
export type DealerKeyframes = {
  poses: { start: ClipPose; end: ClipPose }; first: string | null; last: string | null;
  field: { VILA: 'reference'; REDO: 'redoReference' }; missing: ClipPose[];
};
export const DEALER_PLANE: { width: number; height: number; fps: number };
export const DEFAULT_CARD: { width: number; height: number };
export const DEFAULT_POSITIONS: Record<string, { cx: number; cy: number }>;
export const CLIP_SLOTS: RecipeSlot[];
export const CLIP_VARIANTS: readonly ClipVariant[];
export const SPEECH_SLOTS: RecipeSlot[];
export const SPEECH_LINES: Record<string, string>;
export const COORDINATE_ID: RegExp;
export const USD_PER_CREDIT: number;
export const RECIPES: Record<string, unknown>;
export function publicRecipes(): PublicRecipe[];
export function recipeById(id: string): unknown;
export function normalizePlanInput(input: unknown): unknown;
export function buildPlan(input: unknown, ctx: unknown): { endpoint: string; model: string; body: unknown; estimate: RecipeEstimate; prompt: string };
export function derivationsFor(input: unknown, ctx: unknown): unknown[];
export function variantPoses(slotId: string, variant?: string): { start: ClipPose; end: ClipPose } | null;
export function dealerKeyframes(dealer: { reference?: { path?: string } | null; redoReference?: { path?: string } | null } | null | undefined, slotId: string, variant?: string): DealerKeyframes;
export function keyframeReferences(recipeId: string, keyframes: DealerKeyframes): Record<string, string[]>;
export function clipFileName(dealerId: string, slotId: string, variant?: string, take?: number): string | null;
