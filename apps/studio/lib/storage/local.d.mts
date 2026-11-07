import type { SkapaStorage } from './index.mjs';
export function textEtag(text: string): string;
export function jsonText(value: unknown): string;
export function createLocalStorage(options: { root: string }): SkapaStorage & { readonly root: string };
