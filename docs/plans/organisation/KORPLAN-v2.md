# Körplan: återstående arbete

Uppdaterad 2 november 2026 mot kodläget i main; aktuell deploy verifieras separat.
Kvarvarande uppdrag och beslut samlas här. Migreringen och organisationsvågorna
R1–R5, S1–S6 och förenklingsvåg 2 är avslutade inom sina omfattningar;
Git och PR:er bär de avslutade leveransernas historik.
**Talet är pausat enligt Jakob.**

## Utgångsläge och mandat

- Kanonisk checkout är huvudcheckouten på den aktuella datorn ([Ny dator](../../../START-HERE.md#ny-dator)); aktuell tilldelning avgör skrivare och samordnare. Tidigare agentuppdrag ger inget nytt skrivansvar.
- Jakobs fullmandat för nödvändiga merges och kontrollerade releaser består. Ägar-, head-, CI- och verifieringskraven i [AGENTS](../../../AGENTS.md) gäller. Äldre frågespärrar och städpauser är ersatta; egna verifierat mergade resurser städas enligt samma regler. Andras arbete, osäkra resurser och RunPod-endpoints rörs inte av dokument- eller kodstädningen.
- Inga produktmappar eller gamla implementationer är frysta. Bevara serverauktoritet, atomiska pengar, behörighet, bolags-/rumsisolering och aktiva publicerade mediereferenser. Data-/historikradering, repo-byte och betald drift följer sina konkreta uppdrag och återställningsunderlag.
- [F11-driftkvittot](F11-DRIFTKVITTO.md) styrker att kompatibla Render-releaser saknar den tidigare generella tomt-bord-spärren. Flaggbyte, publicering och övrig acceptans följer sina egna kriterier; driftprovet bevisar inte generell last, real-money eller ljud-/bildacceptans.

## Återstående områden och tydliga gränser

| Område | Kvar / beslut | Verifiering för ändringen |
| --- | --- | --- |
| Legacy/Astrid | Register- och katalogdata är frikopplade. Kontrollerat stopp efter 53 raderade Blobobjekt; 446 väntar med beständiga spärrar. Inga osäkra provideranrop observerades vid stoppet. | Återkör inte initialapply. Granskad recovery/replan/resume ska binda aktuell revision, tidigare kvittenser, återgångsunderlag och färsk driftkontroll. Optimera nätverksrundor utan att försvaga konsumentkontroll eller lås. Återöppna inte avvecklade register utan konkret runtimefel. |
| Spelkärna och tjänstelager | Avgränsad konsumentstyrd städning runt blackjackpresentation pågår. Övriga lagerflyttar är förslag. | Verifiera aktiv outbox/återleverans; bevara betreglage, serverauktoritet och atomiska pengar. |
| Material och Admin | Avgränsat blackjackmaterialbyte och atomisk bolagstilldelning är levererade. PAOW-standardpekaren är satt och läsverifierad i produktion, med oförändrade publicerade versioner, heads, konfigurationer och låsta rumspekare. Byte till standardbord eller standardbakgrund är mergat med grön CI; driftkontroll återstår. Dealer-/scenbyte och automatisk raderingsfallback ingår inte. Sammanhållet ersätt-och-radera över flera beroende objekt återstår. | Scope, CAS, samtidighet, grannrummets utkast och låsta paketversioner ska hålla. Återställning får inte öppna spelbord eller aktivera tal. |
| Bakgrunds-/bordslager | Tre produktionslagers papperskorgsposter är verifierat borttagna. Kvarvarande previewlager hålls av publicerade versioner; referensgrinden får inte kringgås. | PlanHash och projektrevision binder granskningen. Pending-tombstone sparas före Blob-anrop; delade scope-/writer-/objektlås och tombstonekontroll stänger skrivvägarna. Behörighet och referenser återvalideras före deleted. Se [kodkedjan i Atlas](../../../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Bolag, native och partner | Nyckel-/spelarbindning och kravhöjning återstår enligt avsnittet nedan. Extern partnerwallet är inte real-money-accepterad. | Prova faktisk behörighet, samtidighet och pengar för berörd ingång. Aktiva adaptrar är inte legacy på grund av sitt namn. |
| Lounge och vyer | Produktutveckling väljs mot aktuell main; opublicerade prototyputkast är andras arbetsmaterial. | Avgränsa ändringen och dess prov; en gammal prototypbranch är inget implementationsmandat. |
| Tal | I drift för tre dealers; läget och det som återstår står i [NEXT-AGENT](../../NEXT-AGENT.md) och [TAL-KALLOR](../../media/TAL-KALLOR.md). Avvecklingen av oanvända talreservationer är ofärdig. Talberoende öppning/avräkning har konservativ reservtid. | Aktualitet, mute/distribution, bank/worker och ljud-/bildrutebundna medier prövas inom taluppdraget. |
| Säkerhet och repo | Färsk säkerhetsstatus krävs före push/merge. GitGuardians historiska `too_large` ger ofullständig täckning. | Ny bred scan, synlighetsändring eller repo-byte har separat scope; de beställda [incidentunderlagen](../../incidents/2026-10-31-repository-history.md) finns kvar. |

Ett tidigare rapportfynd är en hypotes, ingen automatisk arbetsorder. Three-kärnan,
Provspel/gästpreview, aktiva register och importkällor har följts till konsumenter;
`lab_sessions` har en producent. Dessa avslutade bedömningar öppnar ingen ny
migrationsvåg. Hela produkten har inget uppmätt totalprocenttal.

Atlas har en kod- och CI-verifierad skrivskyddad scoped medieexport, körd mot
avgränsade produktions- och previewurval. Kartan visar daterade lagrade referenser;
suspenderade bolag och spelbord utan konfiguration är uteslutna. Faktisk uppspelning
och full innehållsacceptans återstår.
Se [Atlas-guiden](../../../tools/system-map/README.md).

## Bolagsbindning: kvarvarande leverans

Det varaktiga kontraktet finns i [Partner-API-guiden](../../games/partner-api.md#company-binding).
Kodbasen har fortfarande `deploymentOptional` för game-012 och game-014.
Admins `player-administration.mjs` och partner-API:ts skapväg skriver ännu inte
spelarens `operator_id`; `async-player-auth.mjs` har toleranta läsningar.
Detta är kodrestarbete, inte en ny databas- eller driftkontroll.

1. Läs aktuell game-ledger och readiness per miljö. `prepare-api-key-operator.mjs` och `prepare-player-operator.mjs` renderar SQL offline. 012:s preflight kräver tom nyckeltabell; radera inte aktiva nycklar för att få kontrollen grön. DDL följer mandat och [återställningsguiden](../../operations/ENVIRONMENT-RESTORATION.md).
2. När readiness tillåter: gör 012 obligatorisk, neka obundna nycklar/launch-token och avveckla förbrukade toleranta läsvägar. Följ `keys.list/create` och `allowLegacyPartnerSessions`. Bevara felkoder, rotation/återkallelse, låsordning och återvalidering vid samtidiga kommandon.
3. Bind spelaren till validerat aktivt bolag i varje skapväg: Admin, partner, registrering, personal-/Craig-koppling, `/api/player` och förhandsvisning. Partnerns spelarvy ska filtreras på sessionens bolag. Samma identitet behövs vid sida, socket, kommando, roulette och partner-API; saldo och transaktioner består.
4. Besluta verifierat reservbolag, globalt eller bolagsunikt inloggningsnamn och vilka vägar utan bolagskontext som ska stängas eller kräva bolag. Besluta även om spelarens bolag får ändras. `player_accounts.email` är global primärnyckel i dagens kontrakt. 014:s backfillförslag använder nyckelns bolag, senaste bolagsbundna bord och ett uttryckligt reservbolag; senaste bord är en heuristik, inte auktoritet. Visa aktuell NULL-fördelning före skrivning.
5. Leverera fungerande skapvägar före återstående migrering och kravhöjning: tolerant kod → godkänd migrering → obligatoriskt krav. `game-015` var ett planerat namn, ingen levererad migrering i denna bas. Ta bort toleranta grenar först efter readiness.
6. Prova isolerat en bunden partners hand med atomiska plånboksrader och nativebolagsisolering. Fel bolag, okänt spelbord, förfalskad claim, rotation och återkallelse ska nekas utan sessionsläcka, även vid återanslutning/samtidiga kommandon. Återpröva den gamla #538-rapportens skillnad mellan främmande och okänt spelbord mot dagens kod.

Befintliga relevanta prov: `test/storage/api-key-operator-migration.mjs`,
`test/access/studio-admin-accounts.mjs`, `test/access/partner-launch-route.mjs`,
`test/rooms/shared-room-access.mjs` och `test/rooms/shared-command-auth.mjs`.

## Data och medieavveckling

Följande avgränsning från Jakobs beslut 28 oktober består; en gammal inventering
är ingen aktuell kandidatlista:

- Behåll Johns Bet (`johns-bet`), `room-76640ca1-b619-7948-596e-3d102202b7d0`, Paow, spelbordets använda publicerade versioner, konfigurationer och media samt de konton Jakob använder. Äldre publiceringar 1–11 och 53 klipp begränsar inte senare giltiga revisioner.
- Skilj Dragans aktuella avvecklingsinventering från talkedjans referensbehov. Följ dealeridentitet, talbank, bindningar och låsta publicerade versioner per objekt före åtgärd. Genererade Paow-svar och användbara talreferenser får inte försvinna som bieffekt; tal/GPU är fortsatt pausat. Inventeringen är inte bevis på genomförd radering.
- Astrids register- och katalogdata är frikopplade. Av den granskade listans **499 objekt / 261 884 417 byte** är **53 objekt / 32 082 050 byte raderade**; **446 objekt / 229 802 367 byte väntar** enligt stoppverifieringen den 2 november. Listan omfattar 498 runtime-/source-/stagingobjekt och `speech-media.json` på 623 byte. Beständiga pending-/deleted-markeringar och journalen ska bevaras. Namnen `retained`/`legacy` är inget bevarandebeslut; uppladdningar, lobby-/webbregister och aktiva arbetsresurser bevaras.
- Körningen stoppades genom återkallat review före nästa provideranrop. Alla 53 påbörjade anrop är kvitterade, ingen osäker providerterminalitet observerades och databasanslutningen stängdes. **Återkör aldrig initialapply.** Nästa körning kräver separat granskad recovery/replan/resume, färsk konsument-/revisionskontroll och kontroll av tidigare kvittenser. Valda återgångsbytes är fullhashade; återställningsverktygets kod- och backupvägar måste fungera från aktuell plats.
- Opt-in-runnern är provad med verklig PostgreSQL; valfri migrering 021 hanteras. Den tidigare direktplanen fann noll kandidatkonsumenter. Den okända Dragan-reservationen, bankarkivet (594 432 000 byte) och dess 50 referenser bevaras utan överlapp mot kandidaterna. Initialkörningens operativa Render-bedömning byggde på observerad gateway-drain/closed, parentprocessens 80-sekunders force-stop-budget och aktuella instanser, med uttryckliga antaganden om normal signal-/processhantering; explicit child-/containerterminalsignal saknades. Vercels trösklar och intervallet på 1 800 sekunder var verifierade. Kontrollera aktuell drift före återupptagning. Ingen schemaändring 024 eller sessionsstängning har gjorts; grinden gäller denna raderingsplan, inte all speluppspelning. [Lagringsguiden](../../storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt) bär kontraktet; aktiva privata driftkvitton finns hos uppdragsägaren.
- Fyra webbmediers Gitkopior är borttagna efter godkända GET/hash/HEAD/conditional i båda miljöerna. De elva lobby-/Adminmediernas Gitkopior och roulettebildens PNG/fallback är också borttagna i main. Deras aktiva läskontrakt finns i lagringsguiden; de tidigare Gitcleanupstegen är förbrukade.
- NordicBet har aktiva roulette-, wallet- och replaykonsumenter och ska inte behandlas som förbrukat utifrån en gammal inventering. Kvarvarande previewlager hålls av publicerade versioner; följ och ersätt aktiva beroenden före radering, utan att kringgå livscykelgrindarna.
- Dragan-testrummet är suspenderat och arkiverat, med publicering 18 → 19; öppna det inte. Övriga bolag har legitima ledger-, spelar- och historikberoenden som ska bevaras. Övriga spelbord, papperskorgsposter och oanvända medier är kandidater först efter aktuell konsumentinventering. Beslutet är inget generellt mandat att radera allt utom Johns Bet. Spelare, saldon, transaktioner och användbara taldata omfattas inte av vanlig mediestädning; ändra inga talflaggor som del av städningen.

Ordningen och de konkreta referenserna finns i [lagringsguiden](../../storage/BLOB-NEON.md#avveckling-av-produktdata-och-original).
En ny destruktiv åtgärd behöver avgränsad lista, frysta revisioner och verifierbart
återgångsunderlag i rätt miljö; ett daterat restoreprov räcker inte för nya data.
Återgång får inte automatiskt öppna spelbord eller slå på tal.

## Överlämning

Ändra berört restarbete här och sakguiden när kontraktet ändras. [NEXT-AGENT](../../NEXT-AGENT.md)
bär aktuell överlämning; PR:en bär ändringens granskning och kod-/CI-bevis.
Ange full SHA och verklig verifiering. Skilj kod, deploy och produktacceptans.
Daterade etappkvitton och beslut finns i Git; F11 behåller sitt
separata bevis eftersom ett aktuellt releasebeslut använder det.
