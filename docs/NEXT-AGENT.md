# Nästa agent

Aktuellt restarbete, uppdaterat 5 november 2026.
Kanonisk checkout: huvudcheckouten på den dator du kör på (`<mapp>/scoutgaming`; Jakob har två
datorer, se [Ny dator](../START-HERE.md#ny-dator)). Börja i [START-HERE](../START-HERE.md)
och [AGENTS](../AGENTS.md); kontrollera färsk branch, HEAD och uppdragsägare.
Kör först `node tools/clean-worktrees.mjs` (läsande): varje arbetskopia med ocommittade ändringar,
ej pushade commits eller öppen PR är ett avbrutet eller pågående uppdrag. Läs dess diff och
överlämning (`node tools/portable-workflows.mjs list --repo <huvudcheckout>`) innan du börjar något nytt.
En daterad uppgift här är inte aktuell molnacceptans.

## Läget

- Jakobs beslut 2026-11-04: **allt arbete sker i produktionen på `main` med en nystart av
  produktdata**; preprod och dev är uppskjutna. Ordningen står i
  [REN-PRODUKTION](plans/REN-PRODUKTION.md) och gäller före [MILJOER](plans/MILJOER.md).
- Fas 0: #935 (START-HERE för fler datorer, verktyg och konton) och #936 (planen) är mergade;
  Blob-lagren i miljökontrollen och Atlas (steg 0.2) blir en PR från `jakob/claude-atlas-blob-1104`.
  Claude-kontot är bytt (0.4). claude.ai Render och Neon är inte anslutna; `.env.local` på stationära
  har `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING` och sedan 2026-11-05 `NEON_API_KEY` (Neons REST-API).
- Fas 1 är klar utom 1.5: branchbyggen av i `scoutgaming-preview` och det gamla Vercel-aliaset
  borttaget 2026-11-04 (kvitto i `<återställningsmappen>/2026-11-04/ren-produktion/`); 1.3 och 1.4
  utgår enligt Jakob. 1.5 (miljökontrollen som kvitto) körs när 0.2 mergats. Produktionslagret är
  kopplat till `scoutgaming` för både Preview och Production (projektets branchbyggen är av); det
  nya lagret kopplas bara till Production (steg 2.5).
- `merge-pr.mjs` kräver gh 2.100 eller nyare (`gh api --allow-escape-sequences`). Stationära har
  2.103.3 sedan 2026-11-05; kontrollera `gh --version` på bärbara.
- Spelmotorn i produktion (Render `croupier-v3`) kör `1d22b37` (#917) enligt
  `https://croupier-v3.onrender.com/__cloud/version` 2026-11-04 kväll; `main` har därutöver #918
  (verktyg), #933, #935 och #936 (dokument) och #934 (motorrättelse). Läs versionen på nytt före
  deploy; den sker manuellt i planens steg 2.5.
  Branchen `preview` står på `439e8d64a` och är parkerad; previews data (Kevin V3, mannen i
  blått, bakgrunder) följer inte med av sig själv utan laddas upp igen i produktionen (fas 3).
- Kevin tog 2026-11-04 bort de tre felnamnade `jakob/claude-*`-brancherna; deras arbete ligger i
  `kevin-livepatches-20261104` och de använder `kevin*` framöver.
- Ordlistan [TERMINOLOGI](TERMINOLOGI.md) vinner vid ordval; 693 gamla ord återstår (mest i
  `docs/` och Admin-klienten, 16 i spelmotorn). [Designguiden](design/README.md) är UI-reglernas
  enda hem; reglerna är standard att utgå från, R3, R5 och R10 gäller alltid. [UI/UX-planen](plans/UI-UX.md)
  bär bara PR 3, 4a, 4c och 8 samt Q7 och Q8.
- Kretslopp: `node tools/check-all.mjs` ger rapporten; `node tools/check-environments.mjs` är den
  läsande miljökontrollen (Vercel-, Blob- och ledger-delarna hoppas över utan lokala nycklar;
  `.env.local` har Vercel-token under namnet `VERCEL_TOKEN_SCOUTGAMING`). Atlas har vyerna
  Kretslopp och Miljöer ([Atlas-guiden](../tools/system-map/README.md#kretslopp)).
  `node tools/clean-worktrees.mjs` rapporterar; `--apply` städar bara bevisat avslutat.

## Väntar på Jakob

- Ja till [REN-PRODUKTION](plans/REN-PRODUKTION.md) steg 2.1 (backup) och 2.3 (ny databas), därefter per steg i fas 2 (nytt lager, omkoppling, deploy) och fas 5.
- Om Jakob laddar upp själv i Admin eller låter en agent göra det med recepten (fas 3).
- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`.
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- RunPod: active workers (min) = 0 på endpointen.
- `.env.local`: byt `RUNWAY_API_KEY_DESKTOP` till `RUNWAY_API_KEY`.
- Kvar från #918: `--strict` i hooken, etiketten och ärendet "Kretsloppsrapport", och om `paket` ska få förbehåll i ordlistan.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Ren produktion | [REN-PRODUKTION](plans/REN-PRODUKTION.md): fas 1 klar utom 1.5 (efter 0.2). Fas 2 (nystart): PR:er pågår för 2.2, rollfilerna för `scoutgaming_main` (`jakob/claude-roller-scoutgaming-main-1104`), och för spegelverktyget för Blob som förbereder 2.1 (`jakob/claude-blob-backup-1104`); 2.1 och 2.3 väntar på Jakobs ja. Därefter fas 3 (uppladdning och videon till John), fas 4 (UI/UX och ord), fas 5 (säkerhet och avveckling). Kvitton i `<återställningsmappen>/<datum>/ren-produktion/`. |
| Blob i Atlas (steg 0.2) | PR öppnas från `jakob/claude-atlas-blob-1104`: alla Blob-lager i teamet med storlek, koppling och innehåll per roll i miljökontrollen och Atlas. Efter merge körs steg 1.5. |
| Dealerflöde | Efter fas 3: lobbymedia (v47, #932) för Kevin V3 och mannen i blått med skriptet `dealerflode-lobby.mjs` (återställningsmappen `2026-11-04/dealerflode-1104`, sökvägen `WT` i skripten pekar på en borttagen worktree och ska vara huvudcheckouten), provspelsyta (grön bakgrund), mobilgeometri med låsta fältnamn (`seat {x,y}`, `bet`, `marker`/`betBox`), bord/stol-V3 med loungen/Palma. Spelborden publiceras nya i fas 3, så ompubliceringen efter klippmätningen (#928) faller bort. |
| UI/UX | PR 8 (raderingsmodell efter Q7), 3 (Miljö/Material V3 först, V2 under "Äldre", en editoringång), 4a (Admin-knappar mot #931:s API), 4c (egen biljettnyckel, server och env); se [planen](plans/UI-UX.md#4-pr-ordning). Webbens Om oss har kvar egna hårdkodade färger och är mörk även i ljust läge. |
| Ord | Tvätt i tre lager enligt planens steg 4.3: dokumenten (mekanisk PR), Admin-UI (PR 3 och följande), kodens identifierare bara när modulen ändå rörs. |
| Mappstruktur | Studios interna assistentkluster finns i `apps/studio/lib/assistant/`; publik guide och OpenClaw-admin är separata ingångar. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. Fortsatt funktionsgranskning av Admins `lib`, `components`, `services/game` och `tools` återstår; följ verkliga konsumenter. |
| Kod, release och lås | Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Referensgrinden får inte kringgås. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Motorn byggs utan Astrid-gateway och talet resolveras ur `services/game/speech` (#919, #922). Bevara betreglage, serverauktoritet och aktiv outbox/återleverans; övriga lagerflyttar är förslag. |
| Tal och Jakob-2 | **Pausat enligt Jakob.** Ingen GPU-, bank- eller talaktivering ingår. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md); konton och endpointägarskap verifieras före byte. |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Den granskade raderingen stoppades kontrollerat den 2 november: 53 objekt raderade och kvitterade, 446 väntar med beständiga spärrar. **Återkör aldrig initialapply**, och kör inte de väntande raderingarna. Nystarten ersätter fortsättningen: gamla `croupier_game` och `croupier-media-private` rörs inte förrän planens fas 5. Den okända Dragan-reservationen och dess 50 referenser bevaras. Se [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Materialersättning | Materialbyte, standardpekare, scen- och dealeravveckling är levererade; dealeravvecklingen kräver uttrycklig ersättare för berörda spelbord. Kontrollera aktuell motorrelease före skrivning. |
| Dragan-test | Testspelbordet är suspenderat och arkiverat. Öppna det inte. Även arkiverade spelbord kan hålla en äldre versionsrevision för återställning. Gäller tills `croupier_game` inte längre är produktionens databas (planens steg 2.5). |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag finns i återställningsmappen (`2026-11-03/.cache/agent-tva-openclaw`, på Jakobs bärbara). **Till Kevin-agenten:** Forge-prislistan i `apps/studio/lib/dealers/dealer-forge-catalog.mjs` behöver uppdateras enligt #931:s PR-text (Runway läst 2026-11-04): `gen4_image_turbo` 2 credits per bild finns som billigare stillbild, `gen4.5` 12/s om Forge ska erbjuda den, `avatar_videos` kostar `max(2, ceil(s/3))` plus `ceil(tecken/50)` vid textmanus i stället för sessionspriset, och `PRICE_CHECKED` blir `'2026-11-04'`. Övriga modeller är oförändrade. |
| Miljöer | Tre miljöer enligt [MILJOER](plans/MILJOER.md) är parkerade; promoteringskedjan ligger bakom policyflaggan `promotionChain` (av). Inga plattformsnycklar läggs som repository secrets ([AGENTS](../AGENTS.md#molnverktyg)). |
| Databasbehörighet | Rollfiler, verifiering och prov finns ([DATABASE-ROLES](operations/DATABASE-ROLES.md)) för `croupier_game` och `croupier_staging`; `scoutgaming_main` läggs till i planens steg 2.2 (PR), rollerna skapas i 2.3 och CI:s secret byts i 2.5. |
| Säkerhet och repo | GitGuardian-incident 39534753 avfärdades som falsk träff 2026-11-04. Noll öppna incidenter bevisar inte historisk täckning (skanningen stod som `too_large`); läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` finns som worktrees på Jakobs bärbara (`dev/worktrees/scoutgaming/`); loungen har ocommittade ändringar i studiofiler, sparade som diff i räddningen 2026-11-04. Jakob avgör om de och `fable-organisation-1031` ska behållas; merga inte en gammal prototypbranch som hel produkt. |

## Uppföljningar (låga)

- #924: blackjack-README och provnamnet ska nämna att `pause`/`wait` godtas för lämnande spelare.
- #913, när kedjan slås på: isolation mot preview räknar mains hotfix-commits som dev-historik; `push-github-work` skapar kedjebranch via SHA, vilket pre-push vägrar.
- v45: gest utan språk under Övriga filer, kvittot tagning→gest på två rader, förladdning av alla gester, intaget kontrollerar inte talfack. `native_material_source_fit_mismatch` är död kod.
- `select` (`presentationInput`) godtar bara `^[a-z]{2,40}$`, så repetitionspanelens `chatter1`/`chatter2` avvisas.
- CI-flake: `test/operators/public-lobby.mjs` hänger ibland cirka 760 s i browser-legget; testets timeout utlöses inte.
- Lobbymedia: biblioteket kan nå taket 128, materialborttagningen räknar inte `dealers[].lobby`, skapningen låser klippkartan i upp till cirka 110 s, och Admin-rutten kontrollerar inte måtten.
- #922: kvarlevorna `CROUPIER_CLOUD_LAYOUT` och `CROUPIER_VERCEL_FRONTEND_ORIGIN`.
- `check-test-locks` läser bara hooken som svitregister; prov som bara körs via `package.json` skannas inte.
- #934 lämnade: `room-game-publication.mjs` (Publicera utan nyinfångning) nekar fortfarande med 422 efter en ommätt passning; **Publicera spelbordet** fångar om och fungerar.

## Aktiva gränser

- VIDEO är ett helt separat uppdrag och får inte mergas. Tal och GPU är fortsatt pausade.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native-, partner- och Provspelsadaptrar har aktiva konsumenter. `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
