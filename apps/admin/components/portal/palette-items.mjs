// ⌘K-palettens innehåll och sökning (command-palette.tsx ritar). Inga anrop och ingen React här, så att urvalet går att
// pröva: Admin bygger sina rader ur katalogen och det sparade projektet (två befintliga GET-vägar som Admins sida redan
// läser), Partnerportalen bara ur bolagets egen ögonblicksbild. En rad navigerar (href eller target) och kan kopiera en
// länk (copy); den skriver aldrig något.
import { ADMIN_BASE, sceneHref } from '../admin/admin-menu.mjs';
import { displayName, isImage, layerAssetImage } from '../admin/admin-list-view.mjs';
import { availablePartnerRooms } from '../../lib/rooms/partner-room-selection.mjs';
import { roomDealerPortrait } from '../../../../packages/presentation/contracts/room-environment.mjs';
import { LOBBY_MEDIA_ROLE, LOBBY_STILL_TYPES } from '../../../../packages/presentation/contracts/lobby-media.mjs';
import { displayLabel } from '../partner-preview-media.mjs';

/** Gemener utan accenter: "Göran" och "goran", "Takvåningen" och "takvaningen" blir samma ord. */
export function foldText(text) {
  return String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/ß/g, 'ss')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Ett skrivfel (ett tecken fel, saknas, för mycket eller två bytta) mot början av ett ord.
function nearPrefix(token, word) {
  if (token.length < 4) return false;
  const close = candidate => {
    const a = token, b = candidate;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i === a.length && i === b.length) return true;
    const rest = (x, y) => a.slice(x) === b.slice(y);
    return rest(i + 1, i + 1) || rest(i + 1, i) || rest(i, i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(i + 2, i + 2));
  };
  return [token.length - 1, token.length, token.length + 1].some(length => length > 0 && length <= word.length && close(word.slice(0, length)));
}

// Bokstäverna i ordning inom ett ord ("mvgs" i "maud vegas" räknas inte, "mdvgs" inte heller): bara som sista utväg.
const inOrder = (token, text) => { let at = 0; for (const char of token) { at = text.indexOf(char, at); if (at < 0) return false; at++; } return true; };

function tokenScore(token, label, rest) {
  const words = label.split(' ');
  if (label.startsWith(token)) return 0.95;
  if (words.some(word => word.startsWith(token))) return 0.9;
  if (label.includes(token)) return 0.75;
  const other = rest.split(' ');
  if (other.some(word => word.startsWith(token))) return 0.6;
  if (rest.includes(token)) return 0.5;
  if (words.some(word => nearPrefix(token, word))) return 0.45;
  if (other.some(word => nearPrefix(token, word))) return 0.3;
  if (token.length >= 3 && words.some(word => inOrder(token, word))) return 0.2;
  return 0;
}

/**
 * cmdk:s filter (value, search, keywords): `keywords[0]` är radens namn, resten är dess sammanhang (bolag, dealer, sort).
 * Varje sökord ska träffa; namnet väger mer än sammanhanget. Tolerant mot å/ä/ö, versaler och ett skrivfel.
 */
export function paletteScore(value, search, keywords = []) {
  const query = foldText(search);
  if (!query) return 1;
  const [first = value, ...others] = keywords.length ? keywords : [value];
  const label = foldText(first), rest = foldText(others.join(' '));
  if (label === query) return 1;
  let score = 1;
  for (const token of query.split(' ')) {
    const one = tokenScore(token, label, rest);
    if (!one) return 0;
    score *= one;
  }
  return score;
}

const item = ({ id, label, hint = '', keywords = [], ...rest }) => ({ id, label, hint, keywords: [label, hint, ...keywords].filter(Boolean), ...rest });
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const enc = encodeURIComponent;

// ——— Admin ———

const MATERIAL = Object.freeze({ background: ['Bakgrund', 'bakgrund'], table: ['Bord', 'bord'], detail: ['Detalj', 'detaljer'] });
/** Namnet utan teknisk märkning: en parentes sist och versionsbeteckningar som "v1" (ett namn per sak). */
const cleanName = (label, fallback) => displayName(String(label ?? '').replace(/\s*\([^)]*\)?\s*$/, '').replace(/(^|[\s·])v\d+(?=$|[\s·])/gi, '$1'), fallback);
const companyHref = id => `${ADMIN_BASE}/companies/${enc(id)}`;
const dealerHref = id => `${ADMIN_BASE}/dealers/${enc(id)}`;

/** Sidor och genvägar som alltid finns i Admin; `menu` är adminMenu. */
export function adminPaletteStatic(menu) {
  return [
    { id: 'actions', heading: 'Snabbval', items: [
      item({ id: 'action:dealer', label: 'Ny dealer', hint: 'Ett foto räcker', icon: 'user-plus', href: '/snabb', keywords: ['skapa dealer'] }),
      item({ id: 'action:table', label: 'Nytt spelbord', hint: 'Välj bolaget och tryck Nytt spelbord', icon: 'spade', href: `${ADMIN_BASE}/companies`, keywords: ['skapa spelbord', 'bord'] }),
      item({ id: 'action:background', label: 'Ladda upp bakgrund', hint: 'Material', icon: 'upload', href: `${ADMIN_BASE}/material?filter=bakgrund`, keywords: ['ny bakgrund', 'bild'] }),
      item({ id: 'action:company', label: 'Nytt bolag', hint: 'Bolag', icon: 'building', href: `${ADMIN_BASE}/companies/new`, keywords: ['skapa bolag'] }),
    ] },
    { id: 'pages', heading: 'Sidor', items: menu.map(row => item({ id: `page:${row.id}`, label: row.label, icon: row.id, href: row.href, keywords: [row.group ?? ''] })) },
  ];
}

/**
 * Bolag, spelbord, dealers, scener och material ur katalogen (`administration`) och det sparade projektet (`project`, får
 * saknas: då utan bilder, scener och material). Arkiverat visas inte.
 */
export function adminPaletteGroups({ administration, project = null, origin = '' }) {
  const operators = (administration?.operators ?? []).filter(row => row.status === 'active' && !row.archivedAt);
  const known = new Set(operators.map(row => row.id));
  const rooms = (administration?.rooms ?? []).filter(row => row.state !== 'archived' && known.has(row.operatorId));
  const dealers = (administration?.dealers ?? []).filter(row => !row.archived);
  const assets = project?.layerAssets ?? [];
  const lanes = new Map((project?.lanes ?? []).map(lane => [lane.id, lane]));
  const asset = id => assets.find(row => row.id === id);
  const company = id => operators.find(row => row.id === id)?.name ?? '';
  const lobby = id => {
    const still = project?.dealers?.find(row => row.id === id)?.lobby?.still;
    return still && asset(still)?.role === 'portrait' ? layerAssetImage(still) : null;
  };
  const background = laneId => {
    const layer = lanes.get(laneId)?.layers?.background;
    const row = asset(layer?.default ?? layer?.allowed?.[0]);
    return isImage(row) ? layerAssetImage(row.id) : null;
  };
  const named = rows => [...rows].sort((a, b) => a.label.localeCompare(b.label, 'sv'));
  const groups = [
    { id: 'companies', heading: 'Bolag', items: named(operators.map(row => item({ id: `company:${row.id}`, label: row.name, icon: 'building', href: companyHref(row.id),
      hint: plural(rooms.filter(room => room.operatorId === row.id).length, 'spelbord', 'spelbord') }))) },
    { id: 'rooms', heading: 'Spelbord', items: named(rooms.map(row => {
      const dealer = row.dealers?.map(entry => entry.name).join(', ') || 'Ingen dealer';
      return item({ id: `room:${row.id}`, label: row.name, icon: 'spade', href: companyHref(row.operatorId), image: background(row.compositionId) ?? lobby(row.dealers?.[0]?.id),
        hint: `${company(row.operatorId)} · ${dealer}`, state: row.state === 'live' ? 'open' : 'paused',
        copy: row.state === 'live' && row.playUrl ? origin + row.playUrl : undefined });
    })) },
    { id: 'dealers', heading: 'Dealers', items: named(dealers.map(row => {
      const count = rooms.filter(room => room.dealers?.some(entry => entry.id === row.id)).length;
      return item({ id: `dealer:${row.id}`, label: row.name, icon: 'user', href: dealerHref(row.id), image: lobby(row.id), portrait: true, hint: count ? `Vid ${plural(count, 'spelbord', 'spelbord')}` : 'Inget spelbord' });
    })) },
  ];
  if (project) {
    groups.push({ id: 'scenes', heading: 'Scener', items: named([...lanes.values()].map(lane => {
      const dealer = dealers.find(row => row.id === (lane.layers?.dealer?.default ?? lane.layers?.dealer?.allowed?.[0]))?.name;
      return item({ id: `scene:${lane.id}`, label: cleanName(lane.label, 'Scen'), icon: 'clapperboard', href: sceneHref(lane.id), image: background(lane.id), hint: dealer ? `Scen · ${dealer}` : 'Scen' });
    })) });
    groups.push({ id: 'material', heading: 'Material', items: named(assets.filter(row => MATERIAL[row.role] && isImage(row)).map(row => {
      const [word, filter] = MATERIAL[row.role];
      return item({ id: `material:${row.id}`, label: cleanName(row.label, word), icon: 'image', href: `${ADMIN_BASE}/material?filter=${filter}`, image: layerAssetImage(row.id), hint: word });
    })) });
  }
  // Nytt spelbord görs på bolagets sida: en genväg per bolag.
  groups.push({ id: 'new-table', heading: 'Nytt spelbord', items: named(operators.map(row => item({ id: `new-table:${row.id}`, label: `Nytt spelbord hos ${row.name}`, icon: 'plus', href: companyHref(row.id), keywords: ['skapa spelbord'] }))) });
  return groups.filter(group => group.items.length);
}

// ——— Partnerportalen ———

/** Dealerns lobbybild på samma adress som lobbyn (bara när ett öppet spelbord erbjuder dealern, annars null). */
function partnerPortrait(snapshot, dealerId) {
  const slug = snapshot.operator?.slug, presentation = snapshot.presentation;
  const still = presentation?.registeredDealers?.find(row => row?.id === dealerId)?.lobby?.still;
  const asset = typeof still === 'string' ? presentation.assets?.find(row => row?.id === still) : null;
  if (!slug || asset?.role !== LOBBY_MEDIA_ROLE || !LOBBY_STILL_TYPES.includes(asset.contentType)) return null;
  return roomDealerPortrait({ portraits: [{ id: dealerId, still, loop: null }] }, dealerId, slug)?.image ?? null;
}
const isOpen = room => room.state === 'live' || room.status === 'active';

/**
 * Palettens grupper för ett bolag: menyns sidor (`navigation`, redan filtrerad på rollen), bolagets egna spelbord och dealers.
 * Bara snapshotens eget bolag: ett spelbord med ett annat bolags id, eller ett annat bolag i `operators`, kommer aldrig med.
 * `target` är { view, request } för arbetsytans go(); `t` väljer språk.
 */
export function partnerPaletteGroups({ snapshot, navigation, t = sv => sv, origin = '' }) {
  const allowed = id => navigation.some(row => row.id === id);
  const rooms = allowed('rooms') ? availablePartnerRooms(snapshot) : [];
  const open = new Set(rooms.filter(isOpen).flatMap(room => room.dealer?.id ? [room.dealer.id] : []));
  const groups = [{ id: 'pages', heading: t('Sidor', 'Pages'), items: navigation.map(row => item({ id: `page:${row.id}`, label: row.label, icon: row.icon, target: { view: row.id } })) }];
  if (rooms.length) groups.push({ id: 'rooms', heading: t('Spelbord', 'Tables'), items: [
    ...rooms.map(room => {
      const dealer = displayLabel(room.dealer?.label ?? '');
      return item({ id: `room:${room.id}`, label: room.name, icon: 'spade', target: { view: 'rooms', request: { roomId: room.id } }, state: isOpen(room) ? 'open' : 'paused',
        image: isOpen(room) && room.dealer?.id ? partnerPortrait(snapshot, room.dealer.id) : null, portrait: true,
        hint: [dealer, isOpen(room) ? t('Öppet', 'Open') : t('Pausat', 'Paused')].filter(Boolean).join(' · '),
        copy: isOpen(room) && room.playUrl ? origin + room.playUrl : undefined });
    }),
    item({ id: 'room:company', label: t('Bolagets standard', 'Company default'), icon: 'spade', target: { view: 'rooms', request: { scope: 'company' } }, hint: t('Panel och marker för alla spelbord', 'Panel and chips for every table') }),
  ] });
  const dealers = allowed('dealers') ? snapshot.assignment?.dealers ?? [] : [];
  if (dealers.length) groups.push({ id: 'dealers', heading: t('Dealers', 'Dealers'), items: dealers.map(dealer => {
    const name = displayLabel(dealer.label ?? dealer.id) || dealer.id;
    const at = rooms.filter(room => room.dealer?.id === dealer.id).length;
    return item({ id: `dealer:${dealer.id}`, label: name, icon: 'user', target: { view: 'dealers' }, image: open.has(dealer.id) ? partnerPortrait(snapshot, dealer.id) : null, portrait: true,
      hint: allowed('rooms') ? at ? t(`Vid ${at} spelbord`, `At ${at} ${at === 1 ? 'table' : 'tables'}`) : t('Inget spelbord', 'No table') : '' });
  }) });
  return groups;
}
