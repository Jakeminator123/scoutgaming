# Local frontend fonts

The frontend uses these bundled fonts through `next/font/local`. Production
builds do not fetch CSS or font files from Google Fonts. Each family's SIL Open
Font License is included alongside its font.

Roles (docs/design/README.md): headings in Big Shoulders (`--sg-next-display`),
text in Inter (`--font-inter`, also read as `--sg-next-body`) and numbers in
JetBrains Mono (`--sg-next-mono`), the same families as Admin, Studio and the lobby.
Cormorant Garamond stays only for the decorative playing cards (`font-serif` in
`components/landing/deco.tsx`), which keep their own typeface.

| Bundled file | Source | SHA-256 of bundled WOFF2 |
| --- | --- | --- |
| `big-shoulders-latin-wght-normal.woff2` | `@fontsource-variable/big-shoulders` 5.3.0, latin subset, weights 100–900 (same file as `apps/studio/app/fonts`) | `b0cb3d2f6c96bce799a1f8d9f67eae447d84e2da14d592de186f2ede1c038d50` |
| `jetbrains-mono-latin-wght-normal.woff2` | `@fontsource-variable/jetbrains-mono` 5.3.0, latin subset, weights 100–800 (same file as `apps/admin/app/fonts`) | `18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e` |
| `Inter-Variable.woff2` | Google Fonts `ofl/inter/Inter[opsz,wght].ttf` | `89968bdca822aedbd4f81d7b9264225e023b4ef7cd1ea59d0ce827a4be77dfb3` |
| `CormorantGaramond-Variable.woff2` | Google Fonts `ofl/cormorantgaramond/CormorantGaramond[wght].ttf` | `372d9194e0f93bdbd2db43ebde9c1669920bacfc8b631d04523b58c525e217e8` |

The Google Fonts files are frozen at commit
[`66928797f271fed5ee428544e7229685e2d90127`](https://github.com/google/fonts/tree/66928797f271fed5ee428544e7229685e2d90127/ofl)
and were converted from the upstream variable TTF to WOFF2 with FontTools, without
subsetting, instancing or editing glyphs; they include Swedish characters. The latin
subsets also cover å ä ö é. Update the fontsource files from jsDelivr
(`cdn.jsdelivr.net/npm/<package>@5/files/`).
