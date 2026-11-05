import { clipLifecycleBlocker, lifecycleClipReferences, lifecycleMessage } from './studio-lifecycle.mjs';

// Pure planning of what a confirmation dialog shows. No requests here: the
// server still owns the final checks, these texts describe their outcome.
const clipLabel = video => video?.classification?.label ?? video?.label ?? video?.id ?? 'Klippet';
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const retryHint = eligibility => {
  const ms = eligibility?.retryAfterMs;
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  return ` Försök igen om cirka ${plural(minutes, 'minut', 'minuter')}.`;
};
const listed = (names, limit = 8) => names.length <= limit ? names : [...names.slice(0, limit), `+ ${names.length - limit} till`];

export function clipArchivePlan({ project, inventory, dealerId, ids, archived = true }) {
  const videos = ids.map(id => inventory.videos.find(row => row.id === id));
  const names = videos.map(clipLabel);
  const blocker = videos.map(video => clipLifecycleBlocker(project, video, dealerId, archived ? 'archive' : 'restore')).find(Boolean) ?? '';
  const uses = archived ? [...new Set(ids.flatMap(id => lifecycleClipReferences(project, id).map(row => row.label)))] : [];
  const single = ids.length === 1, subject = single ? names[0] : plural(ids.length, 'klipp', 'klipp');
  const items = [];
  if (!single) items.push(...listed(names));
  if (archived) items.push(...uses.map(label => `Används: ${label}`));
  if (archived && single && !uses.length) items.push('Används inte i något sparat val.');
  if (!single) items.push('Klippen ändras ett i taget. Stoppar servern ett klipp avbryts resten, och redan ändrade klipp redovisas.');
  return {
    kind: archived ? 'archive' : 'restore', ids, names, uses, blocker,
    title: archived ? `Radera ${subject}?` : `Återställ ${subject}?`,
    summary: archived
      ? `${single ? 'Klippet' : 'Klippen'} flyttas till arkivet och försvinner från klippkartan och spelarens val. Filen bevaras och kan återställas från Arkiv.`
      : `${single ? 'Klippet' : 'Klippen'} återförs till biblioteket. Inga kopplingar eller publiceringar återskapas automatiskt.`,
    items,
    error: blocker ? lifecycleMessage(blocker) + (blocker === 'studio_media_in_use' ? ' Koppla loss klippet i klippkartan och spara utkastet först.' : '') : '',
    confirmLabel: blocker ? undefined : archived ? 'Radera' : 'Återställ',
    cancelLabel: blocker ? 'Behåll' : 'Avbryt',
    busyLabel: archived ? 'Raderar…' : 'Återställer…',
  };
}

export function clipDeletePlan({ video, eligibility }) {
  const name = clipLabel(video);
  const allowed = eligibility?.allowed === true;
  return {
    kind: 'delete', allowed, reason: allowed ? '' : eligibility?.reason ?? '',
    title: `Radera ${name} permanent?`,
    summary: allowed ? 'Filen och dess registrering raderas för alltid. Det går inte att ångra.' : 'Servern tillåter inte permanent radering just nu. Klippet ligger kvar i arkivet.',
    items: allowed ? ['Klippet försvinner ur arkivet och alla register.', 'Servern har kontrollerat att inga kopplingar, publiceringar eller andra arbetsytor använder filen.'] : [],
    error: allowed || !eligibility ? '' : lifecycleMessage(eligibility.reason) + retryHint(eligibility),
    confirmLabel: allowed ? 'Radera permanent' : undefined,
    cancelLabel: allowed ? 'Avbryt' : 'Behåll i arkivet',
    busyLabel: 'Raderar…',
  };
}
