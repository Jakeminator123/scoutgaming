# Designguide

Reglerna som Admin (`/admin`), partnerportalen (`/partner`), lobbyn (`/lobby`), startsidan (`/`) och spelet (`/game`) mäts mot. De kommer från Johns designregler och Jakobs tillägg, och guiden är deras enda hem: UI/UX-planen (`docs/plans/UI-UX.md`) hänvisar hit och raderas när PR 2–8 är mergade. Orden följer [ordlistan](../TERMINOLOGI.md). Reglerna är en standard att utgå från, inte lås: en historisk plan låser inte menyantal eller layout ([AGENTS](../../AGENTS.md#produkt-och-källor)). Tre regler gäller alltid, eftersom de handlar om att UI:t fungerar och inte om smak: R3 (visa inget som inte fungerar), R5 (kontrast) och R10 (tangentbord och fokus). Övriga R- och G-regler är Johns och Jakobs layoutstandard: utgå från dem, och motivera en avvikelse kort i PR-texten i stället för att låta kontrollen neka den. Jakob bedömer det visuella själv; ingen rad här är visuell acceptans.

## Regler

| # | Regel | Källa |
| --- | --- | --- |
| R1 | En primär lime-knapp per vy. Allt annat är sekundärt eller ghost. Dialoger och sidopaneler räknas som egna vyer. | John, regel 2 |
| R2 | Nivåväxlare, chips och flikar är 40 px höga; klickytor minst 40 px på touch. | John, regel 10 |
| R3 | Visa inget som inte fungerar: ingen attrapp, ingen "kommer snart"-siffra, inga sökfält utan sökning. Ärliga tomma tillstånd säger vad som saknas och vad som gör att det kommer. | John; Jakobs målbild regel 3 |
| R4 | Sidomeny i fem grupper, mörk i båda lägena, lime markerar vald post. | John |
| R5 | Lime/ink-paletten ur `packages/ui/tokens.css`; ljust och mörkt läge via klassen `light` på `<html>`, aldrig efter OS. Kontrast minst 4,5:1 för text, 3:1 för markeringar. | John; tokens.css |
| R6 | En gemensam sidmall: eyebrow → titel (+ statuschip) → intro → åtgärder till höger → flikrad → tyst notis. Alla ytor följer samma sidmall. | John |
| R7 | Sju begrepp i UI med ordlistans ord: bordets bild heter **Bordsgrafik** (inte "bord", som förväxlas med Spelbord), `illustration` heter **Lobbybild**, spelbordets egna val heter **Materialval**. Gamla ord bort: lane, sammansättning, scen, scenmall, paket, miljöbild, utseende, branding, rum/spelrum, Croupier. | Ordlistan |
| R8 | Samma komponenter, olika navigation, egen serverkontroll per nivå. En dold meny är ingen behörighet. | Jakobs målbild regel 2 |
| R9 | Destruktiva åtgärder beskriver konsekvensen före. **Ta bort** visar serverns kontroll (vad som påverkas, vad som stoppar, vad som aldrig raderas, om filerna raderas senare) och **Bekräfta** skickar just den kontrollen; ingen papperskorg och inget Ångra ([användarguiden › Ta bort](../../apps/studio/docs/README.md#ta-bort)). | AGENTS.md; Jakobs beslut Q7 (2026-11-04) |
| R10 | Tangentbord, synligt fokus (`--sg-mark`), status som förstås utan färg, `prefers-reduced-motion`. | client/README |

Spelvyn `/game` (Jakob 3 november):

| # | Regel |
| --- | --- |
| G1 | Stående telefon visar alla sju platser, som datorn (Bordsstandarden, Jakob 7 november: en standard i `packages/presentation/contracts/table-standard.mjs` för Admin, spelet och /snabb). Varje plats har minst 44 px tryckyta; på en smal telefon blir insatsrutorna mindre, och insats och knappar står i bottenfältet. Bordet beskärs utanför bilden: ingen synlig bordsfot eller underkant. |
| G2 | Liggande telefon visar den breda desktop-vyn med sju platser. |
| G3 | Överlägg för marker, chatt och övriga knappar fungerar i båda lägena och täcker aldrig kort, landningar eller dealerns händer. |
| G4 | Ingen zoom och ingen kamera per plats (Jakob 2026-10-28). |
| G5 | Geometrin ägs av dealerflödesagenten: landningar och boxindexering i `packages/presentation/runtime/game-overlay-layout.mjs`, `services/game/public/card-presentation/`, `services/game/public/local-presentation.mjs`, placeringseditorn `apps/studio/components/blackjack-scene-placement-editor.tsx` och mobilgeometrin. UI/UX ändrar visuell stil, layout, knappar och chatt, inte geometri. Markörernas visuella stil får UI/UX röra: `services/game/public/shared-room-view.mjs`, `services/game/public/shared-room-layout.mjs` (bara visuell stil och placering på punkter layouten redan ger) och `services/game/public/styles.css`. |
| G6 | En knapp visas bara när servern tillåter handlingen. En spelare som lämnar (`leaving`) eller är frånvarande får inga Hit/Stand/försäkringsknappar, och bordet väntar inte ut `actionMs` för den handen: servern avslutar handen direkt (automatisk Stå), klienten döljer knapparna. |
| G7 | Varje box har en markör på bordet (Jakob 6 november): **insatsrutan**, en tryckt ellips med boxens nummer under kortens landningspunkt. Första trycket väljer boxen, nästa lägger marken. Filten är tyst: en ledig box visar bara ellipsen, och bara den valda boxen bär ett ord. Insatser ligger som staplar av rackets marker. Alla sju insatsrutor syns i alla format; på stående telefon är ellipsen mindre men tryckytan minst 44 px (G1). Insatsrutans punkt är geometri (box-indexerad, per format; dealerflödesagenten äger den); UI/UX ritar markören. Markerraden väljer valören, men placeringen sker på bordet. |
| G8 | Överlägget är responsivt mot vyns bredd **och** höjd: markörer skalar med vyn och trängs inte, och knapparna (Ångra, Dubbla, Upprepa, Alla egna, Rensa) får plats utan att krocka. Bottenkontrollerna står i ett samlat fält vid skärmens kant, inte som lösa knappar på bordet. Mobilen har samma sju rutor som datorn med mindre markörer; kontrollerna är ett eget läge, inte en krympt desktop. |
| G9 | Lobbykortet för en dealer visar dealerns automatiska **Lobbybild** och **Lobbyvideo** (dealerflödesagenten skapar dem) och en ärlig platshållare tills de finns, aldrig en lånad eller påhittad bild. |

## Tokens och lägen

Alla färger och typsnitt har sitt värde i [tokens.css](../../packages/ui/tokens.css) (`--sg-*`). Admin, Studios Next-sidor, partnerportalen, lobbyn och webben läser dem; lobbyns och webbens egna namn (shadcn-namnen och `--scout-*`) pekar på tokens i respektive `globals.css`. Mörkt är standard. Ljust läge gäller när `<html>` har klassen `light`, som [startskriptet](../../packages/ui/theme-mode.mjs) sätter före första målningen efter det sparade valet `sg-theme`; samma val gäller på hela domänen. Tillvalstemat Skapa (klasserna `dark skapa`: videostudions mörkgröna yta med mässing i stället för lime, ett mörkt läge) väljs i Admins sidomeny bredvid Mörkt och Ljust och ändrar ingen standard; om det blir standard avgör Jakob. Webbens startsida och spelarsidor (`/play/profil`, `/play/historik`) följer läget. Startsidans lägen (`[data-mode]`) har en ljus accent för fyllning och mörka ytor och en mörkare accenttext för ljust läge. Hjältens filtkort och fantasyvideo är bildytor och mörka i båda lägena. Om oss har egna hårdkodade färger och är en mörk yta tills den läser tokens. Lime är knappfyllning; som text, kant och fokus i ljust läge används `--sg-mark`/`--sg-accent-text`. Text på foto och video och deras mörka toning använder `--sg-media-text` och är ljus i båda lägena.

Kontrasten provas i [ui-tokens](../../test/presentation/theme/ui-tokens.mjs): Admins kit och lobbyns ytor renderade i alla lägen, och lobbyns och webbens tokenpar beräknade ur tokenfilen, även startsidans lägesaccenter.

## Kontrollen

`node tools/check-ui-rules.mjs` läser R1–R4, G1 (sju platser med minst 44 px tryckyta på stående telefonbredder, även för ett bord sparat med tre mobilplatser) och G6 i koden och skriver varningar med `fil:rad`; `--json` ger `{warnings:[{file,line,category,detail}]}`, den form kretsloppets sammanställning (`tools/check-all.mjs`) läser när orkestratorn registrerat kontrollen; tills dess körs den för hand. Varningar fäller inget; exitkod 1 betyder bara att kontrollen inte kunde köras. Regelregistret och vad varje regel läser står i verktygets huvud. Allt utom G1 och R4 är textheuristik: R1 räknar primära knappar som kan synas samtidigt per komponent, flikgren och dialog, och alternativ i samma villkor räknas en gång. R7 (gamla ord) läses av ordlistans egen kontroll (`tools/check-terminology.mjs`), som levereras i PR #918 och gäller efter merge; till dess granskas R7 manuellt mot [docs/TERMINOLOGI.md](../TERMINOLOGI.md). Provet finns i [test/delivery/check-ui-rules.mjs](../../test/delivery/check-ui-rules.mjs).
