# Miljö v6: Kasinohallen, Svarta bordet, Gröna bordet och Astrid

Jakobs beställning 7 november 2026 ("v6"): utgå från de gamla Astrid-klippen, gör en bakgrund som rummet på hans referensbild
(en mörk kasinohall med varma lampor och mjuk oskärpa), bordet på bilden (svart filt, guldkant, tryck) och ett vanligt bord.
Verktygen här gör filerna och lägger in dem i Admin som nya objekt. Inget publiceras.

Utdata ligger i `<återställningsmappen>/2026-11-07/v6/` (inga mediefiler i Git); där finns också `README.md` med valen,
måtten, kostnaden och id:na i Admin.

## Köra

```sh
node tools/worktree-deps.mjs                                            # sharp, @vercel/blob ur huvudcheckoutens node_modules
node tools/miljo-v6/generera.mjs <bakgrund|svart|gront> --ut <mapp>     # Runway-kandidater (kostar credits), <id>.png + <id>.prompt.json
node tools/miljo-v6/bord.mjs form --ut <mapp>                           # bord A på grå platta, formen Runway målar om
node tools/miljo-v6/bord.mjs passa <kandidat.png> --ut <passad.png> --platta 2912x1248
node tools/miljo-v6/material.mjs kasinohallen --kandidat <K*.png>       # 1920 × 1440, V3-manifest, mått för alla kandidater
node tools/miljo-v6/material.mjs bord <svart|gront> --kandidat <passad.png>   # bild, kontur, V3 med placering, kontrollbilder
node tools/miljo-v6/dealer/bygg-leverans.mjs                            # Astrid som leverans i robot-import-formatet (gratis)
node tools/miljo-v6/dealer/gor-import.mjs --ut <mapp>                   # import-skriptet (robot-import med egen mätning)
node tools/miljo-v6/admin.mjs [--steg material|manifest|scen] [--apply] # Admin; torrkörning är förval
node --test tools/miljo-v6/test/*.test.mjs                              # konturmätningen, placeringen, manifestet (inget nät)
```

Runway-nyckeln (`RUNWAY_API_KEY`) läses ur huvudcheckoutens `.env.local` och Admin-sessionen ur
`%LOCALAPPDATA%\scoutgaming-vera-import\session.json`, båda i processen; ingen av dem skrivs ut.

## Hur delarna görs

- **Kasinohallen** (`generera.mjs bakgrund`, `material.mjs kasinohallen`): `gpt_image_2_5_flare` med Jakobs bild som `@ref`
  och prompten "samma hall, tom": inga människor, inget bord, ingen sko, tomt golv, lugn vägg i mellanton bakom dealerns
  huvud. Modellen tar scenramens 4:3 direkt (`1920:1440`, `2560:1920`); `gen4_image` bara 1440 × 1080. Kandidaterna mäts
  med snabblägets egna mått (`services/studio-worker/pipelines/snabblage/lib/bakgrund.mjs` `matBakgrund`/`valjBakgrund`:
  kontrast i väggzonen mot Astrids hår och kavaj, ur hennes VILA, och golvets kanttäthet) och den valda skalas till 1920 × 1440.
- **Borden** (`bord.mjs`, `material.mjs bord`): bord A (`A-oliv-tryckt.png`, J3, 2048 × 928) ställs på en grå platta och
  `gpt_image_2_5_flare` målar om det i plattans format (`2912:1248`) med bord A som `@form` och Jakobs bild som `@ref`.
  Resultatet registreras tillbaka på bord A (skala och förskjutning med störst IoU mellan plattans silhuett och bord A:s alfa),
  förs över till 2048 × 928 och får **bord A:s alfa byte för byte**. Kantpx där plattan visar bakgrund innanför alfan fylls
  inifrån. Därmed gäller J3-konturen (`table-standard.mjs` `tableContourFor`), bord A:s placering och landningarna oförändrat.
  Gröna bordet får sju svaga platsmarkeringar (`lib/tryck.mjs`): en tunn rundad ram runt varje spelarplats kort där korten
  landar på datorn (filmbankens landning, spridning 1,7), bara på filten (bord A:s filtmask).
- **Konturen** (`lib/kontur.mjs`): första raden med alfa ≥ 128 per kolumn, förenklad till högst 16 punkter (x strikt växande),
  jämförd med J3. Scenen använder J3 (`TABLE_STANDARD.contour`), eftersom alfan är bord A:s.
- **Placeringen** (`lib/manifest.mjs` `passaPlacering`): bord A:s Standard 2-placering med dealern flyttad lodrätt så att
  dealerplanets rad 737 möter konturen i dealerns mittkolumn, i båda layouterna; `method: "förslag"`.
- **Kontrollbilden** (`lib/kontroll.mjs`): spelets geometri (`compositor/geometry.js`, `contourOnDealer`, `contourRow`,
  `splitBodyAlpha`), bakgrunden, Astrids VILA med dealerns standardnyckel, kroppen ovanför konturen bakom bordet och armar
  och händer framför. Måtten: glappet i mittkolumnen mot konturen och mot bordets alfa, händernas andel på bordet och filten.
- **Dealern** (`dealer/`): leveransen byggs ur Skrivbordets `klipp/astrid2-blackjack` (35 utdelningsklipp = filmbanken
  Standard 2:s tagningar byte för byte, två skoövergångar ur pos4-i/pos4-u, nio vilor med grundloop `vantahuvudb`, en tyst
  gest i de tio talfacken) och läggs in med repots `robot-import.mjs` (steg dealers, clips, timing, bindings, fit). En kopia
  av filmbanken får inte binda bankens egna filer (`studio-profile.mjs`), så landningarna är en egen mätning som Märtas:
  positionerna och kortet ur `meta.json`, tagningarnas rutor ur bankens profil. `gor-import.mjs` gör den ändringen i en kopia.
- **Admin** (`admin.mjs`): materialen i biblioteket, bordens manifest som studiomaterial hos dealern och två scener (kopior av
  Empas scen med Astrid, Kasinohallen och ett av borden, placeringen ur bordets manifest och J3-konturen). Spelbord skapas
  inte: Admins väg för det publicerar bolagets paket.

## Avvikelser och kända gränser

- Bordens kontur står inte i V3-manifestet: V3 har ingen nyckel för den (`validateMediaStandardV3` nekar okända nycklar).
  Den mätta konturen står i `kontur.json` bredvid bilden, och scenens `blackjackTables`-rad bär J3-konturen.
- Placeringarna är förslag för filmbanken Standard 2. Astrid själv har en egen mätning och ingen filmbank, så Admins
  "Sätt vid bord" läser dem inte för henne; scenerna har placeringen skriven direkt.
- Platsmarkeringarna står där korten landar på datorn. På mobilen landar korten utan spridning och står inte i ramarna.
