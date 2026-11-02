# Nästa agent

Aktuellt restarbete, uppdaterat 2 november 2026.
Kanonisk checkout: `C:/Users/jakob/dev/scoutgaming`. Börja i [START-HERE](../START-HERE.md)
och [AGENTS](../AGENTS.md); kontrollera färsk branch, HEAD och uppdragsägare.
En daterad uppgift här är inte aktuell molnacceptans.

## Verkligt restarbete

| Område | Kvar och nästa underlag |
| --- | --- |
| Mappstruktur | Studios interna assistentkluster finns i `apps/studio/lib/assistant/`; publik guide och OpenClaw-admin är separata ingångar. Bolagets livscykelnyckel hör till `packages/operators/contracts/`. Fortsatt funktionsgranskning av Admins `lib`, `components`, `services/game` och `tools` återstår; följ verkliga konsumenter. Atlas utvecklar rekursiv dokumentkälltäckning, riktade guidelänkar och åtskilda kod-, paket- och medieversionsvyer. Gröna ankare är inte full innehållsacceptans. Grundarbetsbedömningen är ingen uppmätt produktacceptans. |
| Kod, release och lås | Tre produktionslagers papperskorgsposter är verifierat borttagna. Kvarvarande previewlager hålls av publicerade paket; referensgrinden får inte kringgås. Ny radering följer granskad plan/revision → låst pending-tombstone → exakt Blob-objekt → återvaliderad deleted-markering. Kontrollera aktuell release och konsumentväg; en passerad radering ger inget generellt klartecken. Se [Atlas](../tools/system-map/README.md#aktuella-läsarvägar-och-livscykellås). |
| Spelkärna och tjänstelager | Avgränsad konsumentstyrd städning runt blackjackpresentation pågår; verifiera aktiv outbox/återleverans och bevara betreglage och serverauktoritet. Övriga lagerflyttar är förslag. |
| Tal och Jakob-2 | **Pausat enligt Jakob.** Avvecklingen av oanvända talreservationer är fortfarande ofärdig. Ingen GPU-, bank- eller talaktivering ingår. Egen verifierad GPU-bank, genererad läppsynk och full distribution/`assertCurrent` för delat bord återstår; faktisk RunPod-användning/GPU-runtime saknar ny acceptans. `/studio-preview` har AI/tal av. Se [TALKEDJA](plans/TALKEDJA.md) och [RunPod-underlaget](media/TALKEDJA-RUNPOD.md); konton och endpointägarskap måste verifieras före byte. |
| Bolagsbindning | Game-012/014 och samtliga skap-/startvägar är ännu inte fullt kravhöjda. [Körplanen](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) bär ordning och beslut; [Partner-API](games/partner-api.md#company-binding) bär kontraktet. Extern partnerwallet saknar real-money-acceptans. |
| Data och media | Astrids register- och katalogdata är frikopplade; 499 exakta Blobobjekt återstår. Opt-in-runnern finns, men ofullständig proveniens för en äldre reserverad Dragan-talbegäran stoppar fortsatt radering. Ingen pending-/deleted-skrivning eller providerdelete har gjorts för objekten. Separat cutover/drain krävs före fysisk radering; detta är ingen allmän spärr för speluppspelning. Se [körplanen](plans/organisation/KORPLAN-v2.md#data-och-medieavveckling) och [lagringsguiden](storage/BLOB-NEON.md#beständiga-spärrar-för-katalogobjekt). |
| Mediaflytt | Fyra webbmediers Gitkopior är borttagna och deras verkliga GET/hash/HEAD/conditional är godkända i båda miljöerna. Elva lobby-/Adminmedier är Blobregistrerade i båda miljöerna och HTTP-verifierade; slutför och driftverifiera Gitcleanupen. Roulettebilden är registrerad men den senaste transportändringen måste liveverifieras före sista PNG-cleanupen. |
| Materialersättning | Avgränsat materialbyte för ett blackjackbord och atomisk bolagstilldelning är levererade. Ett sammanhållet ersätt-och-radera-flöde över flera beroende objekt återstår. Låsta rums paketrevisioner behövs tills referenserna ersatts atomiskt. |
| Dragan-test | Rummet ingår i avvecklingsinventeringen och saknar publicerad spelkonfiguration (`room_config_missing`). Öppna det inte med en gissad standardkonfiguration. Även arkiverade rum kan hålla en äldre paketrevision för återställning. |
| OpenClaw/Slack | `files:read` och ominstallation är godkända men inte utförda; tidigare browseranslutning blockerade arbetet. Koppling till samtliga spelares namn/utbetalningar är inte verifierad. Privat underlag: `.cache/agent-tva-openclaw/REPORT.md`. |
| Säkerhet och repo | Noll öppna GitGuardian-incidenter vid föregående läsning bevisar inte historisk täckning: skanningen stod som `too_large`. Läs färsk status före push/merge. [Historikmätning](incidents/2026-10-31-repository-history.md) och [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) är separat beslutsunderlag; inget repo-byte är genomfört. |
| Databasbehörighet | Ett äldre fynd om skrivrättigheter för `READONLY_USE` behöver återkontrolleras i ett separat behörighetsuppdrag. Det är inte verifierad aktuell rollstatus; inga nycklar eller rättigheter har ändrats av dokumentarbetet. |
| Lounge/prototyper | `local-test/bordmall` och `local-test/lounge` under `C:/Users/jakob/dev/worktrees/scoutgaming/` är bevarade. Loungen hade ocommittade Admin-ändringar vid överlämningen. Kontrollera aktuell ägare/status och uppdragets README före återanvändning; merga inte en gammal prototypbranch som hel produkt. |

## Aktiva gränser

- VIDEO är ett helt separat uppdrag och får inte mergas. Tal och GPU är fortsatt pausade.
- [F11-kvittot](plans/organisation/F11-DRIFTKVITTO.md) verifierar överlapp och återanslutning på `e8d0b935`. Kompatibla releaser har ingen generell F11-spärr; flaggbyte och publicering följer egna tomt-bord-villkor. Det är inte generell last-, real-money- eller AV-acceptans.
- Native-, partner- och Provspelsadaptrar har aktiva konsumenter. `game-013` är separat schemaefterregistrering, inte bevis på saknade pengaposter. Se [spelbackendens gräns](../services/game/README.md#vad-som-får-ändras).
- Sakguider finns i [dokumentindexet](README.md), testgrupper i [testguiden](../test/README.md) och kod-/provrelationer i [Atlas-guiden](../tools/system-map/README.md). Aktuell körordning finns i [körplanen](plans/organisation/KORPLAN-v2.md).
- Uppdatera bara aktuellt restarbete och nästa steg här. Avslutade leveranser, fulla SHA:n och kod-/CI-bevis hör till PR/Git; behåll särskilda driftbevis endast medan ett aktivt beslut behöver dem.
