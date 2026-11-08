import { OpenClawAdminError } from './admin-error.mjs';

export const STUDIO_OPENCLAW_ADMIN_PATH = '/api/studio/openclaw/admin';
export const CROUPIER_ADMIN_AGENTS = Object.freeze(['croupier-director', 'croupier-chat', 'croupier-operator', 'croupier-speech']);
const modelRef = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,100}\/[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,150}$/.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, names) => object(value) && Object.keys(value).every(key => names.includes(key)) && names.every(key => Object.hasOwn(value, key));
const fail = (code = 'openclaw_admin_invalid_request', statusCode = 400) => { throw new OpenClawAdminError(code, statusCode); };
export const validAdminHash = value => typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,256}$/.test(value);
function model(value) {
  if (!keys(value, ['primary', 'fallbacks']) || !modelRef(value.primary) || !Array.isArray(value.fallbacks)
    || value.fallbacks.length > 4 || !value.fallbacks.every(modelRef) || new Set([value.primary, ...value.fallbacks]).size !== value.fallbacks.length + 1) fail();
  return { primary:value.primary, fallbacks:[...value.fallbacks] };
}
export function validateOpenClawAdminPatch(input) {
  if (!keys(input, ['version', 'baseHash', 'agentId', 'model']) || input.version !== 1 || !validAdminHash(input.baseHash)
    || !CROUPIER_ADMIN_AGENTS.includes(input.agentId)) fail();
  return { version:1, baseHash:input.baseHash, agentId:input.agentId, model:model(input.model) };
}

export { model as normalizeOpenClawAdminModel, modelRef as isOpenClawModelRef };

// Version 2 adds each role's workspace texts, its tool choice and its skills. Version 1 (models only)
// stays valid both ways: Admin asks for version 2 with this header, and a Director that does not know
// it answers version 1. Model saves keep the version 1 body, so either side may deploy first.
export const STUDIO_OPENCLAW_ADMIN_VERSION_HEADER = 'x-studio-openclaw-admin-version';
// The bootstrap files OpenClaw 2026.9.5 injects (src/agents/workspace.ts) except BOOTSTRAP.md, which is
// onboarding only. AGENTS.md carries the runtime bundle's managed block and is read-only here.
export const OPENCLAW_ROLE_FILES = Object.freeze(['SOUL.md', 'IDENTITY.md', 'USER.md', 'MEMORY.md', 'AGENTS.md']);
export const OPENCLAW_EDITABLE_FILES = Object.freeze(['SOUL.md', 'IDENTITY.md', 'USER.md', 'MEMORY.md']);
// OpenClaw's normal per-file bootstrap budget (embedded-agent-helpers/bootstrap.ts): 20 000 characters.
export const OPENCLAW_FILE_MAX_CHARS = 20000;
// Only the operator role's tools change here. croupier-speech must keep tools.deny ['*'] and no skills
// (deploy/gateway-config.mjs applySpeechRole stops the Gateway start otherwise); Director and chat are
// product roles whose tools stay as deployed.
export const OPENCLAW_TOOL_AGENTS = Object.freeze(['croupier-operator']);
export const OPENCLAW_SKILL_AGENTS = Object.freeze(['croupier-director', 'croupier-chat', 'croupier-operator']);
// Tool ids from OpenClaw 2026.9.5 src/agents/tool-catalog.ts. The agent allowlist filters after the
// coding profile (agent-tools.policy.ts), so these lists are the whole grant; fs.workspaceOnly keeps the
// file tools inside the role's own workspace. Nothing here grants exec, web, sessions or the gateway tool.
const READ_TOOLS = Object.freeze(['memory_get', 'memory_search', 'read']);
const WRITE_TOOLS = Object.freeze(['apply_patch', 'edit', 'memory_get', 'memory_search', 'read', 'write']);
export const OPENCLAW_TOOL_CHOICES = Object.freeze(['none', 'read', 'write']);
/** The whole agents.entries.<id>.tools object a choice stores; Director replaces the stored object with it. */
export function openClawToolPolicy(choice) {
  const common = { fs:{ workspaceOnly:true }, elevated:{ enabled:false } };
  if (choice === 'none') return { profile:'minimal', deny:['*'], ...common };
  if (choice === 'read') return { profile:'coding', allow:[...READ_TOOLS], deny:[], ...common };
  if (choice === 'write') return { profile:'coding', allow:[...WRITE_TOOLS], deny:[], ...common };
  return fail();
}
const sameSet = (left, right) => left.length === right.length && [...left].sort().every((value, index) => value === right[index]);
const toolNames = value => value === undefined || value === null ? [] : Array.isArray(value) && value.length <= 64
  && value.every(item => typeof item === 'string' && item.length <= 128) ? value : null;
/** Which of the three choices a stored policy is; anything else (set in the dashboard) is 'custom'. */
export function openClawToolChoice(tools) {
  if (!object(tools)) return 'custom';
  const deny = toolNames(tools.deny), allow = toolNames(tools.allow), also = toolNames(tools.alsoAllow);
  if (!deny || !allow || !also) return 'custom';
  if (deny.includes('*')) return 'none';
  if (Object.keys(tools).some(key => !['profile', 'allow', 'alsoAllow', 'deny', 'fs', 'elevated'].includes(key))
    || tools.profile !== 'coding' || deny.length || also.length || tools.fs?.workspaceOnly !== true || tools.elevated?.enabled === true) return 'custom';
  return sameSet(allow, READ_TOOLS) ? 'read' : sameSet(allow, WRITE_TOOLS) ? 'write' : 'custom';
}
const publicToolName = value => typeof value === 'string' && /^[a-zA-Z0-9*][a-zA-Z0-9_:.*-]{0,127}$/.test(value);
/** The public part of a stored tool policy: choice, profile and tool names, never other settings. */
export function openClawPublicTools(tools) {
  const names = value => (toolNames(value) ?? []).filter(publicToolName);
  return { choice:openClawToolChoice(tools), profile:typeof tools?.profile === 'string' && /^[a-z]{1,32}$/.test(tools.profile) ? tools.profile : null,
    allow:names(tools?.allow), deny:names(tools?.deny) };
}
export const OPENCLAW_SKILL_MAX = 32;
const skillName = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value);
export const isOpenClawSkillName = skillName;
/** A stored skills value as the snapshot shows it: null (no list), a valid list, or 'custom'. */
export function openClawPublicSkills(value) {
  if (value === undefined) return null;
  try { return normalizeOpenClawSkills(value); } catch { return 'custom'; }
}
export function normalizeOpenClawSkills(value) {
  if (!Array.isArray(value) || value.length > OPENCLAW_SKILL_MAX || !value.every(skillName) || new Set(value).size !== value.length) fail();
  return [...value];
}
const fileHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const isOpenClawFileHash = fileHash;
const unavailable = () => fail('openclaw_admin_unavailable', 503);
// A file Director could not read this time (a Gateway error, or an answer too large for one frame). The
// rest of the snapshot is still shown; only this file stays uneditable until a later read succeeds.
const UNAVAILABLE_FILE = Object.freeze({ missing:false, hash:null, size:0, tooLarge:false, content:null, unavailable:true });
export const openClawUnavailableFile = name => ({ name, ...UNAVAILABLE_FILE });
/** One workspace file as Director projects it. Content is left out only when it is over budget or unreadable. */
export function normalizeOpenClawRoleFile(value) {
  if (object(value) && value.unavailable === true) {
    if (!keys(value, ['name', ...Object.keys(UNAVAILABLE_FILE)]) || !OPENCLAW_ROLE_FILES.includes(value.name)
      || Object.entries(UNAVAILABLE_FILE).some(([key, expected]) => value[key] !== expected)) unavailable();
    return openClawUnavailableFile(value.name);
  }
  if (!keys(value, ['name', 'missing', 'hash', 'size', 'tooLarge', 'content']) || !OPENCLAW_ROLE_FILES.includes(value.name) || typeof value.missing !== 'boolean'
    || typeof value.tooLarge !== 'boolean' || !Number.isSafeInteger(value.size) || value.size < 0) unavailable();
  if (value.missing ? value.hash !== null || value.size !== 0 || value.content !== '' || value.tooLarge
    : !fileHash(value.hash) || (value.tooLarge ? value.content !== null
      : typeof value.content !== 'string' || value.content.length > OPENCLAW_FILE_MAX_CHARS)) unavailable();
  return { name:value.name, missing:value.missing, hash:value.hash, size:value.size, tooLarge:value.tooLarge, content:value.content };
}
/** The version 2 fields of one snapshot agent: all five files in order, the tool choice and the skills. */
export function normalizeOpenClawRole(value) {
  if (!object(value) || !Array.isArray(value.files) || value.files.length !== OPENCLAW_ROLE_FILES.length
    || !keys(value.tools, ['choice', 'profile', 'allow', 'deny'])) unavailable();
  const files = value.files.map(normalizeOpenClawRoleFile), tools = value.tools;
  if (!OPENCLAW_ROLE_FILES.every((name, index) => files[index].name === name)
    || !['none', 'read', 'write', 'custom'].includes(tools.choice) || !(tools.profile === null || typeof tools.profile === 'string' && /^[a-z]{1,32}$/.test(tools.profile))
    || ![tools.allow, tools.deny].every(list => Array.isArray(list) && list.length <= 64 && list.every(publicToolName))) unavailable();
  // null: the role has no list (OpenClaw's default); 'custom': a list this page cannot show, set elsewhere.
  let skills = value.skills;
  if (skills !== null && skills !== 'custom') { try { skills = normalizeOpenClawSkills(skills); } catch { unavailable(); } }
  return { files, tools:{ choice:tools.choice, profile:tools.profile, allow:[...tools.allow], deny:[...tools.deny] }, skills };
}
/** A version 2 write: one file, the operator's tool choice, or one role's skills. */
export function validateOpenClawRolePatch(input) {
  if (!object(input) || input.version !== 2 || !CROUPIER_ADMIN_AGENTS.includes(input.agentId)) fail();
  if (input.kind === 'file') {
    if (!keys(input, ['version', 'kind', 'agentId', 'name', 'content', 'expectedHash']) || !OPENCLAW_EDITABLE_FILES.includes(input.name)
      || typeof input.content !== 'string' || input.content.length > OPENCLAW_FILE_MAX_CHARS || !(input.expectedHash === null || fileHash(input.expectedHash))) fail();
    return { version:2, kind:'file', agentId:input.agentId, name:input.name, content:input.content, expectedHash:input.expectedHash };
  }
  if (input.kind === 'tools') {
    if (!keys(input, ['version', 'kind', 'baseHash', 'agentId', 'choice']) || !validAdminHash(input.baseHash)
      || !OPENCLAW_TOOL_AGENTS.includes(input.agentId) || !OPENCLAW_TOOL_CHOICES.includes(input.choice)) fail();
    return { version:2, kind:'tools', baseHash:input.baseHash, agentId:input.agentId, choice:input.choice };
  }
  if (input.kind === 'skills') {
    if (!keys(input, ['version', 'kind', 'baseHash', 'agentId', 'skills']) || !validAdminHash(input.baseHash) || !OPENCLAW_SKILL_AGENTS.includes(input.agentId)) fail();
    return { version:2, kind:'skills', baseHash:input.baseHash, agentId:input.agentId, skills:normalizeOpenClawSkills(input.skills) };
  }
  return fail();
}
/** One write in either version: a version 1 model choice or a version 2 role change. */
export function validateOpenClawAdminWrite(input) {
  return object(input) && input.version === 2 ? validateOpenClawRolePatch(input) : validateOpenClawAdminPatch(input);
}
