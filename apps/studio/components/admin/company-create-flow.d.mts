import type { CompanyIdentity } from './company-rules.mjs';

export function companyFormProblem(input: { name: string; slug: string }): string;
export function createCompany(input: { name: string; slug: string; fetchImpl?: typeof fetch }): Promise<{ ok: true; operator: CompanyIdentity } | { ok: false; error: string }>;
