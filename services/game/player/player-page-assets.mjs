import { readFileSync } from 'node:fs';
import { themeModeBootstrap } from '../../../packages/ui/theme-mode.mjs';

// The player's sign-in (/player-login, public/blackjack-entry.html) and the game (public/index.html) are
// plain HTML outside Next. They read the shared design tokens, the motion layer (the wordmark's card
// flip and shine, docs/design/README.md, Rörelse), the shared typefaces and the theme script as
// separate files, which the engine serves (server.mjs) and the web build copies
// (apps/web/tools/player-ui-build.mjs, prepare-platform-ui.mjs) from these exact sources, so the
// pages follow the saved light/dark choice (docs/design/README.md, R5) and the shared theme.
const tokens = new URL('../../../packages/ui/tokens.css', import.meta.url);
const motion = new URL('../../../packages/ui/motion.css', import.meta.url);
// The shared typefaces (packages/ui/fonts/README.md) under the family names tokens.css falls back to:
// headings Big Shoulders (--sg-font-display), text Inter (--sg-font-sans), numbers JetBrains Mono (--sg-font-mono).
const FONTS = [['/sg-big-shoulders.woff2', 'big-shoulders', 'Big Shoulders', '100 900'],
  ['/sg-inter.woff2', 'inter', 'Inter', '100 900'], ['/sg-jetbrains-mono.woff2', 'jetbrains-mono', 'JetBrains Mono', '100 800']];
const fontFile = name => new URL(`../../../packages/ui/fonts/${name}-latin-wght-normal.woff2`, import.meta.url);
const fonts = FONTS.map(([path, , family, weight]) =>
  `@font-face{font-family:"${family}";src:url("${path}") format("woff2");font-weight:${weight};font-style:normal;font-display:swap}\n`).join('');
export const PLAYER_PAGE_ASSETS = Object.freeze({
  '/sg-tokens.css': Object.freeze({ type: 'text/css; charset=utf-8', read: () => readFileSync(tokens, 'utf8') }),
  '/sg-motion.css': Object.freeze({ type: 'text/css; charset=utf-8', read: () => readFileSync(motion, 'utf8') }),
  '/sg-fonts.css': Object.freeze({ type: 'text/css; charset=utf-8', read: () => fonts }),
  // The font files are the binary assets: read as bytes, served and copied as they are.
  ...Object.fromEntries(FONTS.map(([path, name]) => [path, Object.freeze({ type: 'font/woff2', read: () => readFileSync(fontFile(name)) })])),
  '/theme-mode.js': Object.freeze({ type: 'text/javascript; charset=utf-8', read: () => themeModeBootstrap + '\n' }),
});
export const playerPageAsset = pathname => Object.hasOwn(PLAYER_PAGE_ASSETS, pathname) ? PLAYER_PAGE_ASSETS[pathname] : null;
