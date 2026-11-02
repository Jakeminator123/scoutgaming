// Transitional routing only. Neon remains the authority for access and bytes.
const aliases = Object.freeze(Object.fromEntries([
  '/about/scout-lounge.png', '/about/scout-lounge.mp4',
  '/videos/ai-casino-demo.mp4', '/videos/fantasy-card.mp4',
].map(path => [path, '/media/site/runtime/web' + path])));
const canonicalPaths = new Set(Object.values(aliases));
export const WEB_MEDIA_ABSENCE_HEADER = 'x-croupier-web-media';
export const webMediaPath = path => Object.hasOwn(aliases, path) ? aliases[path] : null;
export const isCanonicalWebMediaPath = path => canonicalPaths.has(path);
