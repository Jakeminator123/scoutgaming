// Admins meny och adresser.
export const ADMIN_BASE = '/admin';
/** Scenens sida i Admin. Här och inte i scene-edit.mjs, så att Partnerportalen kan länka dit utan projektmodellen. */
export const sceneHref = id => `${ADMIN_BASE}/scenes/${encodeURIComponent(id)}`;
// Två grupper: i Studio görs det spelaren ser (dealers, scener, material), i Admin sköts bolag, konton och drift.
const STUDIO = 'Studio', ADMIN = 'Admin';
export const adminMenu = Object.freeze([
  { id: 'overview', label: 'Översikt', href: ADMIN_BASE },
  { id: 'dealers', label: 'Dealers', href: `${ADMIN_BASE}/dealers`, group: STUDIO },
  { id: 'scenes', label: 'Scener', href: `${ADMIN_BASE}/scenes`, group: STUDIO },
  { id: 'material', label: 'Material', href: `${ADMIN_BASE}/material`, group: STUDIO },
  { id: 'companies', label: 'Bolag', href: `${ADMIN_BASE}/companies`, group: ADMIN },
  { id: 'accounts', label: 'Konton', href: `${ADMIN_BASE}/accounts`, group: ADMIN },
  { id: 'system', label: 'System', href: `${ADMIN_BASE}/system`, group: ADMIN },
]);

/** Menyvalet för en adress; en undersida hör till sin förälder. */
export function adminCurrent(path) {
  const section = String(path).split('?', 1)[0].slice(ADMIN_BASE.length + 1).split('/', 1)[0];
  return adminMenu.find(item => item.id === section)?.id ?? 'overview';
}
