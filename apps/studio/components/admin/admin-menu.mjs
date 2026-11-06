// Menyn i nya Admin. Adresserna ligger under /admin/ny tills Jakob sagt att den nya duger; delen efter /ny är
// sidkartans slutliga adress, så gamla Admins motsvarighet nås med oldAdminHref.
export const ADMIN_BASE = '/admin/ny';
export const adminMenu = Object.freeze([
  { id: 'overview', label: 'Översikt', href: ADMIN_BASE },
  { id: 'dealers', label: 'Dealers', href: `${ADMIN_BASE}/dealers` },
  { id: 'scenes', label: 'Scener', href: `${ADMIN_BASE}/scenes` },
  { id: 'material', label: 'Material', href: `${ADMIN_BASE}/material` },
  { id: 'companies', label: 'Bolag', href: `${ADMIN_BASE}/companies` },
  { id: 'accounts', label: 'Konton', href: `${ADMIN_BASE}/accounts` },
  { id: 'system', label: 'System', href: `${ADMIN_BASE}/system` },
]);

/** Menyvalet för en adress; en undersida hör till sin förälder. */
export function adminCurrent(path) {
  const section = String(path).split('?', 1)[0].slice(ADMIN_BASE.length + 1).split('/', 1)[0];
  return adminMenu.find(item => item.id === section)?.id ?? 'overview';
}

/** Adressen i gamla Admin, för de verktyg som inte flyttats ännu. */
export const oldAdminHref = path => `/admin${path.startsWith('/') ? path : `/${path}`}`;
