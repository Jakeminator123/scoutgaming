# Admin- och lobbyklienten

`apps/studio/client` innehåller lobbyns UI-källa (den interna `/admin/lobby` och den publika
`/lobby`) och de Admin-delar som Admins Next-sidor (`apps/studio/app/admin`) lånar. Klienten hör till Studios npm-paket (`apps/studio/package.json`
och dess låsfil) men har ett eget esbuild-bygge; Studio äger rutter, inloggning
och server-API:er.

Klientens beroenden och byggverktyg (React, esbuild, TypeScript, Tailwind,
postcss) står i `apps/studio/package.json`; Tailwind och postcss är samma som i
`apps/web`. Uppgradera dem i alla berörda paket i samma PR;
`test/delivery/toolchain-versions.mjs` kontrollerar det mot
[versionsmatrisen](../../../START-HERE.md#köra-och-testa). Aktuella versioner läses ur paketmanifesten, inte ur äldre införandeplaner.

| Del | Ansvar |
| --- | --- |
| `admin/` | Delar som Admins Next-sidor lånar: klippkartan, dialogerna, kitet (`components/ui`) och modulerna i `lib`. Gamla Admins egen bunt (`entry.tsx` och dess sidor) är borttagen. |
| `lobby/` | Lobbyn, med skilda katalogadaptrar för intern visning och publik spelaringång |
| `runtime/` | Navigations- och bildadaptrar, gemensam CSS och den publika lobbykatalogen |
| `build.mjs` | Typkontrollerar lobbyn och bygger de två lobbypaketen och assistentens chattimport (`admin/chat-import.js`) till `apps/studio/design-preview-build/` |

`apps/studio/tools/prepare-design-preview.mjs` bygger klienten i Studios `dev`
och `build` med verktygen från Studios `npm ci`; den installerar ingenting.
`app/admin/[...path]/route.ts` serverar den interna lobbyn och byggets filer med personalbehörighet;
`app/lobby/[[...path]]/route.ts` serverar det publika lobbybygget utan
Admin-paketet. Den publika lobbyn läser bara publicerad katalogdata via
`runtime/public-lobby-catalog.mjs` och `packages/player-catalog`.

[`admin/lib/roulette/`](admin/lib/roulette/) samlar klippbindning, startredigering
och mediegranskning med deklarationer och fyra beteendeprov. Komponenterna i
`admin/components/studio/` använder samma moduler; full regression registrerar
proven på deras nya sökvägar.

[`admin/lib/dealers/`](admin/lib/dealers/) samlar dealerregister, porträtt,
uppspelning, filmprofiler och klippimport med deklarationer och beteendeprov.
Klippintaget använder samma dealerbundna katalog och importvalidering som
chattimporten. Röstprofilens komponentprov finns i samma grupp; komponenterna
ligger fortsatt i `admin/components/studio/`.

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
I Admins kit är flikar, filterchips och portalradens nivåväxlare minst 40 px höga (R2);
en statusbricka (`Badge`) är inte klickbar och undantas.

Återanvänd [Admin-kitet](admin/components/ui/kit.tsx), [sidhuvudet](admin/components/ui/page-header.tsx)
och befintliga formulär-, tabell- och dialogkomponenter. Partnerportalens egna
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

Från reporoten med Node 24, efter `npm ci` i `apps/studio`:

```sh
node apps/studio/tools/prepare-design-preview.mjs
```

### Bygg om när du sparar

Lobbyn serveras från klientbygget på disk; Nexts omladdning bygger inte om det.
Starta bevakningen i en egen terminal:

```powershell
npm --prefix apps/studio run dev:client
```

Bevakningen bygger om när klientens källfiler eller återanvända komponenter
och kontrakt ändras, kör högst ett bygge åt gången och visar byggfel i
terminalen. Ladda om lobbyfliken när bygget lyckats; osparade utkast laddas
inte om automatiskt. Ändras Studios paketmanifest eller låsfil: stoppa
bevakningen, kör `npm ci` i `apps/studio` och starta igen. Scenförhandsvisningens
`/preview/`-resurser byggs med `npm --prefix apps/studio run prepare:preview`.

`.cache/` och `apps/studio/design-preview-build/` är lokala
byggresultat och checkas inte in. Nytt UI-arbete hör hemma i `/admin` och
`/lobby`; `/control` är bara en redirect.
