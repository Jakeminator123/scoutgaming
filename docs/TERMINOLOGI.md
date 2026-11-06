# Ordlista

Det här är repots enda ordlista. Samma sak ska heta samma sak i Admin, partnerportalen, lobbyn, dokumenten och koden. Listan beskriver orden som koden och UI faktiskt använder (Jakobs beslut 2026-11-05): ändras ett ord i koden ändras listan i samma leverans, och listan rättar inte koden. Kolumnen *Ord i UI* är orden UI visar. Kod och kommentarer får behålla sina kodnamn, men förklarar dem med samma ord. Ett kodnamn byts bara tillsammans med sina konsumenter och lagrade data.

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
| Öppet / pausat | `room.state`: `live` är öppet, `preview` och `pending` visas som pausat | Om spelare kan välja spelbordet i lobbyn. Regeln mot *live* gäller Admin, partnerportalen och lobbyn | Livscykel nedan | live (i UI) |
| Spelinställningar | Utkast: `administration.roomGameConfigs`. Publicerat: `croupier_game.shared_table_configs` med huvudet `shared_table_config_heads`; versionen pekar ut dem med `roomGameConfigVersions` | Språk, tider, gränser och insatsprofil för just detta spelbord | Publicerad version | |
| Insatsprofil | `limitPreset` | Casual, Privé eller High | Spelinställningar | |
| Materialval | `branding.roomOverrides[<spelbordets id>]` med `background`, `table`, `dealer`, `color` | Spelbordets egna val ovanpå bolagets; ändrar inte den delade miljön. *Standardmaterialval* (`standardAppearance`) är det publicerade materialval som nya blackjackspel får från början; det ändrar inga befintliga spelbord | Material, Miljö | utseende, standardutseende, branding |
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
| Miljö | I dag miljöversionerna i Dealer Studio: `forge_dealers.profile.studioVersions[]` ([dealer-studio-service.mjs](../apps/studio/lib/dealers/dealer-studio-service.mjs), [dealer-studio-versions.mjs](../apps/studio/lib/dealers/dealer-studio-versions.mjs)) med `source`, `background`, `table`, `chair`, `framing` och V3-manifest (`manifests`) | En versionerad uppsättning: dealerns underlag, bakgrund, bordsgrafik, stol och bordsgeometri med kortspår, kontrollerad mot V3. Varje sparning blir en ny, oföränderlig miljöversion. | Dealer, Material, Spelbord | lane, composition, komposition (i UI), sammansättning, uppmätt uppsättning, scen, scenmall, mall |
| Äldre miljö (V2) | `project.lanes[]` | Den fritt placerade V2-miljön som spelborden fortfarande använder. Avvecklas; se *V2-arv* nedan | Miljö, Spelbord | |
| Miljöversion | `studioVersions[]` med löpnumret `sequence`; status `candidate` (*Kandidat*) | En sparad, oföränderlig version av miljön med eget nummer. Dealer Studio visar dem som *Dealerns miljöversioner* och skriver "Version N sparad som kandidat". | Miljö, Underlag | Dealer Studio-version |
| Bindning | `manifests.<roll>.binding`: `tableId`, `calibrationId`, `transform`, `dealerVersion`; V3-standarden `scoutgaming-media-v3` | Vilket bord, vilken kalibrering och vilket av dealerns underlag (`dealerVersion`) varje fil är gjord för | Material | |
| Kontroll | `checkMediaStandardV3` mot serverns egen mätning (`inspectImage`, `inspectVideo`) | Om filens bytes, mått och film stämmer med manifestet. Placering och fysisk passning står kvar som ej verifierade tills de granskats; en bordsgrafiks placering som är uppmätt för dealerns filmbank på exakt de bytes är *Uppmätt*. | | |
| Spelbild | `stage` i `mountPublishedScene` ([published-scene.mjs](../packages/presentation/runtime/published-scene.mjs)); klippläget `full-scene` och `drawFullSceneFrame` för klipp som täcker hela bilden | Den ritade bild spelaren ser vid spelbordet: miljöns bakgrund och bordsgrafik, dealern och korten | Miljö, Dealer, Spelbord | scen (när det betydde bilden) |

En version är en kandidat: den är inget godkännande och binder ännu inte något spelbord. Bordsgeometri och kortspår ligger i dag i dealerns filmade profil (`filmedProfile`), inte i versionen; kortspår lagras aldrig i Studio.

**V2-arv som ersätts av Miljö.** Den fria sammansättningen är `project.lanes[]` ([studio-model.mjs](../packages/presentation/contracts/studio-model.mjs)): valfri bakgrund, valfri bordsgrafik och manuell placering, i UI fliken *Miljöer* på `/admin/scenes`. Tills V2 är borta har *Miljö* därför två betydelser, och UI skiljer dem alltid åt med rubrikerna *Miljöer (V3, uppmätta)* och *Äldre miljöer (V2, fritt placerade)*. Spelbordens `presentationLaneId` och Admins `compositionId` pekar fortfarande dit, och den publicerade versionen fryser den. Delarna heter i koden:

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
| Underlag | Miljöversionens `source`; V3-typerna `dealer-reference` och `dealer-video`; bindningen pekar ut det med `dealerVersion` | Dealerns foto eller tysta video (eller en beskrivning) som en miljöversion bygger på. Där sammanhanget behövs skrivs *dealerns underlag*. Koden säger `dealerVersion` | Miljö, Miljöversion | dealerversion, dealerunderlag, dealerrevision |
| Klipp och klippkarta | `clip`, `media_records`, klippens platser (`slots`) | Filmad situation och vilken händelse i spelet den hör till | | |
| Vila och körregel | `idle`, `rotation`, `idlePolicy`, `dealerIdlePolicies`, `mediaPolicy` | Dealerns grundloop och viloklipp mellan händelserna, och villkoren för uppspelning. Grundloopen (standardvilan, `base[0]`) andas bara och händerna ligger stilla. Beteendeklipp (`variants[]`; i klippkartan `role: variant`, `behaviour: true`) rör händerna, blickar, kliar sig eller reagerar och blir aldrig standard | Klipp, Lobbymedia | |
| Replik och tagning | `lines`, `take` | Exakt text och en godkänd inspelning av den | Röst | |
| Röst | `speechProfile.voice` | Dealerns sparade röst och modell | Replik | |
| Persona | `personaProfile` | Ton och svarsspråk i dealerns chattsvar | | |
| Landningar | `filmedProfile` (filmad profil) | Var dealerns hand lägger kort i bild; bär bordsgeometrin | Miljö | |
| Filmbank | en registrerad filmad profil ([registry.mjs](../packages/presentation/contracts/filmed-profiles/registry.mjs)); `filmBankFor` | De Landningar flera dealers delar, till exempel PAOW-banken: en studiokopia (`kind: copy`) använder sin bas och en dealer utan profil PAOW:s | Landningar, Standardbord | |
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
| Standardbord | `tableStandard` i filmbanken (`tableSha256`, `label`, `alternatives`); placeringen i bordsgrafikens V3-manifest (`placements[]` per `filmBank`), [table-standard.mjs](../packages/presentation/contracts/table-standard.mjs) | Den bordsgrafik en filmbank är uppmätt för, utpekad med exakt sha256. Manifestet säger hur den placeras för banken; Admin förifyller en ny miljö med den och erbjuder **Återställ till standarden**. Ordet står alltid i sammansättningen och betyder bilden, inte ett spelbord | Bordsgrafik, Filmbank, Miljö | |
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
| Publicerad version | `croupier_studio.operator_packages` (`package_revision`, `lanes`, `games`, `tables`, `branding`, `rooms`) | Bolagets frysta innehåll med ett versionsnummer; spelet och lobbyn läser bara detta | Bolag, Spelbord | paket, paketrevision, operator package, presentation package, fryst paket |
| (del av versionen) | `branding._scoutPresentation` i samma rad | Den frysta presentationen: miljöer, dealers och material som spelborden visar | Miljö, Dealer, Material | presentationspaket |
| Utkast och projektutkast | `operator_branding_drafts`; projektdokumentet (`croupier_studio.documents`, `kind = 'project'`) | Sparat men inte publicerat. *Projektutkast* är projektdokumentets utkast, som klippkartan och miljöerna sparar med **Spara utkast** och som alla dealers delar (klippkartan visar *Projektutkast sparat*) | | |
| Senast sparade (sparad version) | `revision`, `expectedRevision`, `draft_revision` | Det senast sparade läget av ett utkast eller dokument. En sparning mot en äldre sparad version nekas som konflikt. | Utkast | revision (i UI) |

En ny version skapas automatiskt vid varje publicerande ändring: publicering, spelinställningar, öppna eller pausa spelbord och Ta bort som rör ett publicerat spelbord (spelbordet, dess bolag eller en dealer eller miljö som det visar). Ett sparat utkast skapar ingen version.

## 7. Konto, team och spelare

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Konto | `croupier_auth.users` (`username`, `role`) | Inloggning för Admin och partnerportalen | Team | |
| Team och roll | `operator_memberships`, `operator_roles`; `partner-admin`, `partner-editor`, `partner-viewer` | Bolagets medlemmar som administratör, redaktör eller läsare | Bolag | |
| Behörighet | `permissions`, till exempel `tables.configure` | Vad en roll får göra | Team och roll | |
| Spelare | `croupier_game.players`, `player_accounts`, `partner_players` | Konto med saldo och bolagsbindning | Bolag, Integration | |

## 8. Jobb

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte används |
| --- | --- | --- | --- | --- |
| Jobb | `croupier_studio.studio_jobs` (Studio 025), `/studio/api/jobs`, `kind` och `payload` | Ett arbete som Admin eller /skapa köar och som körs utanför webben, till exempel ett steg i snabbläget. Status: *Köat*, *Körs*, *Klart*, *Misslyckades*, *Avbrutet*; *Avbryts* medan en begärd avbrytning väntar. | Journalen och filerna i `croupier/jobs/<id>/` ([lagringsguiden](storage/BLOB-NEON.md#studio-jobben-under-croupierjobs-och-filmbanken-under-croupierbank)) | worker (i UI), task (i UI) |
| Jobbtyp | `kind`: `echo` (prov), `snabblage`, `snabb` | Vad jobbet gör; varje typ har egen validering, egna försök och egen tidsgräns i `studio-jobs-contract.mjs`. Ett betalt jobb startas aldrig om av sig självt. | Snabbläget | – |
| Snabbläge | jobbtypen `snabblage`, ett steg per jobb | En beskrivning av dealer, rum, bord och stol blir ett dealer-rum-paket. Planen visar alla jobb och kostnaden innan något betalt skickas. | PLAN och BETALT i jobbets journal | – |
| Ny dealer (snabbjobb) | jobbtypen `snabb`, sidan `/skapa/snabb` (kort adress `/snabb`), `/studio/api/jobs/snabb`; kedjan i `snabb-chain.mjs` (`kedja`, `nr`, `efter`, `tak`) | Ett foto och/eller en beskrivning blir en dealer: en kedja av jobb med ett steg per jobb (*Kontroll och kostnad*, *Porträtt*, *Dealerns klipp*, *Klippkartan*, *Dealern i Admin*). Ett steg startar först när steget före lyckats. *Skapa dealern* köar de betalda stegen med planens högsta kostnad som tak; *Provkörning* kör kedjan utan kostnad. Steg på sidan: *Väntar*, *Pågår*, *Klart*, *Fel*, *Avbrutet*. | Jobb, Dealer, Klipp och klippkarta | – |

## Interna begrepp

Dessa ord visas aldrig i UI. UI beskriver i stället vad som händer.

| Begrepp | I koden | Betydelse |
| --- | --- | --- |
| Revision | `revision`, `expectedRevision`, `package_revision`, `draft_revision` | Löpnummer för en sparad rad eller ett dokument. En skrivning med fel förväntad revision nekas som konflikt. I UI heter det *senast sparade* (under Publicerad version). |
| Huvud / pekare | `shared_table_config_heads`, `standardAppearance` | Pekar ut vilken oföränderlig version som gäller nu. |
| Tombstone | låst markering före radering (`layer-asset-deletion.mjs`, `runtime-object-retirement.mjs`) | Spärrar alla skrivare innan bytes tas bort ur Blob. |
| gameLane | `administration.gameLanes[]`, id `room-lane-<hash>` | Spelbordets uppspelningsbindning: renderare och mediesamling för dealern. Ingen miljö och inget att redigera. |
| Capability-version | `X-Presentation-Capability-Version`; versionerna som motorn läser listas i [capability-contract.mjs](../packages/presentation/capability-contract.mjs) | Vilka format spelmotorn i drift kan läsa. Ett nyare format skrivs först när motorn stöder versionen. |
| dealerSets | `project.dealerSets` | Ordnar dealerreferenser; inga personer och inget uppspelningsval. |

**Fyra betydelser av "version".** Användaren möter alla fyra; håll dem isär:

1. *Miljöversion*: en sparad uppsättning i Dealer Studio, en kandidat med löpnummer (`studioVersions[].sequence`).
2. *Underlag*: dealerns foto eller tysta video som miljöversionen bygger på (`source`; bindningens `dealerVersion` i koden).
3. *Materialversion* och V3-standarden: en exakt fil (`sha256`, `assetVersion`) och formatet `scoutgaming-media-v3`.
4. *Publicerad version*: bolagets versionsnummer (`package_revision`).

Dessutom finns ett utkasts *sparade version* (`revision`, se Senast sparade) och den interna capability-versionen ovan, som aldrig visas. Bara *Publicerad version* är bolagets version; ingen av de andra är det.

**Två betydelser av "live".** I branding och utkast betyder `live` publicerat; i UI heter det *publicerat*. I `room.state` betyder `live` att spelbordet är öppet; i UI heter det *öppet*. Det gäller Admin, partnerportalen och lobbyn.

**Livscykel.** Ta bort är ett steg (Jakobs beslut Q7): ingen papperskorg, inget Ångra och ingen spärr utöver det servern behöver för att inte peka på något som saknas. Det som återstår av papperskorgen i koden står sist i tabellen.

| Ord | I koden | Betydelse |
| --- | --- | --- |
| Ta bort | `delete-check` och `delete` per typ ([permanent-deletion-api.mjs](../apps/studio/lib/permanent-deletion-api.mjs), [dealer-deletion.mjs](../apps/studio/lib/dealers/dealer-deletion.mjs), [layer-asset-deletion.mjs](../apps/studio/lib/layer-asset-deletion.mjs), [studio-media-deletion.mjs](../apps/studio/lib/studio-media-deletion.mjs)) | Dealer, material, miljö, bolag, spelbord och klipp. Dialogen visar vad som påverkas (`affects`), vad som måste ändras först (`requires`, till exempel en ersättare) och vad som finns kvar (`keeps`); Bekräfta tar bort exakt det kontrollen visade, och en ändring däremellan ger konflikt. Id återanvänds aldrig. Filens bytes raderas först när inget annat refererar den (Tombstone ovan). |
| Raderas aldrig | `DELETION_KEEPS` i [deletion-contract.mjs](../apps/studio/lib/deletion-contract.mjs): `journal`, `ledger`, `publicationHistory` | Journalen, ledgern och publiceringshistoriken. |
| Pausat | `room.state` är inte `live` | Spelbordet syns inte i lobbyn tills det öppnas igen. Admins sidor pausar inte ett helt bolag. |
| Arkiverat | `project.dealerTrash`, `project.layerAssetTrash`, `archivedAt`; spelbord och bolag i `_scoutLifecycle` (komprimerat och hashat i den publicerade versionens branding) | Det som arkiverades före Ta bort. Admin visar det märkt arkiverat (till exempel *Arkiverade dealers* och *Arkiverade spelbord*) med bara Ta bort. |
| (kodrest, tas bort) | grenarna `dealers/archive(-check)`, `dealers/retire(-check)` och `videos/archive` i [studio-dealer-api.mjs](../apps/studio/lib/studio-dealer-api.mjs) och [studio-media-api.mjs](../apps/studio/lib/studio-media-api.mjs) (ingen HTTP-route), Admin-ändpunkterna `material-trash`, `operator-lifecycle` och `room-lifecycle` | Papperskorgens arkivering och återställning. Ingen sida och inte adminroboten anropar dem; proven använder dem för att skapa gammalt arkiverat läge. Ta bort använder arkiveringen och avvecklingen (`retire*`) internt för att frikoppla en dealer. |

Ett borttaget bolag stängs (`operators.status = 'suspended'`) och får `deletedAt` i `_scoutLifecycle` i en sista version utan spelbord. Bolagsraden, spelarna och nycklarna finns kvar som historik, men bolaget kan inte återställas och visas inte i Admins listor. Ett bolag som arkiverades före Ta bort har `suspended` och `archivedAt` och visas som *arkiverat*; ett avstängt bolag utan arkivtid visas som *avstängt*.

## Produktnamn

| Ord i UI | Gamla ord som inte längre används |
| --- | --- |
| Scoutgaming | Croupier |

## Drift- och infrastrukturnamn

Gamla projektnamn finns kvar i drift och kod. De byts bara med sina konsumenter, och molnnamn bara med Jakobs ja.

| Namn i kod eller drift | Betyder |
| --- | --- |
| `scoutgaming` | Produkten: repo, Vercel-team och -projekt |
| `croupier`, `croupier_*`, `CROUPIER_*`, Blob-sökvägar `croupier/media/…` | Scoutgaming; det gamla projektnamnet |
| Render `croupier-v3` | Produktionens spelmotor |
| Neon `croupier-production`, databas `scoutgaming_main`, roller `scoutgaming_main_migrator`, `scoutgaming_main_app` och `scoutgaming_main_readonly` | Produktionens databas sedan 2026-11-05 |
| Blob `scoutgaming-main-media` | Produktionens medialager sedan 2026-11-05 |
| Studio-miljö `production`, arbetsyta `croupier` | Produktionens id i databasraderna, oförändrat i `scoutgaming_main` |
| Databas `croupier_game` i `croupier-production`, roll `croupier_game` | Gammal data, raderas i [fas 5](plans/REN-PRODUKTION.md#fas-5-säkerhet-och-avveckling): produktionens databas före 2026-11-05; ingen tjänst ansluter dit. Schemat `croupier_game` i `scoutgaming_main` är något annat och behålls (`croupier_*` ovan). |
| Blob `croupier-media-private` | Gammal data, raderas i fas 5: produktionens medialager före 2026-11-05, frånkopplat |
| `apps/studio`, basePath `/studio` | Admin, lobby och partnerportal i samma produkt |
| `services/openclaw/lab`, `croupier-lab-director`, `croupier-lab-openclaw` | Talkedjans Director och Gateway |
| `services/studio-worker`, Render `scoutgaming-studio-worker`, roll `scoutgaming_main_worker` | Tjänsten som kör Jobb; i UI heter det Jobb, aldrig worker |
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
