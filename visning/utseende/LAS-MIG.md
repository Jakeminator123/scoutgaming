# Utseendet

Det gemensamma utseendet för webben, studion och spelbordets klient: färger, typsnitt, knappar och kort. Än så länge finns bara beroendena. Koden kommer i nästa PR, och tills dess släpper `exports` inte ut något.

| Beroende | Till |
|---|---|
| `tailwindcss` | Stilfilen läser in den. Samma version som `@tailwindcss/postcss` i [webben](../../ytor/webb/LAS-MIG.md) |
| `clsx`, `tailwind-merge` | Sätter ihop klassnamn, så att den sista av två klasser som krockar vinner |
| `lucide-react` | Ikoner |
| `@fontsource-variable/space-grotesk` | Typsnitt för rubriker |
| `@fontsource-variable/inter` | Typsnitt för text |
| `@fontsource-variable/jetbrains-mono` | Typsnitt för tal |

Typsnitten hämtas som npm-paket, eftersom binära filer inte får ligga i Git. Licensen är OFL-1.1. Ladda bara den latinska delen.
