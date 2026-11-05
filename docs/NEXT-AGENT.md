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
- `main` efter #937–#944: fas 0–2 i planen är klara. Sedan omkopplingen 2026-11-05 kör produktionen
  tom och ren på databasen `scoutgaming_main` och lagret `scoutgaming-main-media`
  ([identiteter](../START-HERE.md#identiteter)); Render `croupier-v3` kör `main`-head, läs
  `/__cloud/version` före nästa deploy. Gamla `croupier_game` och `croupier-media-private` ligger kvar
  orörda till fas 5; snapshot, spegling och kvitton finns i `<återställningsmappen>/2026-11-04/ren-produktion/`.
  **Fas 3 (uppladdning från noll) är nästa.**
- `.env.local` på stationära har `RENDER_API_KEY`, `VERCEL_TOKEN_SCOUTGAMING`, `NEON_API_KEY` och
  rollernas adresser till `scoutgaming_main` (namnen i
  [registret](operations/ENVIRONMENT-VARIABLES.md#övriga-poster-i-registret)).
- `merge-pr.mjs` kräver gh 2.100 eller nyare (`gh api --allow-escape-sequences`). Stationära har
  2.103.3 sedan 2026-11-05; kontrollera `gh --version` på bärbara.
- Branchen `preview` står på `439e8d64a` och är parkerad; previews data (Kevin V3, mannen i blått,
  bakgrunder) laddas upp igen i produktionen (fas 3).
- Ordlistan [TERMINOLOGI](TERMINOLOGI.md) vinner vid ordval; efter #942 (dokumenten) återstår 386 gamla
  ord, 241 i dokument och 145 i UI. [Designguiden](design/README.md) är UI-reglernas
  enda hem; reglerna är standard att utgå från, R3, R5 och R10 gäller alltid. [UI/UX-planen](plans/UI-UX.md)
  bär bara PR 3, 4a, 4c och 8 samt Q7 och Q8.
- Kretslopp: `node tools/check-all.mjs` ger rapporten; `node tools/check-environments.mjs` är den
  läsande miljökontrollen (Vercel-, Blob- och ledger-delarna hoppas över utan lokala nycklar;
  `.env.local` har Vercel-token under namnet `VERCEL_TOKEN_SCOUTGAMING`). Atlas har vyerna
  Kretslopp och Miljöer ([Atlas-guiden](../tools/system-map/README.md#kretslopp)).
  `node tools/clean-worktrees.mjs` rapporterar; `--apply` städar bara bevisat avslutat.

## Väntar på Jakob

- Fas 3 ([REN-PRODUKTION](plans/REN-PRODUKTION.md#fas-3-uppladdning-från-noll)): om Jakob laddar upp själv i Admin eller låter en agent göra det med recepten.
- Palma-vattenloopen nekas med 413 vid 30 KB-gränsen för utökad presentationsdata (`EXTENDED_PRESENTATION_DATA_LIMIT`, `packages/presentation/server/presentation-package.mjs:34`); vägen behöver avgöras innan Palma-vyn laddas upp i fas 3.
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats. Avgörs före lobbymedia i fas 3.
- Ja per resurs i fas 5, tidigast en vecka efter omkopplingen.
- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- RunPod: active workers (min) = 0 på endpointen.
- `.env.local`: byt `RUNWAY_API_KEY_DESKTOP` till `RUNWAY_API_KEY`.
- Kvar från #918: `--strict` i hooken, etiketten och ärendet "Kretsloppsrapport", och om `paket` ska få förbehåll i ordlistan.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Ren produktion | [REN-PRODUKTION](plans/REN-PRODUKTION.md): fas 0–2 klara 2026-11-05. Nästa är fas 3 (uppladdning från noll och videon till John), sedan fas 4 (UI/UX och ord) och fas 5 (säkerhet och avveckling). Bootstrap-variablerna `CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD` tas bort ur `croupier-v3` efter första inloggningen. Kvitton i `<återställningsmappen>/<datum>/ren-produktion/`. |
| Dealerflöde | Efter fas 3: lobbymedia (v47, #932) för Kevin V3 och mannen i blått med skriptet `dealerflode-lobby.mjs` (återställningsmappen `2026-11-04/dealerflode-1104`, sökvägen `WT` i skripten pekar på en borttagen worktree och ska vara huvudcheckouten), provspelsyta (grön bakgrund), mobilgeometri med låsta fältnamn (`seat {x,y}`, `bet`, `marker`/`betBox`), bord/stol-V3 med loungen/Palma. Spelborden publiceras nya i fas 3, så ompubliceringen efter klippmätningen (#928) faller bort. |
| UI/UX | PR 8 (raderingsmodell efter Q7), 3 (Miljö/Material V3 först, V2 under "Äldre", en editoringång), 4a (Admin-knappar mot #931:s API), 4c (egen biljettnyckel, server och env); se [planen](plans/UI-UX.md#4-pr-ordning). Webbens Om oss har kvar egna hårdkodade färger och är mörk även i ljust läge. |
| Ord | Tvätt i tre lager enligt planens steg 4.3: dokumenten är gjorda (#942); kvar är Admin-UI (PR 3 och följande) och kodens identifierare, bara när modulen ändå rörs. |
| Mappstruktur | Studios interna assistentkluster finns i `apps/studio/lib/assistant/`; publik guide och OpenClaw-admin är separata ingångar. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. Fortsatt funktionsgranskning av Admins `lib`, `components`, `services/game` och `tools` återstår; följ verkliga konsumenter. |
| Kod, release och lås | Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Referensgrinden får inte kringgås. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Motorn byggs utan Astrid-gateway och talet resolveras ur `services/game/speech` (#919, #922). Bevara betreglage, serverauktoritet och aktiv outbox/återleverans; övriga lagerflyttar är förslag. |
| Tal och Jakob-2 | **Pausat enligt Jakob.** Ingen GPU-, bank- eller talaktivering ingår. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md); konton och endpointägarskap verifieras före byte. |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Den granskade raderingen stoppades kontrollerat den 2 november: 53 objekt raderade och kvitterade, 446 väntar med beständiga spärrar. **Återkör aldrig initialapply**, och kör inte de väntande raderingarna. Nystarten ersätter fortsättningen: gamla `croupier_game` och `croupier-media-private` rörs inte förrän planens fas 5. Den okända Dragan-reservationen och dess 50 referenser bevaras. Se [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Materialersättning | Materialbyte, standardpekare, scen- och dealeravveckling är levererade; dealeravvecklingen kräver uttrycklig ersättare för berörda spelbord. Kontrollera aktuell motorrelease före skrivning. |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag finns i återställningsmappen (`2026-11-03/.cache/agent-tva-openclaw`, på Jakobs bärbara). **Till Kevin-agenten:** Forge-prislistan i `apps/studio/lib/dealers/dealer-forge-catalog.mjs` behöver uppdateras enligt #931:s PR-text (Runway läst 2026-11-04): `gen4_image_turbo` 2 credits per bild finns som billigare stillbild, `gen4.5` 12/s om Forge ska erbjuda den, `avatar_videos` kostar `max(2, ceil(s/3))` plus `ceil(tecken/50)` vid textmanus i stället för sessionspriset, och `PRICE_CHECKED` blir `'2026-11-04'`. Övriga modeller är oförändrade. |
| Miljöer | Tre miljöer enligt [MILJOER](plans/MILJOER.md) är parkerade; promoteringskedjan ligger bakom policyflaggan `promotionChain` (av). Inga plattformsnycklar läggs som repository secrets ([AGENTS](../AGENTS.md#molnverktyg)). |
| Databasbehörighet | Rollfiler, verifiering och prov finns ([DATABASE-ROLES](operations/DATABASE-ROLES.md)) för `croupier_game`, `croupier_staging` och `scoutgaming_main`. Produktionens tjänster och CI ansluter sedan 2026-11-05 som `scoutgaming_main_app` respektive `scoutgaming_main_readonly`. |
| Säkerhet och repo | GitGuardian-incident 39534753 avfärdades som falsk träff 2026-11-04. Noll öppna incidenter bevisar inte historisk täckning (skanningen stod som `too_large`); läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` finns som worktrees på Jakobs bärbara (`dev/worktrees/scoutgaming/`); loungen har ocommittade ändringar i studiofiler, sparade som diff i räddningen 2026-11-04. Jakob avgör om de och `fable-organisation-1031` ska behållas; merga inte en gammal prototypbranch som hel produkt. |

## Studio-workern

- `services/studio-worker` ([guide](../services/studio-worker/README.md)) kör Studio-jobb ur kön `croupier_studio.studio_jobs` (Studio 025, valfri) med journal och artefakter under `croupier/jobs/<id>/` och filmbanken under `croupier/bank/<bank>/`. Kvar för drift, i ordning och med Jakobs ja: 025 och rollfilerna enligt [rollguiden](operations/DATABASE-ROLES.md#studio-workerns-roll), Render-tjänsten `scoutgaming-studio-worker` (huvudagenten via API, Starter räcker för kö och plan), sedan ett eko-jobb som rökprov. Snabbläget kör bara `plan` och `status` i dagens image; README:ns kravtabell är resten (Dealer Factory, Python-moduler, videostudions lib, material och banken i Blob, disk). `/skapa/snabb` och en jobblista i Admin är egna PR:er.

## Uppföljningar (låga)

- Motorkärnan: [MOTORKARNA](plans/MOTORKARNA.md) (2026-11-05) föreslår liten, certifierbar kärna i `croupier-v3`, radering av död kod efter #964 och utflytt av tal, Admin-jobb och spelvy; nio öppna beslut för Jakob.

- #913, när kedjan slås på: isolation mot preview räknar mains hotfix-commits som dev-historik; `push-github-work` skapar kedjebranch via SHA, vilket pre-push vägrar.
- v45: gest utan språk under Övriga filer, kvittot tagning→gest på två rader, förladdning av alla gester, intaget kontrollerar inte talfack. `native_material_source_fit_mismatch` är död kod.
- #941 lämnade: kontraktstexten i `packages/presentation/contracts/engine-signals.json` (`rehearsal.rule`, `select.speakRule`) har kvar mönstret `^[a-z]{2,40}$`.
- CI-flake: `test/operators/public-lobby.mjs` hänger ibland cirka 760 s i browser-legget; testets timeout utlöses inte.
- Lobbymedia: biblioteket kan nå taket 128, materialborttagningen räknar inte `dealers[].lobby`, skapningen låser klippkartan i upp till cirka 110 s, och Admin-rutten kontrollerar inte måtten.
- `CROUPIER_CLOUD_LAYOUT` ska tas bort i Render-panelen (`croupier-v3`, enligt registret även `scoutgaming-preview-engine`) nu när #941 är deployad; därefter tas posten under `panelRemovals` och raden i panelborttagningstabellen bort. `CROUPIER_VERCEL_FRONTEND_ORIGIN` har levande läsare och kräver eget beslut (#941).
- `tools/blob-mirror.mjs` efter #944:s granskning: kvittot byggs bara av körningens klara rader (misslyckade eller nykolliderande objekt kan tappas), ingen override för `receipt_would_shrink` vid ändrat lager, kapplöpning mellan käll- och skrivfel i `download`, "upp till fyra gånger" betyder fyra försök totalt, dubblerad omförsökslogik, Render-omdirigering försöks om i cirka 14 s och `mkdir` per objekt.
- `check-test-locks` läser bara hooken som svitregister; prov som bara körs via `package.json` skannas inte.
- #934 lämnade: `room-game-publication.mjs` (Publicera utan nyinfångning) nekar fortfarande med 422 efter en ommätt passning; **Publicera spelbordet** fångar om och fungerar.

## Aktiva gränser

- VIDEO är ett helt separat uppdrag och får inte mergas. Tal och GPU är fortsatt pausade.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native-, partner- och Provspelsadaptrar har aktiva konsumenter. `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
