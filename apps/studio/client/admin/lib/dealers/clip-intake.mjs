// Clip intake for the clip map: dropped files or folders become draggable rows,
// the server proposes exact catalogue slots, the user moves rows between map
// cards and approves. Only MP4/WebM video is saved; model text, filenames and
// folder paths are advice. Upload rights always come from the registered
// catalogue through importClassification, never from a proposal.
import { applyImportProposals, compatibleImportSlot, importContentType, importFileError, importRowError, slotAcceptsPoses, labUrl } from './dealer-import.mjs';
import { validateVideoMetadata } from '../../../../../../packages/presentation/contracts/video-intake.mjs';
import { isSceneTransitionEvent } from '../../../../../../packages/presentation/contracts/scene-transitions.mjs';
import { slotCaption } from '../studio-layout.mjs';

export const INTAKE_DRAG_TYPE = 'application/x-scout-intake';
export const INTAKE_PATH_LIMIT = 240;
export const INTAKE_MAX_DROPPED_FILES = 400;

export function validateIntakeNoteRepairs(value, dealerId) {
  if (value?.dealerId !== dealerId || !Array.isArray(value.candidates) || value.candidates.length > 10000
    || !Number.isSafeInteger(value.skipped) || value.skipped < 0) throw Error('Källnotiserna kunde inte verifieras.');
  const ids = new Set();
  for (const row of value.candidates) {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(row.id) || ids.has(row.id)
      || !/^[a-f0-9]{64}$/.test(row.sha256) || row.previous?.dealerId !== dealerId
      || typeof row.previous.notes !== 'string' || row.previous.notes.trim() || row.previous.archived || row.previous.familyId
      || row.previous.recordedSpeech || typeof row.notes !== 'string' || !row.notes.trim()) throw Error('Källnotiserna kunde inte verifieras.');
    validateVideoMetadata({ ...row.previous, notes: row.notes }, { forWrite: true }); ids.add(row.id);
  }
  return value;
}

// One existing CAS write at a time, never an automatic retry. A failed reply
// is not a successful write; a fresh candidate read resolves uncertain results.
export async function restoreIntakeNotes(plan, { fetchImpl = fetch, signal, onProgress = () => {} } = {}) {
  validateIntakeNoteRepairs(plan, plan.dealerId);
  const result = { total: plan.candidates.length, saved: 0, conflicts: 0, failed: 0, remaining: plan.candidates.length, inventory: null };
  for (const row of plan.candidates) {
    if (signal?.aborted) break;
    let stop = false;
    try {
      const response = await fetchImpl(labUrl('/api/videos/classify'), { method: 'POST', credentials: 'same-origin', signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: row.id, sha256: row.sha256, previous: row.previous, metadata: { ...row.previous, notes: row.notes } }) });
      if (!response.ok) {
        if (response.status === 409) result.conflicts++; else result.failed++;
        stop = [401, 403].includes(response.status);
      } else {
        const inventory = await response.json(), saved = inventory?.videos?.find(video => video.id === row.id);
        if (!saved || saved.sha256 !== row.sha256 || saved.classification?.dealerId !== plan.dealerId || saved.classification?.notes !== row.notes) throw Error('unverified_repair');
        result.saved++; result.inventory = inventory;
      }
    } catch { result.failed++; stop = Boolean(signal?.aborted); }
    result.remaining--; onProgress({ ...result });
    if (stop) break;
  }
  return result;
}

export function intakeFileKind(name) {
  const type = importContentType(name);
  return type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : type.startsWith('image/') ? 'image' : '';
}

// Folder-relative path from a dropped or selected folder. The server accepts a
// `/`-separated path of at most 240 characters that ends with the file's own
// name; anything else (or a bare name) is omitted rather than repaired.
export function intakeRelativePath(file, path = file?.webkitRelativePath) {
  if (typeof path !== 'string' || !path || path.length > INTAKE_PATH_LIMIT) return null;
  const name = String(file?.name ?? '');
  if (/[\\\u0000-\u001f]/.test(path) || path.startsWith('/') || !name) return null;
  const segments = path.split('/');
  if (segments.length < 2 || segments.some(segment => !segment || segment === '.' || segment === '..') || segments.at(-1) !== name) return null;
  return path;
}

const fileKey = (file, path) => JSON.stringify([file.name, file.size, file.lastModified ?? 0, path ?? '']);
const unsupported = kind => kind === 'image'
  ? 'Bilder sparas inte i klippbanken. Referensbilder hanteras separat; ta bort filen ur listan.'
  : kind === 'audio' ? 'Ljudfiler sparas inte här. Tal med text, ljud och video hanteras i Röst & tal; ta bort filen ur listan.'
    : 'Bara MP4 och WebM kan sparas. Ta bort filen ur listan.';

// Plan newly added files: dedupe against the list and within the batch, keep
// the server's file limit for unsaved rows, and explain every file that cannot
// be saved instead of dropping it silently. Saved receipts no longer count.
export function planIntakeFiles(entries, rows, limits, { id = () => crypto.randomUUID(), slotId = '', background = 'green-screen' } = {}) {
  const maxFiles = Number.isInteger(limits?.maxFiles) && limits.maxFiles > 0 ? Math.min(limits.maxFiles, 30) : 30;
  const seen = new Set(rows.map(row => fileKey(row.file, row.path)));
  let pending = rows.filter(row => row.state !== 'saved').length, duplicates = 0, overflow = 0;
  const added = [];
  for (const entry of entries) {
    const file = entry instanceof Blob ? entry : entry.file;
    if (!file) continue;
    const path = intakeRelativePath(file, entry instanceof Blob ? undefined : entry.path ?? file.webkitRelativePath);
    const key = fileKey(file, path);
    if (seen.has(key)) { duplicates++; continue; }
    if (pending >= maxFiles) { overflow++; continue; }
    seen.add(key); pending++;
    const kind = intakeFileKind(file.name), invalid = kind === 'video' ? importFileError(file, limits?.maxFileBytes) : '';
    const blocked = kind !== 'video' ? unsupported(kind) : invalid;
    added.push({ id: id(), file, ...(path ? { path } : {}), kind, label: file.name.replace(/\.[^.]+$/, '').slice(0, 120),
      slotId: blocked ? '' : slotId, background, state: blocked ? 'error' : 'ready', ...(blocked ? { blocked: true, message: blocked } : {}),
      ...(slotId && !blocked ? { reason: 'Släppt på facket i kartan.', confidence: 'user' } : {}) });
  }
  return { rows: added, duplicates, overflow, maxFiles };
}

export function intakeDescriptors(rows) {
  return rows.filter(row => row.state === 'ready').map(row => ({ id: row.id, name: row.file.name, size: row.file.size,
    type: importContentType(row.file.name), ...(row.path ? { path: row.path } : {}) }));
}

const ROLES = new Set(['standard', 'variant']);
const cleanText = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value : '';
function alternativesFor(proposal, row, catalog, chosenSlotId) {
  const seen = new Set([chosenSlotId]);
  const candidates = [...(proposal.confidence === 'low' && proposal.slotId ? [{ slotId: proposal.slotId, reason: cleanText(proposal.reason, 600) || 'Modellens osäkra förslag.' }] : []),
    ...(Array.isArray(proposal.alternatives) ? proposal.alternatives : [])];
  const result = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || seen.has(candidate.slotId)) continue;
    const slot = catalog.slots.find(item => item.id === candidate.slotId);
    if (!slot || slot.pose || !compatibleImportSlot(row.file, slot)) continue;
    seen.add(slot.id);
    result.push({ slotId: slot.id, reason: cleanText(candidate.reason, 600) });
    if (result.length === 2) break;
  }
  return result;
}

// Server rows become local placements through the existing guarded mapper.
// Low confidence leaves the row unassigned with its candidates as quick choices.
// Role, group, language and take are display advice and are validated here.
export function applyIntakeProposals(rows, proposals, catalog) {
  const byId = new Map((Array.isArray(proposals) ? proposals : []).filter(proposal => proposal && typeof proposal === 'object').map(proposal => [proposal.fileId, proposal]));
  const mapped = applyImportProposals(rows, [...byId.values()].map(proposal => ({ ...proposal, slotId: proposal.confidence === 'low' ? null : proposal.slotId })), catalog.slots);
  return mapped.map((row, index) => {
    const proposal = byId.get(row.id);
    if (!proposal || rows[index].state !== 'ready') return row;
    const { role: _role, group: _group, alternatives: _alternatives, language: _language, take: _take, ...rest } = row;
    const slot = catalog.slots.find(item => item.id === row.slotId);
    return { ...rest, alternatives: alternativesFor(proposal, row, catalog, row.slotId),
      ...(slot && ROLES.has(proposal.role) ? { role: proposal.role } : {}),
      ...(slot && typeof proposal.group === 'string' && /^[a-z]{1,16}$/.test(proposal.group) ? { group: proposal.group } : {}),
      ...(slot && typeof proposal.language === 'string' && /^[a-z]{2,3}$/.test(proposal.language) ? { language: proposal.language } : {}),
      ...(slot && Number.isInteger(proposal.take) && proposal.take >= 0 && proposal.take < 1000 ? { take: proposal.take } : {}) };
  });
}

// Compatibility of one row with one catalogue slot, for drag targets and
// quick choices. Pose slots are local references and never upload targets.
export function intakeDropCheck(row, slot) {
  if (!row || row.state !== 'ready' || row.blocked) return { accepted: false, reason: row?.kind && row.kind !== 'video' ? unsupported(row.kind) : 'Filen kan inte placeras just nu.' };
  if (!slot) return { accepted: false, reason: 'Facket finns inte i importkatalogen.' };
  if (slot.pose) return { accepted: false, reason: 'Referensbilder är lokala och kan inte ta emot klipp.' };
  if (!compatibleImportSlot(row.file, slot)) return { accepted: false, reason: row.kind === 'audio' ? 'Ljud passar bara talfack.' : 'Bara MP4- eller WebM-video passar detta fack.' };
  return { accepted: true, reason: slot.category === 'speech' ? 'Sparas som tagning i talfacket; talgranskning sker separat.'
    : isSceneTransitionEvent(slot.eventId) ? 'Sparas som helscensklipp (16:9 med inbakad miljö); ingen friläggning.' : '' };
}

// A user placement replaces the proposal. Pose chains follow only into slots
// that accept them; the shoe transitions carry their fixed chain.
export function placeIntakeRow(rows, rowId, slotId, catalog) {
  const slot = catalog.slots.find(item => item.id === slotId);
  return rows.map(row => {
    if (row.id !== rowId || !intakeDropCheck(row, slot).accepted) return row;
    const { poses, alternatives: _alternatives, ...rest } = row;
    const keepPoses = poses && slotAcceptsPoses(slot) && slot.eventId !== 'transition.shoe';
    return { ...rest, slotId: slot.id, reason: 'Du valde facket.', confidence: 'user', warnings: [], ...(keepPoses ? { poses } : {}) };
  });
}

export function intakeRole(row, catalog, dealerId, hasStandard = () => false) {
  if (!row?.slotId) return null;
  if (ROLES.has(row.role)) return row.role;
  const saved = catalog?.standards?.[dealerId];
  if (saved && typeof saved === 'object' && Object.hasOwn(saved, row.slotId)) return saved[row.slotId] ? 'variant' : 'standard';
  return hasStandard(row.slotId) ? 'variant' : 'standard';
}

// "Kategori › Situation" from the server's captions when present, otherwise
// from the map's own groups and captions. Unknown slots show their id.
export function intakeDestination(slotId, catalog, groups = []) {
  if (!slotId) return null;
  const slot = catalog?.slots?.find(item => item.id === slotId);
  const mapGroup = groups.find(group => group.slots.some(item => item.id === slotId));
  const mapSlot = mapGroup?.slots.find(item => item.id === slotId);
  const groupId = slot?.group ?? mapGroup?.id ?? null;
  const title = catalog?.groups?.find(group => group.id === groupId)?.title ?? mapGroup?.title ?? (slot?.category === 'pose' ? 'Referensbild' : 'Övrigt');
  const caption = slot?.caption ?? (mapSlot ? slotCaption(mapSlot) : slot?.label ?? slotId);
  return { group: groupId, title, caption, label: `${title} › ${caption}`, explanation: slot?.explanation ?? '' };
}

export function intakeConfidenceLabel(row) {
  if (!row.slotId) return 'Osäker · välj fack';
  return ({ user: 'Ditt val', high: 'Säkert förslag', medium: 'Troligt förslag', low: 'Osäkert förslag' })[row.confidence] ?? 'Förslag';
}

export function intakeUploadRows(rows) {
  return rows.filter(row => row.state === 'ready' && !row.blocked && row.kind === 'video' && Boolean(row.slotId));
}

// Per-row problem for the list and the approval summary. Saved receipts and
// uploads in progress have none; a blocked file keeps its explanation.
export function intakeRowIssue(row, dealerId, catalog) {
  if (row.state === 'saved' || row.state === 'saving') return '';
  if (row.blocked) return row.message || unsupported(row.kind);
  if (row.state === 'error') return importRowError(row, dealerId, catalog);
  if (!row.slotId) return 'Osäker · välj fack. Dra kortet till rätt kategori i kartan eller välj ett av förslagen.';
  // A whole-scene entry/exit clip is always saved baked; the batch's background choice does not apply to it.
  if (row.background === 'alpha' && !isSceneTransitionEvent(catalog?.slots?.find(slot => slot.id === row.slotId)?.eventId)) return 'Transparent bakgrund är spärrad för import (serverregel). Välj grön bakgrund eller ta bort filen.';
  return importRowError(row, dealerId, catalog);
}

export function intakeSummary(rows, dealerId, catalog) {
  const unsaved = rows.filter(row => row.state !== 'saved');
  const ready = intakeUploadRows(rows).filter(row => !intakeRowIssue(row, dealerId, catalog));
  const issues = unsaved.map(row => ({ row, message: intakeRowIssue(row, dealerId, catalog) })).filter(item => item.message);
  return { total: rows.length, unsaved: unsaved.length, ready: ready.length, saved: rows.filter(row => row.state === 'saved').length,
    issues, unplaced: unsaved.filter(row => row.state === 'ready' && !row.slotId).length };
}

// Dropped items may be files or folders. Folders are read recursively with the
// browser's entry API; the folder-relative path follows each file. The count
// is bounded so a stray drop of a large tree cannot stall the page.
export async function collectDroppedFiles(dataTransfer, { limit = INTAKE_MAX_DROPPED_FILES, signal } = {}) {
  signal?.throwIfAborted();
  const files = []; let truncated = false;
  const push = (file, path) => { if (files.length >= limit) { truncated = true; return false; } files.push({ file, ...(path ? { path } : {}) }); return true; };
  async function walk(entry, prefix) {
    signal?.throwIfAborted();
    if (files.length >= limit) { truncated = true; return; }
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      signal?.throwIfAborted();
      push(file, prefix ? `${prefix}/${file.name}` : '');
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      while (true) {
        signal?.throwIfAborted();
        const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        signal?.throwIfAborted();
        if (!entries.length) break;
        for (const child of entries) {
          if (files.length >= limit) { truncated = true; return; }
          await walk(child, prefix ? `${prefix}/${entry.name}` : entry.name);
        }
      }
    }
  }
  // Entries and loose files must be read synchronously inside the drop event;
  // the item list is emptied once the handler yields.
  const items = Array.from(dataTransfer?.items ?? []);
  const entries = items.map(item => typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null);
  const loose = items.map((item, index) => entries[index] ? null : item.getAsFile?.() ?? null);
  if (entries.some(Boolean)) {
    for (const [index, entry] of entries.entries()) {
      if (entry) await walk(entry, '');
      else if (loose[index]) push(loose[index], '');
    }
  } else for (const file of Array.from(dataTransfer?.files ?? [])) push(file, intakeRelativePath(file) ?? '');
  signal?.throwIfAborted();
  return { files, truncated };
}
