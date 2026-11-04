# Nästa agent

Aktuellt restarbete, uppdaterat 4 november 2026.
Kanonisk checkout: `C:/Users/jakob/dev/scoutgaming`. Börja i [START-HERE](../START-HERE.md)
och [AGENTS](../AGENTS.md); kontrollera färsk branch, HEAD och uppdragsägare.
En daterad uppgift här är inte aktuell molnacceptans.

## Läget

- 28 PR:er mergades 2026-11-03/04. Repo-sanering och regler: #904 #906 #907 #910 #911. Miljöplan, kedja och verktyg: #909 #913 #916 #917 #918 #922 #925 #929. DB-roller: #915. Spelmotor utan Astrid-gateway: #919. Dealerflöde v44–v47: #908 #912 #920 #923 #928 #932. UI/UX: #914 #921 #924 #926 #927 #930 #931.
- Produktionsmotorn (Render `croupier-v3`) kör `439e8d64a`; main är `720daf8d7`, och skillnaden är bara verktyg och dokument (ingen deploy behövs för den). `preview` följer main på `439e8d64a`.
- Ordlistan [TERMINOLOGI](TERMINOLOGI.md) vinner vid ordval. [Designguiden](design/README.md) är UI-reglernas enda hem. [UI/UX-planen](plans/UI-UX.md) bär bara PR 3, 4a, 4c och 8 samt Q7 och Q8.
- Kretslopp: `node tools/check-all.mjs` ger en rapport (första körningen 835 varningar: 700 gamla ord, 127 datalås, 7 designregler, 1 miljö). `node tools/check-environments.mjs` är den läsande miljökontrollen; Vercel-, Blob- och ledger-delarna hoppas över utan lokala nycklar. Atlas har vyerna Kretslopp och Miljöer ([Atlas-guiden](../tools/system-map/README.md#kretslopp)). `node tools/clean-worktrees.mjs` rapporterar; `--apply` städar bara bevisat avslutat.

## Väntar på Jakob

- GitHub-miljön `kretslopp-moln` enligt [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md#miljökontroll): required reviewer Jakob, admin-bypass av, enda secret `VERCEL_TOKEN`. Därefter en första manuell körning av Environment check på `main`.
- Neon-rollstegen i preview enligt [DATABASE-ROLES](operations/DATABASE-ROLES.md#stegplan), sedan produktion. Därefter readiness-secrets till läsrollerna; till dess varnar `migration-ledger`.
- Q7, raderingsmodellen: två delbeslut i [UI/UX-planen](plans/UI-UX.md#5-beslut).
- Lobbymedias livscykel: gamla lobbybilder arkiveras i dag direkt vid omskapning, så publicerade spelbord visar namnet till nästa publicering. Alternativet är att de ligger kvar tills de nya publicerats.
- Kling-loopprovet (0,45 USD) körs av Jakob själv; `CROUPIER_AI_MOTION_MODEL` krävs när bakgrundsloopen slås på.
- RunPod: active workers (min) = 0 på endpointen.
- `.env.local`: byt `RUNWAY_API_KEY_DESKTOP` till `RUNWAY_API_KEY`.
- Kvar från #918: `--strict` i hooken, etiketten och ärendet "Kretsloppsrapport", och om `paket` ska få förbehåll i ordlistan.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Dealerflöde | Nästa är preview-körningen av lobbymedia (v47, #932) för Kevin V3 och mannen i blått med skriptet `dealerflode-lobby.mjs` i återställningsmappen (`2026-11-04/dealerflode-1104`), när preview-motorn kör `439e8d64a`; kvitton och PR-kommentar. Därefter provspelsyta (grön bakgrund), mobilgeometri med låsta fältnamn (`seat {x,y}`, `bet`, `marker`/`betBox`), bord/stol-V3 med loungen/Palma, och fas 1-luckor. Spelborden är inte ompublicerade efter klippmätningen (#928), så passningarna gäller i spel först efter ompublicering. Kevins rumsbakgrund i preview behöver Jakobs nätverkslogg från spelvyn om den saknas. |
| UI/UX | PR 3 (Miljö/Material V3 först, V2 under "Äldre", en editoringång), 4a (Admin-knappar mot #931:s API), 4c (egen biljettnyckel, server och env) och 8 (raderingsmodell efter Q7); se [planen](plans/UI-UX.md#4-pr-ordning). Ljust läge för webbens hårdkodade färger blir en egen liten PR. |
| Mappstruktur | Studios interna assistentkluster finns i `apps/studio/lib/assistant/`; publik guide och OpenClaw-admin är separata ingångar. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. Fortsatt funktionsgranskning av Admins `lib`, `components`, `services/game` och `tools` återstår; följ verkliga konsumenter. Atlas medieexport är kod- och CI-verifierad; faktisk uppspelning och full innehållsacceptans återstår. |
| Kod, release och lås | Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Kvarvarande previewlager hålls av publicerade versioner; referensgrinden får inte kringgås. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Motorn byggs utan Astrid-gateway och talet resolveras ur `services/game/speech` (#919, #922). Bevara betreglage, serverauktoritet och aktiv outbox/återleverans; övriga lagerflyttar är förslag. |
| Tal och Jakob-2 | **Pausat enligt Jakob.** Ingen GPU-, bank- eller talaktivering ingår. Egen verifierad GPU-bank, genererad läppsynk och full distribution/`assertCurrent` för delat bord återstår. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md); konton och endpointägarskap verifieras före byte. |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Den granskade raderingen stoppades kontrollerat den 2 november: 53 objekt raderade och kvitterade, 446 väntar med beständiga spärrar. Återkör aldrig initialapply. Nästa steg är granskad recovery/replan/resume med färsk revision, driftkontroll och verifierat återgångsunderlag. Den okända Dragan-reservationen och dess 50 referenser bevaras. Se [körplanen](plans/organisation/KORPLAN-v2.md#data-och-medieavveckling) och [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Materialersättning | Materialbyte, standardpekare, scen- och dealeravveckling är levererade; dealeravvecklingen kräver uttrycklig ersättare för berörda spelbord. Kontrollera aktuell motorrelease före skrivning. Ingen automatisk Blob-radering ingår. Verkliga spelpins och aktuella återställningskällor är fortsatt beroenden. |
| Dragan-test | Testspelbordet är suspenderat och arkiverat. Öppna det inte. Även arkiverade spelbord kan hålla en äldre versionsrevision för återställning. |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag finns i återställningsmappen (`2026-11-03/.cache/agent-tva-openclaw`). **Till Kevin-agenten:** Forge-prislistan i `apps/studio/lib/dealers/dealer-forge-catalog.mjs` behöver uppdateras enligt #931:s PR-text (Runway läst 2026-11-04): `gen4_image_turbo` 2 credits per bild finns som billigare stillbild, `gen4.5` 12/s om Forge ska erbjuda den, `avatar_videos` kostar `max(2, ceil(s/3))` plus `ceil(tecken/50)` vid textmanus i stället för sessionspriset, och `PRICE_CHECKED` blir `'2026-11-04'`. Övriga modeller är oförändrade. |
| Miljöer | Tre miljöer (`main`, `preview`, `dev`) enligt [miljöplanen](plans/MILJOER.md). Promoteringskedjan finns bakom policyflaggan `promotionChain` (av). Inga plattformsnycklar läggs som repository secrets; regeln står i [AGENTS](../AGENTS.md#molnverktyg). |
| Databasbehörighet | Rollfiler, verifiering och prov finns ([DATABASE-ROLES](operations/DATABASE-ROLES.md)); stegen körs av Jakob. Till dess ansluter produktionens runtime och CI som ägar-/approllen. `READONLY_USE` kontrolleras med fråga 3 i `verify.sql`. |
| Säkerhet och repo | GitGuardian-incident 39534753 avfärdades som falsk träff 2026-11-04. Noll öppna incidenter bevisar inte historisk täckning (skanningen stod som `too_large`); läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` under `C:/Users/jakob/dev/worktrees/scoutgaming/` är bevarade; Jakob avgör om de och `fable-organisation-1031` ska behållas. Kontrollera ägare, status och uppdragets README före återanvändning; merga inte en gammal prototypbranch som hel produkt. |

## Uppföljningar (låga)

- #924: blackjack-README och provnamnet ska nämna att `pause`/`wait` godtas för lämnande spelare.
- #913, när kedjan slås på: isolation mot preview räknar mains hotfix-commits som dev-historik; `push-github-work` skapar kedjebranch via SHA, vilket pre-push vägrar.
- v45: gest utan språk under Övriga filer, kvittot tagning→gest på två rader, förladdning av alla gester, intaget kontrollerar inte talfack. `native_material_source_fit_mismatch` är död kod.
- `select` (`presentationInput`) godtar bara `^[a-z]{2,40}$`, så repetitionspanelens `chatter1`/`chatter2` avvisas.
- CI-flake: `test/operators/public-lobby.mjs` hänger ibland cirka 760 s i browser-legget; testets timeout utlöses inte.
- Lobbymedia: biblioteket kan nå taket 128, materialborttagningen räknar inte `dealers[].lobby`, skapningen låser klippkartan i upp till cirka 110 s, och Admin-rutten kontrollerar inte måtten.
- #922: kvarlevorna `CROUPIER_CLOUD_LAYOUT` och `CROUPIER_VERCEL_FRONTEND_ORIGIN`.
- `check-test-locks` läser bara hooken som svitregister; prov som bara körs via `package.json` skannas inte.

## Aktiva gränser

- VIDEO är ett helt separat uppdrag och får inte mergas. Tal och GPU är fortsatt pausade.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native-, partner- och Provspelsadaptrar har aktiva konsumenter. `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Kretsloppet står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
