import { readFileSync } from 'node:fs';
import { themeModeBootstrap } from '../../../packages/ui/theme-mode.mjs';

// The player's sign-in (/player-login, public/blackjack-entry.html) is plain HTML outside Next.
// It reads the shared design tokens and the theme script as two files, which the engine serves
// (server.mjs) and the web build copies (apps/web/tools/prepare-platform-ui.mjs) from these
// exact sources, so the page follows the saved light/dark choice (docs/design/README.md, R5).
const tokens = new URL('../../../packages/ui/tokens.css', import.meta.url);
export const PLAYER_PAGE_ASSETS = Object.freeze({
  '/sg-tokens.css': Object.freeze({ type: 'text/css; charset=utf-8', read: () => readFileSync(tokens, 'utf8') }),
  '/theme-mode.js': Object.freeze({ type: 'text/javascript; charset=utf-8', read: () => themeModeBootstrap + '\n' }),
});
export const playerPageAsset = pathname => Object.hasOwn(PLAYER_PAGE_ASSETS, pathname) ? PLAYER_PAGE_ASSETS[pathname] : null;
