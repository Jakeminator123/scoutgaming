# Ärende: ombindning utan ommontering (väg A för #1194, 8 nov 2026)

Bakgrund: smal publicering (J08) låter ett grannbord med oförändrad effekt behålla sin konfiguration och en äldre `packageRevision`. Den frysta läsaren godtar bara den aktuella revisionen, så rörligt tal och vila nekas på sådana bord (409 `studio_presentation_idle_package_changed`). Väg A rättar det på publiceringssidan. Ingen kod finns ännu.

1. **J08 binder om oförändrade bord.** När bolaget publiceras får varje spelbord med oförändrad frysta effekt en ny konfigurationsversion med samma inställningar på den nya revisionen (`room-game-publication.mjs:197` håller i dag kvar den gamla). Gamla rader skrivs aldrig om. `retainedRoomPaused`, `retainedRoomGameMaterial`, mediakontrollen mot registret och förhandsvisningen i `apps/admin/lib/rooms/room-release.mjs` följer samma regel. Ett paket som inte ändrar något (`sameFrozenPackage`) ger ingen ny konfiguration.
2. **Klienten byter kontext och adresser utan ommontering.** I dag monteras presentationen om vid varje ny revision:
   - `services/game/public/shared-room-app.mjs:159`: nyckeln är `canonical({presentationContext, selection})`, och båda bär `packageRevision`.
   - `:160` träffar därför inte, så `:170` (`dispose`) och `:176` (`createPresentation`) körs. `leaving` på `:168` gäller bara en annan dealer, så inga ut- eller inklipp spelas, men alla media hämtas igen.
   - Adresserna bär revisionen: `services/game/shared-room/shared-room-presentation-context.mjs:12` (room-video) och `:62` (room-layers).
   - Kontexten låses vid montering: `services/game/public/shared-room-presentation.mjs:531` och `services/game/public/local-presentation.mjs:54`.
   - Behövs: när dealer och effekt är oförändrade byter porten kontext och adresser i stället för att monteras om. Servern nekar gamla revisionens adresser efter ombindningen, så porten kan inte ligga kvar.
3. **Troligen en ny kapabilitet.** Klientens ombindning är ett nytt beteende i presentationskontraktet. Den bör släppas före J08-ändringen, annars monteras alla bolagets bord om vid nästa runda efter varje publicering.
4. **Uppföljning för väg B (#1194, granskningens fynd 5 och 7).** Rumssvarets publicering fångas i dag upp till tre gånger per fråga: av chatten (`chatContext`), förvärmningen och svaret. Per ljudbit räknas dessutom vilokällans fingeravtryck om (`prepareMovingIdleSource` i `current()`, `moving-speech-runtime.mjs`) fast den frysta kontexten är fångad. Dela fångsten mellan chatt och svar, och jämför per ljudbit bara det som kan ändras.
