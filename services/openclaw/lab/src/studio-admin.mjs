import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { OpenClawAdminError } from '../../../../packages/director/admin-error.mjs';
import { withGatewayAdminRpc } from './gateway-rpc.mjs';
import { validDashboardHandoff, validDashboardRequest } from '../../../../packages/director/dashboard-handoff-contract.mjs';
import { boundedJson } from '../../../../packages/director/openclaw.mjs';
import { CROUPIER_ADMIN_AGENTS, OPENCLAW_FILE_MAX_CHARS, OPENCLAW_ROLE_FILES, validAdminHash, validateOpenClawAdminWrite, isOpenClawFileHash,
  openClawPublicSkills, openClawPublicTools, openClawToolChoice, openClawToolPolicy, openClawUnavailableFile,
  normalizeOpenClawAdminModel as model, isOpenClawModelRef as modelRef } from '../../../../packages/director/studio-admin-contract.mjs';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = (code = 'openclaw_admin_invalid_request', statusCode = 400) => { throw new OpenClawAdminError(code, statusCode); };
const unavailable = () => fail('openclaw_admin_unavailable', 503);
const uncertain = () => fail('openclaw_admin_save_uncertain', 503);
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
// A file's serialized size is bounded too, so twenty files keep the snapshot near 1 MiB at most.
const FILE_JSON_MAX_BYTES = 64 * 1024;
function snapshot(input, version) {
  if (input?.valid !== true || !validAdminHash(input.hash) || !object(input.config?.agents?.entries)) unavailable();
  const config = input.config, agents = [];
  for (const id of CROUPIER_ADMIN_AGENTS) {
    const entry = config.agents.entries[id]; if (!object(entry)) continue;
    const assigned = entry.model ?? config.agents.defaults?.model;
    try { agents.push({ id, model:model(typeof assigned === 'string' ? { primary:assigned, fallbacks:[] } : { primary:assigned?.primary, fallbacks:assigned?.fallbacks ?? [] }) }); }
    catch { unavailable(); }
  }
  if (!agents.length) unavailable();
  const models = new Map();
  for (const [provider, definition] of Object.entries(config.models?.providers || {})) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,100}$/.test(provider) || !Array.isArray(definition?.models)) continue;
    for (const entry of definition.models) {
      const id = `${provider}/${entry?.id}`; if (modelRef(id)) models.set(id, { id, provider });
    }
  }
  // Existing choices remain visible without discovering providers or running a model.
  for (const agent of agents) for (const id of [agent.model.primary, ...agent.model.fallbacks]) models.set(id, { id, provider:id.split('/')[0] });
  return { version:1, baseHash:input.hash, gateway:{ connected:true, version,
    applied:typeof input.configRevisionHash === 'string' && typeof input.appliedConfigHash === 'string'
      ? input.configRevisionHash === input.appliedConfigHash : null }, agents, models:[...models.values()].sort((a, b) => a.id.localeCompare(b.id)) };
}
/** One bootstrap file from agents.files.get, without its workspace path. */
function projectFile(value, agentId, name) {
  const file = value?.file;
  if (value?.agentId !== agentId || !object(file) || file.name !== name || typeof file.missing !== 'boolean') unavailable();
  if (file.missing) return { name, missing:true, hash:null, size:0, tooLarge:false, content:'' };
  if (typeof file.content !== 'string' || !isOpenClawFileHash(file.hash)) unavailable();
  const tooLarge = file.content.length > OPENCLAW_FILE_MAX_CHARS || Buffer.byteLength(JSON.stringify(file.content)) > FILE_JSON_MAX_BYTES;
  return { name, missing:false, hash:file.hash, size:Number.isSafeInteger(file.size) && file.size >= 0 ? file.size : Buffer.byteLength(file.content),
    tooLarge, content:tooLarge ? null : file.content };
}
const readFile = async (connection, agentId, name) => projectFile(await connection.call('agents.files.get', { agentId, name }), agentId, name);
const readOrNull = (connection, agentId, name) => readFile(connection, agentId, name).catch(() => null);
// Extra connections for files the first read missed. gateway-rpc closes its connection on a frame over
// 1 MiB, which fails every read still waiting on it; reading the misses one at a time on a fresh
// connection leaves only the file that cannot be read unavailable. Bounded, so a failing Gateway stays quick.
const RETRY_CONNECTIONS = 3;
/** Version 2: each role's five files, its tool choice and its skills. Never paths, env, providers or keys.
 * A file that cannot be read is marked unavailable; only config.get failing fails the snapshot. */
async function roleSnapshot(rpc, settings) {
  const { input, base, wanted, files } = await rpc(settings, async connection => {
    const input = await connection.call('config.get'), base = snapshot(input, connection.version);
    const wanted = base.agents.flatMap(agent => OPENCLAW_ROLE_FILES.map(name => ({ agentId:agent.id, name })));
    return { input, base, wanted, files:await Promise.all(wanted.map(file => readOrNull(connection, file.agentId, file.name))) };
  });
  const misses = wanted.flatMap((file, index) => files[index] ? [] : [{ ...file, index }]);
  for (let round = 0; misses.length && round < RETRY_CONNECTIONS; round++) {
    try {
      await rpc(settings, async connection => {
        while (misses.length) {
          const file = misses.shift(), value = await readOrNull(connection, file.agentId, file.name);
          if (!value) return; // this one stays unavailable; the rest go on a fresh connection
          files[file.index] = value;
        }
      });
    } catch { break; }
  }
  const agents = base.agents.map(agent => {
    const entry = input.config.agents.entries[agent.id];
    const own = wanted.flatMap((file, index) => file.agentId === agent.id ? [files[index] ?? openClawUnavailableFile(file.name)] : []);
    return { ...agent, files:own, tools:openClawPublicTools(entry.tools), skills:openClawPublicSkills(entry.skills) };
  });
  return { ...base, version:2, agents };
}
const arrayPaths = (value, path) => Array.isArray(value) ? [path] : object(value) ? Object.entries(value).flatMap(([key, child]) => arrayPaths(child, `${path}.${key}`)) : [];
/** A merge patch that turns `current` into exactly `target`: every key the target lacks is deleted (null). */
function replacing(current, target) {
  const base = object(current) ? current : {};
  return Object.fromEntries([...Object.keys(base).filter(key => !Object.hasOwn(target, key)).map(key => [key, null]),
    ...Object.entries(target).map(([key, value]) => [key, object(value) ? replacing(base[key], value) : value])]);
}
function roleEntry(input, agentId) {
  const entry = input?.config?.agents?.entries?.[agentId];
  if (!object(entry)) fail('openclaw_admin_invalid_request', 400);
  return entry;
}

/** Finite model, role-text, operator-tool and skill edits plus a separate native owner dashboard handoff.
 * Provider/auth configuration, other tool settings and arbitrary RPC remain unavailable here. */
export function createStudioOpenClawAdmin({ rpc = withGatewayAdminRpc, now = Date.now, fetchImpl = fetch } = {}) {
  let writing = false;
  const verifiedAt = () => new Date(now()).toISOString();
  async function saveModel(connection, patch) {
    const before = snapshot(await connection.call('config.get'), connection.version);
    if (before.baseHash !== patch.baseHash) fail('openclaw_admin_conflict', 409);
    if (!before.agents.some(agent => agent.id === patch.agentId)) fail('openclaw_admin_invalid_request', 400);
    const allowed = new Set(before.models.map(item => item.id));
    if (![patch.model.primary, ...patch.model.fallbacks].every(id => allowed.has(id))) fail('openclaw_admin_model_unavailable', 422);
    const acknowledged = await connection.call('config.patch', { baseHash:patch.baseHash,
      raw:JSON.stringify({ agents:{ entries:{ [patch.agentId]:{ model:patch.model } } } }),
      replacePaths:[`agents.entries.${patch.agentId}.model.fallbacks`], note:'Croupier Studio model selection',
    });
    const noop = acknowledged?.noop === true;
    if (acknowledged?.ok !== true || !noop && !validAdminHash(acknowledged.hash)) uncertain();
    // v2026.9.5 respondConfigPatchNoop returns config/changedPaths without
    // hash or restart. Its successful CAS preserves the requested revision.
    if (noop && (!Array.isArray(acknowledged.changedPaths) || acknowledged.changedPaths.length
      || JSON.stringify(before.agents.find(agent => agent.id === patch.agentId).model) !== JSON.stringify(patch.model)
      || acknowledged.hash !== undefined && acknowledged.hash !== before.baseHash)) uncertain();
    const saved = acknowledged.config?.agents?.entries?.[patch.agentId]?.model;
    let observed; try { observed = model(saved); } catch { uncertain(); }
    if (JSON.stringify(observed) !== JSON.stringify(patch.model)) uncertain();
    return { saved:true, baseHash:noop ? before.baseHash : acknowledged.hash, agentId:patch.agentId, model:patch.model,
      restartScheduled:!noop && acknowledged.restart?.ok === true, verifiedAt:verifiedAt() };
  }
  // One file through the Gateway's own hash check. A file that was missing when read is checked again
  // just before the write; the Gateway has no create-only mode, so that window is the remaining race.
  async function saveFile(connection, patch) {
    roleEntry(await connection.call('config.get'), patch.agentId);
    const current = await readFile(connection, patch.agentId, patch.name);
    if (patch.expectedHash === null ? !current.missing : current.missing || current.hash !== patch.expectedHash) fail('openclaw_admin_conflict', 409);
    const hash = sha256(patch.content);
    const acknowledged = await connection.call('agents.files.set', { agentId:patch.agentId, name:patch.name, content:patch.content,
      ...(patch.expectedHash ? { expectedHash:patch.expectedHash } : {}) });
    if (acknowledged?.ok !== true || acknowledged.agentId !== patch.agentId || acknowledged.file?.name !== patch.name || acknowledged.file.hash !== hash) uncertain();
    let after; try { after = await readFile(connection, patch.agentId, patch.name); } catch { uncertain(); }
    if (after.missing || after.hash !== hash) uncertain();
    return { saved:true, version:2, kind:'file', agentId:patch.agentId, name:patch.name, hash, size:Buffer.byteLength(patch.content), verifiedAt:verifiedAt() };
  }
  // Tools and skills are agent config: one merge patch on the read revision. v2026.9.5 config.patch
  // (src/gateway/server-methods/config.ts → src/config/merge-patch.ts applyMergePatch) merges an object
  // key by key, deletes a key for null and replaces an array only when its path is in replacePaths;
  // replacePaths never replaces an object. So the whole tools object is replaced by deleting each key the
  // choice lacks (also keys set in the dashboard, such as sandbox) and naming every array stored under it,
  // which rejectDestructiveArrayPatchWithoutIntent requires before any array entry may disappear.
  async function saveRoleConfig(connection, patch) {
    const input = await connection.call('config.get'), before = snapshot(input, connection.version);
    if (before.baseHash !== patch.baseHash) fail('openclaw_admin_conflict', 409);
    const entry = roleEntry(input, patch.agentId), prefix = `agents.entries.${patch.agentId}`;
    const tools = patch.kind === 'tools';
    const change = tools ? { tools:replacing(entry.tools, openClawToolPolicy(patch.choice)) } : { skills:patch.skills };
    const matches = saved => tools ? openClawToolChoice(saved?.tools) === patch.choice : isDeepStrictEqual(saved?.skills, patch.skills);
    const acknowledged = await connection.call('config.patch', { baseHash:patch.baseHash, raw:JSON.stringify({ agents:{ entries:{ [patch.agentId]:change } } }),
      replacePaths:tools ? arrayPaths(entry.tools, `${prefix}.tools`) : [`${prefix}.skills`],
      note:tools ? 'Croupier Admin role tools' : 'Croupier Admin role skills' });
    const noop = acknowledged?.noop === true;
    if (acknowledged?.ok !== true || !noop && !validAdminHash(acknowledged.hash)) uncertain();
    if (noop && (!Array.isArray(acknowledged.changedPaths) || acknowledged.changedPaths.length || !matches(entry)
      || acknowledged.hash !== undefined && acknowledged.hash !== before.baseHash)) uncertain();
    if (!matches(acknowledged.config?.agents?.entries?.[patch.agentId])) uncertain();
    return { saved:true, version:2, kind:patch.kind, agentId:patch.agentId, baseHash:noop ? before.baseHash : acknowledged.hash,
      ...(tools ? { choice:patch.choice } : { skills:[...patch.skills] }), restartScheduled:!noop && acknowledged.restart?.ok === true, verifiedAt:verifiedAt() };
  }
  return Object.freeze({
    /** Version 1 unless the caller asks for 2; an older Admin keeps reading models only. */
    get(settings, { version = 1 } = {}) {
      return version === 2 ? roleSnapshot(rpc, settings) : rpc(settings, async connection => snapshot(await connection.call('config.get'), connection.version));
    },
    async dashboard(input, settings) {
      if (!validDashboardRequest(input)) fail();
      try {
        const url = new URL(settings.baseUrl);
        if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash
          || !/^(?:[a-z0-9-]+(?:\.internal)?|127\.0\.0\.1|\[::1\])$/i.test(url.hostname)
          || !['/', '/v1', '/v1/'].includes(url.pathname) || !settings.gatewayKey?.trim() || /[\r\n]/.test(settings.gatewayKey)) throw Error();
        url.port='18790'; url.pathname='/dashboard';
        const response = await fetchImpl(url, { method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(25000),
          headers:{ Authorization:'Bearer '+settings.gatewayKey.trim() } });
        if (!response.ok) { await response.body?.cancel(); throw Error(); }
        const value = await boundedJson(response, 4096);
        if (!validDashboardHandoff(value,now())) throw Error();
        return { bootstrapToken:value.bootstrapToken, expiresAtMs:value.expiresAtMs };
      } catch { fail('openclaw_dashboard_unavailable',503); }
    },
    async patch(input, settings) {
      const patch = validateOpenClawAdminWrite(input);
      if (writing) fail('openclaw_admin_conflict', 409);
      writing = true;
      try {
        return await rpc(settings, connection => patch.version === 1 ? saveModel(connection, patch)
          : patch.kind === 'file' ? saveFile(connection, patch) : saveRoleConfig(connection, patch));
      } finally { writing = false; }
    },
  });
}
