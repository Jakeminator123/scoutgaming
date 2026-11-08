// A company's slug is also the first segment of its public addresses (/partner/{bolag} today,
// /{bolag}/{spel}/{spelbord} next), so it may never equal a top-level address the product uses on
// www. The list covers vercel.json, apps/web/app and next.config redirects, the Admin and Studio
// base paths, the public files and the platform router; the reserve keeps likely future pages free.
// apps/admin/test/navigation/operator-slug-reserved.test.mjs derives the top-level addresses from
// those sources and fails when one of them is missing here. Names with a dot or a leading
// underscore can never match the slug syntax; they stand here so the list is the whole map.
export const RESERVED_TOP_LEVEL = Object.freeze([
  // vercel.json: the Admin service, its routes and the rewrites to the speech and Studio services.
  'admin-app', 'admin', 'partner', 'lobby', 'studio', 'skapa',
  'speech-stream', 'lipsync-worker', 'moving-speech-stream', 'lipsync-moving', 'shared-room',
  // apps/web/app, apps/web/public, services/game/public and the public presentation modules.
  'about', 'game', 'play', 'player-login', 'api', 'images', 'videos', 'fonts', 'card-presentation',
  'packages', 'games', 'services', 'web', 'presentation-runtime',
  '_next', 'favicon', 'favicon.ico', 'robots.txt', 'sitemap.xml',
  // apps/web/next.config.mjs redirects.
  'lab', 'labb', 'labb-lissabon', 'snabb',
  // packages/navigation/server/platform-routing.mjs and game-entry.mjs.
  'control', 'login', 'logout', 'set-password', 'administration', 'blackjack', 'roulette',
  'assets', 'dealer', 'dealers', 'sfx', 'kevin-cards', 'review', 'media', 'bo', 'chat', 'auth',
  // Reserve for pages the product is likely to add.
  'www', 'app', 'help', 'support', 'docs', 'static', 'public', 'status', 'health', 'robots', 'sitemap',
  'terms', 'privacy', 'account', 'settings', 'register', 'signup', 'scoutgaming', 'croupier', 'v1',
  'embed', 'launch', 'table', 'tables',
]);
const reservedOperatorSlugs = new Set(RESERVED_TOP_LEVEL);
export const isOperatorSlug = value => typeof value === 'string' && value.length <= 63
  && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value) && !reservedOperatorSlugs.has(value);
