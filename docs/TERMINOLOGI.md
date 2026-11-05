# Ordlista

Det här är repots enda ordlista. Samma sak ska heta samma sak i Admin, partnerportalen, lobbyn, dokumenten och koden. UI och dokument använder orden i kolumnen *Ord i UI*. Kod och kommentarer får behålla sina kodnamn, men förklarar dem med samma ord. Ett kodnamn byts bara tillsammans med sina konsumenter och lagrade data.

Där UI eller ett dokument ännu visar ett gammalt ord gäller ordet i den här listan.

Ytor: Admin `/admin` används av Scoutgamings personal, partnerportalen `/partner/<bolag>` av bolagets team, lobbyn `/lobby` och spelet `/game?game=…` av spelaren.

Produkten har sju begrepp för användaren: **Bolag**, **Spelbord**, **Miljö**, **Dealer**, **Material**, **Publicerad version** samt **Konto, team och spelare**. Allt annat är delar av dem eller interna begrepp.

## 1. Bolag

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Bolag | `operator`, `croupier_studio.operators` (`operator_id`, `slug`, `name`, `status`) | Spelbolaget som får innehåll och har egna spelbord, eget team och egna versioner | Spelbord, Publicerad version, Team | operator, operatör |
| Tilldelning | `assignment` i den publicerade versionens branding | Det Admin har gett bolaget att använda | Publicerad version | |
| Journal | `operator_audit_events` | Bolagets händelselogg: publicering, team, spelbordens läge och förfrågningar | Team, Spelbord | |
| Integration och API-nyckel | `croupier_auth.api_keys`, Partner-API `/api/v1/*` | Bolagets start av spelare från egen sajt | Spelare | |

## 2. Spelbord

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Spelbord | `room`: `administration.rooms[]`, `operator_packages.rooms` och `tables`; fälten `id`, `name`, `operatorId`, `presentationLaneId`, `gameLaneId`, `state`, `game` | Bolagets ingång till ett spel i lobbyn. Dealern är vid spelbordet: lobbykortet visar spelbordets namn, dess dealer (eller antal dealers) och miljön | Bolag, Dealer, Miljö, Publicerad version | rum, room |
| Öppet / pausat | `room.state`: `live` är öppet, `preview` och `pending` visas som pausat | Om spelare kan välja spelbordet i lobbyn | Livscykel nedan | live (för öppet) |
| Spelinställningar | Utkast: `administration.roomGameConfigs`. Publicerat: `croupier_game.shared_table_configs` med huvudet `shared_table_config_heads`; versionen pekar ut dem med `roomGameConfigVersions` | Språk, tider, gränser och insatsprofil för just detta spelbord | Publicerad version | |
| Insatsprofil | `limitPreset` | Casual, Privé eller High | Spelinställningar | |
| Materialval | `branding.roomOverrides[<spelbordets id>]` med `background`, `table`, `dealer`, `color` | Spelbordets egna val ovanpå bolagets; ändrar inte den delade miljön | Material, Miljö | utseende, branding |
| Delat bord | `services/game`, `shared-table`, `croupier_game.shared_table_*` | Flera spelare vid samma spelbord; enda spelvägen. Servern äger regler, kort, sko och saldo. | Spelinställningar | |
| (visas inte) | `gameLaneId` → `administration.gameLanes[]`, genereras som `room-lane-<hash>` | Spelbordets uppspelningsbindning, se Interna begrepp | Dealer | |

Spelbordet bär alltså tre saker: sina spelinställningar (utkast, publicerad version och huvud), sitt materialval och sin uppspelningsbindning.

**Spelbord eller bordsgrafik?** Ordet `table` betyder olika saker i koden:

- Spelbordet: `operator_packages.tables` (spelbordens id), `table` i en spellänk (`/play/blackjack?operator=…&table=<spelbordets id>`), behörigheterna `tables.*` och spelmotorns tabeller `shared_table_*`.
- Bordsgrafiken, en bild: `table` i branding och `roomOverrides`, `tableId` i miljöns placering och materialrollen `table`.

I UI heter det första alltid *spelbord* och det andra *bordsgrafik*.

## 3. Miljö

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Miljö | I dag Dealer Studio-versionen: `forge_dealers.profile.studioVersions[]` ([dealer-studio-service.mjs](../apps/studio/lib/dealers/dealer-studio-service.mjs), [dealer-studio-versions.mjs](../apps/studio/lib/dealers/dealer-studio-versions.mjs)) med `source`, `background`, `table`, `chair`, `framing` och V3-manifest (`manifests`) | En versionerad och uppmätt uppsättning: dealerversion, bakgrund, bordsgrafik, stol och bordsgeometri med kortspår. Varje sparning blir en ny, oföränderlig version med löpnummer (`sequence`). | Dealer, Material, Spelbord | Dealer Studio-version, lane, composition, sammansättning, scen, scenmall, mall |
| Bindning | `manifests.<roll>.binding`: `tableId`, `calibrationId`, `transform`, `dealerVersion`; V3-standarden `scoutgaming-media-v3` | Vilket bord, vilken kalibrering och vilken dealerversion varje fil är gjord för | Material | |
| Kontroll | `checkMediaStandardV3` mot serverns egen mätning (`inspectImage`, `inspectVideo`) | Om filens bytes, mått och film stämmer med manifestet. Placering och fysisk passning står kvar som ej verifierade tills de granskats. | | |
| Spelbild | `stage` i `mountPublishedScene` ([published-scene.mjs](../packages/presentation/runtime/published-scene.mjs)); klippläget `full-scene` och `drawFullSceneFrame` för klipp som täcker hela bilden | Den ritade bild spelaren ser vid spelbordet: miljöns bakgrund och bordsgrafik, dealern och korten | Miljö, Dealer, Spelbord | scen (när det betydde bilden) |

En version är en kandidat: den är inget godkännande och binder ännu inte något spelbord. Bordsgeometri och kortspår ligger i dag i dealerns filmade profil (`filmedProfile`), inte i versionen; kortspår lagras aldrig i Studio.

**V2-arv som ersätts av Miljö.** Den fria sammansättningen är `project.lanes[]` ([studio-model.mjs](../packages/presentation/contracts/studio-model.mjs)): valfri bakgrund, valfri bordsgrafik och manuell placering, i UI fliken *Miljöer* på `/admin/scenes`. Spelbordens `presentationLaneId` och Admins `compositionId` pekar fortfarande dit, och den publicerade versionen fryser den. Delarna heter i koden:

| Del | I koden | Betydelse |
| --- | --- | --- |
| Lager | `lane.layers.background`, `.table`, `.dealer` med `default` och `allowed` | Sammansättningens tre lager och vad varje lager tillåter |
| Placering | `lane.composition`: `mobile` och `desktop` med `dealer`, `background`, `table`; bordsgrafik per `tableId` | Lagrens läge och skala på dator och mobil, satt för hand |
| Lobbybild | `lane.illustration`, materialrollen `illustration` | Bild i lobbyn och Admin; ritas aldrig i spelet |

**Spara utkast** sparar den gemensamma sammansättningen; publiceringen görs från spelbordet.

## 4. Dealer

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Dealer | `project.dealers[]` (`id`, `label`) | Filmad person med egna klipp, röst och repliker | Miljö, Spelbord | |
| Dealerversion | Versionens `source`; V3-typerna `dealer-reference` och `dealer-video` | Den fotograferade eller filmade dealern som en miljö bygger på | Miljö | |
| Klipp och klippkarta | `clip`, `media_records`, klippens platser (`slots`) | Filmad situation och vilken händelse i spelet den hör till | | |
| Vila och körregel | `idle`, `rotation`, `idlePolicy`, `dealerIdlePolicies`, `mediaPolicy` | Dealerns grundloop och viloklipp mellan händelserna, och villkoren för uppspelning | Klipp | |
| Replik och tagning | `lines`, `take` | Exakt text och en godkänd inspelning av den | Röst | |
| Röst | `speechProfile.voice` | Dealerns sparade röst och modell | Replik | |
| Persona | `personaProfile` | Ton och svarsspråk i dealerns chattsvar | | |
| Landningar | `filmedProfile` (filmad profil) | Var dealerns hand lägger kort i bild; bär bordsgeometrin | Miljö | |
| Landning och Insats (kortläget i Miljöer) | `blackjackTables[]` (`dealer`, `seats[].card`, `seats[].bet`, `anchors.cards`, `anchors.bets`) | Landning är kortets plats på bordet och Insats markernas plats, per plats, bordsgrafik och format. Skilj landningen från dealerns Landningar ovan (filmad profil): med Autoskala landar korten där filmen visar | Landningar, Miljö | |
| Dealer kommer in / går ut | `transition.scene` (`enter`, `exit`) på dealerns linje | Helscensklipp i 16:9 med inbakad miljö när dealern kommer till (entré) eller lämnar (utgång) bordet; ritas över hela spelbilden, inte som dealerlager. Tomma fack spärrar inget | Klipp, Miljö, Spelbild | |
| Passning (klippassning) | `classification.sourceFit` (`plane`, `lead`, `cuts`, `fits`), `clip-fit-measure.mjs`, `clip-fit-status.mjs`, `POST /api/studio-clip-fit` | Klippets uppmätta läge i dealerns ram: hur dealerns pixlar skalas och flyttas så att de ligger som basloopen och givklippen. Mäts automatiskt av spelmotorn efter uppladdning; saknad, inaktuell eller avvikande passning är en varning, aldrig en spärr | Klipp, Vila, Landningar | clipFit, fit |
| Dealerns ram | basloopens `sourceFit` (`dealerFitFrame`) | Den gemensamma ram alla passningar uttrycks i: där givklippen landades och korten ligger. Basloopens egen passning är ramen | Passning, Landningar | referensplan |
| Lobbymedia (lobbybild, lobbyloop) | `dealers[].lobby` (`still`, `loop`, `source`), materialrollen `portrait`, `portraits` i den publika katalogen, `POST /api/studio-lobby-media` | Dealerns stillbild och korta tysta loop på lobbyns dealerkort, härledda automatiskt ur grundloopen av spelmotorn och lagrade som material. Visas bara för exakt den dealern; saknas de visas namnet | Vila, Material, Lobby | porträtt, Lobbybild per dealer |

*Dealer Studio* är verktyget i Admin där miljöer byggs. Det är inget eget begrepp.

## 5. Material

Material är biblioteket med alla filer, oavsett väg in.

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Material | `LayerAsset` ([layer-asset-contract.mjs](../packages/presentation/contracts/layer-asset-contract.mjs)) och Dealer Studios `studio-material` ([studio-material-versions.mjs](../apps/studio/lib/dealers/studio-material-versions.mjs)) | En oföränderlig fil med en roll | Miljö, Spelbord | lagerfil, asset, tillgång |
| Bakgrund | roll `background` | Bildfilen bakom dealern, även som video | Miljö | miljöbild, bild på rummet, bakgrundsgrafik |
| Bordsgrafik | roll `table` | Bordets bild | Miljö | bord (för bilden) |
| Stol | roll `chair`, bara i V3-vägen | Möbel i miljöns uppsättning; binds till ett bord (`tableId`) | Miljö | |
| Lobbybild | roll `illustration` | Bild i lobbyn och Admin, aldrig i spelet | | miljöbild |
| Bakgrundsljud | roll `background-audio` | Ljud till bakgrunden | | |
| Materialversion | `sha256`, `assetVersion`; V3-standarden `scoutgaming-media-v3` | Exakt filversion; skild från dealerns id och standardens version | | |
| Bolagsmaterial | `croupier_studio.operator_materials` (migrering 021) | Bolagets egen bakgrund eller bordsgrafik: samma `LayerAsset` plus en journal (väntar, godkänd, avvisad, återkallad) | Bolag | bolagets eget material |

Två vägar in leder i dag till samma sak:

| Väg | Lagras i | Skillnad |
| --- | --- | --- |
| Uppladdning i fliken Material | `project.layerAssets[]` | Roller bakgrund, bordsgrafik, lobbybild och bakgrundsljud. Inget V3-manifest och ingen versionsbindning. |
| V3-intaget i Dealer Studio | `forge_dealers.profile.studioMaterials[]` | Roller bakgrund, bordsgrafik och stol. Servern mäter filen och binder den till ett V3-manifest. |

Bara V3-vägen är versionsbunden och servermätt. En miljö kan ändå välja material från båda vägarna. De gamla borden i fliken Material är V2-bord, inte V3-bord. Dealer Studio-materialet är samma sorts material lagrat en gång till och ska på sikt gå in i samma bibliotek.

## 6. Publicerad version

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Publicerad version | `croupier_studio.operator_packages` (`package_revision`, `lanes`, `games`, `tables`, `branding`, `rooms`) | Bolagets frysta innehåll med ett versionsnummer; spelet och lobbyn läser bara detta | Bolag, Spelbord | paket, operator package, presentation package, fryst paket |
| (del av versionen) | `branding._scoutPresentation` i samma rad | Den frysta presentationen: miljöer, dealers och material som spelborden visar | Miljö, Dealer, Material | presentationspaket |
| Utkast | `operator_branding_drafts`; projektdokumentet (`croupier_studio.documents`, `kind = 'project'`) | Sparat men inte publicerat | | |

En ny version skapas automatiskt vid varje publicerande ändring: publicering, spelinställningar, öppna eller pausa spelbord, arkivering och avveckling av dealer. Ett sparat utkast skapar ingen version.

## 7. Konto, team och spelare

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Konto | `croupier_auth.users` (`username`, `role`) | Inloggning för Admin och partnerportalen | Team | |
| Team och roll | `operator_memberships`, `operator_roles`; `partner-admin`, `partner-editor`, `partner-viewer` | Bolagets medlemmar som administratör, redaktör eller läsare | Bolag | |
| Behörighet | `permissions`, till exempel `tables.configure` | Vad en roll får göra | Team och roll | |
| Spelare | `croupier_game.players`, `player_accounts`, `partner_players` | Konto med saldo och bolagsbindning | Bolag, Integration | |

## Interna begrepp

Dessa ord visas aldrig i UI. UI beskriver i stället vad som händer.

| Begrepp | I koden | Betydelse |
| --- | --- | --- |
| Revision | `revision`, `expectedRevision`, `package_revision`, `draft_revision` | Löpnummer för en sparad rad eller ett dokument. En skrivning med fel förväntad revision nekas som konflikt. |
| Huvud / pekare | `shared_table_config_heads`, `standardAppearance` | Pekar ut vilken oföränderlig version som gäller nu. |
| Tombstone | låst markering före radering (`layer-asset-deletion.mjs`, `runtime-object-retirement.mjs`) | Spärrar alla skrivare innan bytes tas bort ur Blob. |
| gameLane | `administration.gameLanes[]`, id `room-lane-<hash>` | Spelbordets uppspelningsbindning: renderare och mediesamling för dealern. Ingen miljö och inget att redigera. |
| Capability-version | `X-Presentation-Capability-Version`; versionerna som motorn läser listas i [capability-contract.mjs](../packages/presentation/capability-contract.mjs) | Vilka format spelmotorn i drift kan läsa. Ett nyare format skrivs först när motorn stöder versionen. |
| dealerSets | `project.dealerSets` | Ordnar dealerreferenser; inga personer och inget uppspelningsval. |

**Tre betydelser av "version".** Håll dem isär:

1. *Miljöns version*, i dag Dealer Studio-version: en kandidat med löpnummer (`studioVersions[].sequence`).
2. *Materialversion* och V3-standarden: en exakt fil (`sha256`, `assetVersion`) och formatet `scoutgaming-media-v3`.
3. *Runtimekapabilitet*: capability-versionen ovan.

Ingen av dem är *Publicerad version*, som är bolagets versionsnummer (`package_revision`).

**Två betydelser av "live".** I branding och utkast betyder `live` publicerat; i UI heter det *publicerat*. I `room.state` betyder `live` att spelbordet är öppet; i UI heter det *öppet*.

**Livscykel.**

| Ord | I koden | Betydelse |
| --- | --- | --- |
| Papperskorg | `project.dealerTrash`, `project.layerAssetTrash`, spelbordets `archived` | Arkiverat som kan återställas. Ett återställt spelbord kommer tillbaka pausat. |
| Arkiv | `archivedAt`; `_scoutLifecycle` (komprimerat och hashat) i den publicerade versionens branding | När och vad som arkiverades. |
| Pensionera / avveckla | `retire*`, `*-retirement` | Ta ur bruk. En avvecklad dealer hamnar i papperskorgen; mediefilerna bevaras tills permanent radering väljs. |
| Pausat | spelbord: `room.state` är inte `live`; bolag: `operators.status = 'suspended'` | Spelbordet syns inte i lobbyn. Ett bolag som pausas arkiveras samtidigt. |

Ett pausat bolag lagras två gånger: som `operators.status = 'suspended'` och som arkivtid (`operator.archivedAt`) i den komprimerade `_scoutLifecycle`. När ett bolag pausas eller öppnas nekar servern en ändring där de två inte stämmer överens. Admins klientmodell tillåter också ett avstängt bolag utan arkivtid; det ligger inte i papperskorgen.

## Drift- och infrastrukturnamn

Gamla projektnamn finns kvar i drift och kod. De byts bara med sina konsumenter, och molnnamn bara med Jakobs ja.

| Namn i kod eller drift | Betyder |
| --- | --- |
| `scoutgaming` | Produkten: repo, Vercel-team och -projekt |
| `croupier`, `croupier_*`, `CROUPIER_*`, Blob-sökvägar `croupier/media/…` | Scoutgaming; det gamla projektnamnet |
| Render `croupier-v3` | Produktionens spelmotor |
| Blob `croupier-media-private` | Produktionens medialager |
| Studio-miljö `production`, arbetsyta `croupier` | Produktionens id i databasraderna |
| `apps/studio`, basePath `/studio` | Admin, lobby och partnerportal i samma produkt |
| `services/openclaw/lab`, `croupier-lab-director`, `croupier-lab-openclaw` | Talkedjans Director och Gateway |
| `/control`, `/lab` | Redirect till Admin |
| `bo_*`, `bo_jwt` | Rester av den gamla backoffice-inloggningen; `/bo` är borta |
| staging, `k06-k07` | Preview. K06 och K07 var arbetspaketen som skapade miljön. |
| Vercel `scoutgaming-preview` | Previews webbplats, preview.scoutgaming.tech |
| Render `scoutgaming-preview-engine`, adressen `croupier-k06-k07-staging.onrender.com` | Previews spelmotor |
| Neon `scoutgaming-preview`, databas `croupier_staging`, roll `croupier_staging_app` | Previews databas |
| Studio-miljö `staging_k06_k07` | Previews id i databasraderna; ett nytt namn kräver datamigrering |
| Blob `scoutgaming-preview-blob` (tidigare `croupier-k06-k07-staging`) | Previews medialager |
| `STAGING_ADMIN_LOGIN_*` | Previews Admin-inloggning i den lokala `.env.local` |
| K0x, J0x, O0x | Gamla aktivitets-id; använd begriplig saktext i UI |
