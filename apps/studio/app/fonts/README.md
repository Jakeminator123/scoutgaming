# Typsnitt

Variabla woff2-filer, latin-delmängd, laddade med `next/font/local` i `app/layout.tsx`, som i Admin
(`apps/admin/app/fonts`). Lokala filer så att bygget inte beror på fonts.googleapis.com.

| Fil | Familj | Vikter | Källa | Licens |
|---|---|---|---|---|
| `big-shoulders-latin-wght-normal.woff2` | Big Shoulders | 100–900 | `@fontsource-variable/big-shoulders` 5.3.0 | OFL-1.1 |
| `inter-latin-wght-normal.woff2` | Inter | 100–900 | `@fontsource-variable/inter` 5.3.0 (samma fil som Admin) | OFL-1.1 |
| `jetbrains-mono-latin-wght-normal.woff2` | JetBrains Mono | 100–800 | `@fontsource-variable/jetbrains-mono` 5.3.0 (samma fil som Admin) | OFL-1.1 |

Latin-delmängden täcker svenska tecken (å ä ö é). Uppdatera genom att hämta samma filnamn från jsDelivr
(`cdn.jsdelivr.net/npm/<paket>@5/files/`).
