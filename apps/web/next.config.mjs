import { fileURLToPath } from 'node:url';
import {adminDocumentHref} from '../../packages/navigation/admin-workspace-routes.mjs';
/** @type {import('next').NextConfig} */
const nextConfig = {
  // Hindra `next dev` från att skriva AGENTS.md i appen; Next 16-guiden: se appens README.md.
  agentRules: false,
  // Keep local Windows builds responsive while other apps and agents are running.
  ...(process.platform === 'win32' && !process.env.CI ? { experimental: { cpus: 4 } } : {}),
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  // /game serves the engine document in canonical mode; the local shell is the non-Neon fallback.
  outputFileTracingIncludes: { '/game': ['./runtime-ui/game.html'], '/player-login': ['./runtime-ui/blackjack.html'] },
  images: {
    unoptimized: true,
  },
  async redirects() {
    // Retired lab bookmarks go straight to the Admin workspace. Game, lobby,
    // Admin and Partner routing is owned by proxy.ts and the Services config.
    return [
      ...['/lab', '/labb', '/labb-lissabon'].map(source => ({source, destination: adminDocumentHref('/control'), permanent: false})),
      {source: '/labb/filmer', destination: adminDocumentHref('/control/videos'), permanent: false},
      {source: '/labb/zoner', destination: adminDocumentHref('/control/zones'), permanent: false},
      {source: '/labb/guide', destination: adminDocumentHref('/control/guide'), permanent: false},
      // Kort adress till Ny dealer (en dealer ur foto eller beskrivning) i Studio under /studio; den gamla
      // adressen /skapa leder dit i Studios egen next.config.mjs (vercel.json skickar /skapa/* till tjänsten studio).
      {source: '/snabb', destination: '/studio/snabb', permanent: false},
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          // The game has no camera or microphone since 2026-11-05; no page may ask for them.
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // The player area has buttons and forms; like /game (lib/server-ui.mjs) only our own origin may frame it.
        source: "/play/:area(profil|historik)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ]
  },
}

export default nextConfig
