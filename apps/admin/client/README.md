# Lobbyklienten

`apps/admin/client` innehåller lobbyns UI-källa (den interna `/admin/lobby` och den publika
`/lobby`) och navigationsadaptern som både lobbyn och Admins verktyg använder (`runtime/`). Klienten hör till
Admins npm-paket (`apps/admin/package.json` och dess låsfil) men har ett eget esbuild-bygge; Admin äger rutter,
inloggning och server-API:er.

Admin byggs bara av Next (ADMIN-NY steg 3, 8 november 2026). Det Admin lånade ur gamla Admins klient ligger nu
under `apps/admin/components/admin/`: verktygen i `tools/`, kitet i `kit/`, webbläsarmodulerna med sina prov i
`lib/` och verktygsytans stilmall i `tool-css/` (kompilerad av `tools/admin-tool-css.cjs`). Talverktygen
(Taldrift, Svarsbibliotek) och gamla menymodulen är raderade; Git har dem kvar.

Klientens beroenden och byggverktyg (React, esbuild, TypeScript, Tailwind,
postcss) står i `apps/admin/package.json`; Tailwind och postcss är samma som i
`apps/web`. Uppgradera dem i alla berörda paket i samma PR;
`test/delivery/toolchain-versions.mjs` kontrollerar det mot
[versionsmatrisen](../../../START-HERE.md#köra-och-testa). Aktuella versioner läses ur paketmanifesten, inte ur äldre införandeplaner.

| Del | Ansvar |
| --- | --- |
| `lobby/` | Lobbyn, med skilda katalogadaptrar för intern visning och publik spelaringång |
| `runtime/` | Navigations- och bildadaptrar, gemensam CSS och den publika lobbykatalogen |
| `build.mjs` | Typkontrollerar lobbyn och bygger de två lobbypaketen till `apps/admin/design-preview-build/` |

`apps/admin/tools/prepare-design-preview.mjs` bygger klienten i Studios `dev`
och `build` med verktygen från Studios `npm ci`; den installerar ingenting.
`app/admin/[...path]/route.ts` serverar den interna lobbyn och byggets filer med personalbehörighet;
`app/lobby/[[...path]]/route.ts` serverar det publika lobbybygget utan
Admin-paketet. Den publika lobbyn läser bara publicerad katalogdata via
`runtime/public-lobby-catalog.mjs` och `packages/player-catalog`.

## UI, tema och kontrakt

Admin och lobbyn byggs med Tailwind 4. Delade färger och typsnitt definieras i
[tokens.css](../../../packages/ui/tokens.css). Studios Next-layout, webbens layout och
klientbygget (båda lobbybyggena, som laddar `theme-mode.js` före stilmallen)
använder samma [temastart](../../../packages/ui/theme-mode.mjs): sparat `sg-theme`, annars mörkt
läge. Partnerportalens CSS, lobbyns `lobby/app/globals.css` och webbens
`apps/web/app/globals.css` mappar sina befintliga namn (shadcn-namnen och `--scout-*`)
till samma `--sg-*`-tokens; de två `globals.css` har inga andra egna färgvärden än
varumärkesfärger utan token. Webbens startsida och spelarsidor (`/play/profil`,
`/play/historik`) följer läget; Om oss och spelet `/game` har hårdkodade färger och
följer inte läget förrän de läser tokens. I ljust läge är lime bara
knappfyllning; lime som text, kant och fokus blir `--sg-mark`, och kort med foto eller
video behåller ljus text (`--sg-media-text`). Reglerna som ytorna mäts mot, och
kontrollen `tools/check-ui-rules.mjs`, står i [designguiden](../../../docs/design/README.md).
I portalen är flikar, filterval och portalradens nivåväxlare minst 40 px höga (R2);
en statusbricka (`Badge`) är inte klickbar och undantas.

Återanvänd portalens delar ([ui.tsx](../components/portal/ui.tsx) och dialogerna och formulärdelarna i
[form.tsx](../components/portal/form.tsx)) och befintliga tabellkomponenter. Gamla Admins kit
(`components/admin/kit/`) finns bara kvar för talets kort i verktygsytan. Partnerportalens egna
adaptrar beskrivs i [dess guide](../components/partner/README.md). De har levande
konsumenter och kan förenklas tillsammans med dem. Historiska pixelmått, menyantal
och komponentnamn är inte låsningar av nästa design.

Behåll tangentbordsåtkomst, synligt fokus, kontrast och begripliga tom-/feltillstånd.
Status ska kunna förstås utan enbart färg. Relevanta prov är
[kitets beteenden](../test/admin/admin-ui-kit.test.mjs), [valda menyposters fokus](../test/admin/css-focus-ring.test.mjs),
[knappars fokus](../test/admin/admin-chart-focus.test.mjs) och [tokens](../../../test/presentation/theme/ui-tokens.mjs).
Browserproven mäter tangentbordsfokus och kontrast i båda teman och högkontrastläge.
Ett provkvitto gäller den provade versionen;
en dokumentlänk är inget nytt godkännande av layout eller produktbeteende.

Publicering, bolagsisolering, revisioner och sparade utkast är serverkontrakt.
Följ [användarguiden](../docs/README.md), [publiceringsmodulen](../lib/rooms/room-release.mjs)
och dess [beteendeprov](../test/rooms/room-release.test.mjs). Kvarvarande produktarbete
samlas i [körplanen](../../../docs/plans/organisation/KORPLAN-v2.md).

Den som ändrar bygget, temat eller dessa kontrakt uppdaterar denna guide i samma
PR. Kontrollera manifest, konsument och berörda beteendeprov; en ny datumstämpel
ersätter inte den kontrollen.

## Bygga

Från reporoten med Node 24, efter `npm ci` i `apps/admin`:

```sh
node apps/admin/tools/prepare-design-preview.mjs
```

### Bygg om när du sparar

Lobbyn serveras från klientbygget på disk; Nexts omladdning bygger inte om det.
Starta bevakningen i en egen terminal:

```powershell
npm --prefix apps/admin run dev:client
```

Bevakningen bygger om när klientens källfiler eller återanvända komponenter
och kontrakt ändras, kör högst ett bygge åt gången och visar byggfel i
terminalen. Ladda om lobbyfliken när bygget lyckats; osparade utkast laddas
inte om automatiskt. Ändras Studios paketmanifest eller låsfil: stoppa
bevakningen, kör `npm ci` i `apps/admin` och starta igen. Scenförhandsvisningens
`/preview/`-resurser byggs med `npm --prefix apps/admin run prepare:preview`.

`.cache/` och `apps/admin/design-preview-build/` är lokala
byggresultat och checkas inte in. Nytt UI-arbete hör hemma i `/admin` och
`/lobby`; `/control` är bara en redirect.
