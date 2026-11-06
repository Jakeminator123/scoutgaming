// Gamla Admins adresser och /admin/ny/... (adressen under bygget) leder till Admins sidor. Bokmärken ska fortsätta
// att fungera länge. Bara adresser som saknar egen sida kommer hit: app/admin/[...path]/route.ts. Modulen har inga
// beroenden, så att rutten kan buntas och prövas utan dem.
const SECTIONS = new Set(['dealers', 'scenes', 'material', 'companies', 'accounts', 'system']);
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
// Gamla sidor utan egen efterföljare, och vart de hör nu.
const MOVED = Object.freeze({ rooms: '/admin/companies', demo: '/admin/companies', players: '/admin/accounts', ekonomi: '/admin/accounts', drift: '/admin/system', openclaw: '/admin/system/agenter',
  clips: '/admin/dealers', 'dealer-studio': '/admin/dealers', replies: '/admin/dealers', 'dealer-agent': '/admin/dealers', assets: '/admin/material', 'material-library': '/admin/material',
  structure: '/admin/system', deletion: '/admin/system', publication: '/admin/companies' });

/**
 * Den nya adressen för en /admin-adress utan egen sida. Okänt leder till Översikt, aldrig ut ur /admin.
 * @param {string} href sökväg och fråga, till exempel "/admin/dealers/vera?flik=tal"
 */
export function newAdminAddress(href) {
  const [path, query = ''] = String(href).split('?', 2);
  const segments = path.split('/').filter(Boolean).slice(1);
  if (segments.some(part => !SEGMENT.test(part))) return '/admin';
  // Adressen under bygget: samma sida utan /ny, med sina val kvar.
  if (segments[0] === 'ny') {
    const rest = segments.slice(1);
    if (!rest.length) return '/admin';
    return SECTIONS.has(rest[0]) && rest.length <= 4 ? `/admin/${rest.join('/')}${query ? `?${query}` : ''}` : '/admin';
  }
  // En okänd undersida i en sektion som finns: sektionens egen sida.
  if (SECTIONS.has(segments[0])) return `/admin/${segments[0]}`;
  return MOVED[segments[0]] ?? '/admin';
}

/** Svaret som skickar en gammal adress till sin nya. `headers` är ruttens egna rubriker (designPreviewHeaders). */
export const oldAdminRedirect = (href, headers = {}) => new Response(null, { status: 307, headers: { ...headers, Location: newAdminAddress(href) } });
