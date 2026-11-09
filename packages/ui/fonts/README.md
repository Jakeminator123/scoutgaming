# Typsnitt för spelklienten

Spelklienten (`services/game/public`) och spelarens inloggning är vanlig HTML utanför Next och kan inte
läsa apparnas `app/fonts`. De läser tokenfilens familjer (`--sg-font-display`, `--sg-font-sans`,
`--sg-font-mono` i `../tokens.css`), och filerna här ger familjenamnen: `/sg-fonts.css` och
`/sg-big-shoulders.woff2`, `/sg-inter.woff2`, `/sg-jetbrains-mono.woff2` i
`services/game/player/player-page-assets.mjs`, som motorn serverar och webbens bygge kopierar.
Rubriker i Big Shoulders, text i Inter och siffror i JetBrains Mono, som på alla ytor; spelkortens och
filmlagrens typsnitt är egna.

| Fil | Familj | Vikter | Källa | Licens |
|---|---|---|---|---|
| `big-shoulders-latin-wght-normal.woff2` | Big Shoulders | 100–900 | `@fontsource-variable/big-shoulders` 5.3.0 (samma fil som `apps/studio/app/fonts`) | OFL-1.1, `bigshoulders-OFL.txt` |
| `inter-latin-wght-normal.woff2` | Inter | 100–900 | `@fontsource-variable/inter` 5.3.0 (samma fil som `apps/admin/app/fonts`) | OFL-1.1, `inter-OFL.txt` |
| `jetbrains-mono-latin-wght-normal.woff2` | JetBrains Mono | 100–800 | `@fontsource-variable/jetbrains-mono` 5.3.0 (samma fil som `apps/admin/app/fonts`) | OFL-1.1, `jetbrainsmono-OFL.txt` |

Latin-delmängden täcker svenska tecken (å ä ö é). Uppdatera genom att hämta samma filnamn från jsDelivr
(`cdn.jsdelivr.net/npm/<paket>@5/files/`), samtidigt i apparnas `app/fonts`.
