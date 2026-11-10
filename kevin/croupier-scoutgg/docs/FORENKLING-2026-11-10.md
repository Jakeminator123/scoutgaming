# Förenklingen 10 november 2026: två dealers, två språk, två tempon

Emil 10 nov: blackjacken ska flyta som riktig produktion, och för att kunna testa allt noggrant är spelet nedskuret till:

| | Före | Nu |
|---|---|---|
| Dealers | Astrid 2.0, Paow, Dragan, Mårten (redan ute), Adebayor (bara lokalt), klassiska Astrid | **Astrid** (`astrid2`) och **Paow** (`paow`) |
| Språk | sv, en, pt, ko, es, fr, zh | **Astrid: engelska. Paow: svenska och engelska** |
| Tempo | Slow 1x, Normal 1,5x, Fast 2x, Turbo 2,5x (bara Astrid) | **Normal 1,5x och Fast 2x, för båda** |

Gäller bara grenen `kevin-staging`. `kevin` och `main` är orörda.

## Inget är borta: arkivet

- **Git-taggen `arkiv/blackjack-alla-dealers-2026-11-10`** pekar på kevin-staging precis före förenklingen
  (`61612e8f4`). Där finns allt: kod, klipp, repliker, tester och dokument för alla dealers och språk.
  - Se en fil: `git show arkiv/blackjack-alla-dealers-2026-11-10:kevin/croupier-scoutgg/<sökväg>`
  - Ta tillbaka en mapp: `git checkout arkiv/blackjack-alla-dealers-2026-11-10 -- kevin/croupier-scoutgg/<sökväg>`
- **Lokal kopia av mediet** på Emils dator: `jep-live-blackjack/croupier-consult/blackjack-arkiv/2026-11-10_alla-dealers/`
  (README där listar allt, ~750 MB).

Det som togs ur spelet (och finns i arkivet):

- Dragan: `public/media/dealers/dragge/` (439 filer), `public/dealer-card-tracks-dragge.js`, rösten och personan.
- Mårten: `public/media/dealers/marten/` (390 filer).
- Adebayor: `public/media/dealers/adebayor/`, `server/local-dealers.mjs`, `verktyg/adebayor-live.mjs`, `/local-dealers.js`.
- Klassiska Astrids språk: `public/media/repliker-es/`, `-fr/`, `-zh/`, `language-source.json`, deras rader i `manifest.json`
  (`repliker_sprak`).
- Portugisiska och koreanska: `repliker*/pt/` och `repliker*/ko/` för Astrid (alla fyra formatmappar) och Paow.
- Översättningarna till es, fr, zh, pt och ko i `dealer-language`, `dealer-responses-localized`, `table-facts` och
  `dealer-game-tools`.
- Studions bilder för Dragan, Mårten, Adebayor och klassiska Astrid.
- `LANGUAGE-HANDOFF.md` (klassiska Astrids es/fr/zh från 28 sep).
- Testerna `korean.test.mjs` och `portuguese.test.mjs`, och de delar av andra tester som gällde de dealers som tagits bort.

## Inga kommentarer på spelarens drag (10 nov, senare samma dag)

Dealern kommenterade ibland en spelares hit eller stand, till exempel "Standing on eleven? You can't bust with one more
card" och "Hitting on seventeen? Bold". Emil ville inte ha dem, så de är borta. Det gäller funktionen `remarkForAction`,
anropet från spelknapparna i `shared-table.js`, `remark_*` i serverns `REMARK_TALK`, klippen `remark_hit17_1`, `_2`,
`remark_hit20_1` och `remark_stand11_1` för Paow (sv, en) och Astrid (en) i alla formatmappar, och deras texter i
`texter.json`.

Repliker för bust, blackjack, tjugoett och vinst ligger kvar, liksom vinstsviten (`banter_1`), hälsningen och
bordssnacket. Klippen och texterna finns i taggen och i `croupier-consult/blackjack-arkiv/2026-11-10_kommentarer-efter-drag/`.

## Det som finns kvar med flit

- **Klassiska Astrids katalog är motorns grund.** `manifest.json`, `media/deal/`, `media/idle/`, `media/repliker/` (engelska)
  och `startbild.png` beskriver spelets händelser, repliker och kortutdelningar. Varje dealer översätts därifrån till sina
  egna tagningar (`dealers.js` `dealerClipUrl`, `dealerLineUrl`). Hon går inte att välja, men katalogen måste finnas.
  Detsamma gäller `card-face-tracks.js` och Astrid-pipelinen i `server/astrid.mjs` (rum utan Paow eller Astrid 2.0).
- **Säkerhetsspärren läser fortfarande portugisiska och koreanska** (`dealer-policy.mjs`, `dealer-chat.mjs`). Spelare kan skriva på vilket språk
  som helst, och spärren ska fånga oro, personuppgifter och spelråd oavsett språk. Svaret kommer på bordets språk.
- **Cartesias Freja på andra språk** (`server/cartesia.mjs` `LANGS`): rouletten svarar en spelare på hans eget språk med
  dem. Blackjackens Astrid talar bara engelska.
- **Rouletten är orörd.**

## Tempot

- Klippen ligger kvar i **1x**, originalen i crf 16 (`v2/`, `idle-v2/`, `repliker/`). Ingenting är omkodat i en annan
  hastighet. Tempot är uppspelning:
  - servern ger varje utdelningstagning `frames / (24 × tempo)` sekunder och skriver `rate` på steget (`shared-table.mjs`);
  - sidan spelar klippet med `playbackRate` (`app.js`);
  - läppsynkkartan tar var T:e kroppsruta (`rorlig-lipsync.mjs` `kartaFor`), och munlappen ritas där munnen sitter på den
    ruta som visas (`lapprutor.json`, `lip-layer.js`).
- `server/studio-tables.mjs`: `TEMPOS = [1.5, 2]`, `TEMPO_DEFAULT = 1.5`, `tempoOf()`.
  - Ett bord utan tempo, och ett rum som inte är ett studiobord, går i Normal.
  - Bord sparade med Slow (1x) får Normal och bord med Turbo (2,5x) får Fast. Det sker när borden läses in, och samma
    regel gäller nya bord.
- Studion visar steget "08 · Tempo" med Normal och Fast för båda dealers.
- `server.mjs` `TEMPO_DEALERS = GAME_DEALERS` (båda).

## Paow i tempo (nytt 10 nov)

Det Astrid redan hade:

1. **Munplatserna** `public/media/dealers/paow/lapprutor.json`, gjorda ur hennes avatarpaket (`avatar-paow.tar`,
   releasen `avatarer` i croupier-lipsync-worker, 56 tagningar, 796 unika rutor) med
   `metodik/videoklipp/skript/greenscreen/lapprutor.py`. Rutantalet stämmer mot varje klipp i `v2/`.
2. **De tre formaten** bredvid originalen: `v2-av1/`, `v2-hevc/`, `v2-h264/`, samma för `idle-v2` och `repliker`
   (sv och en). De är gjorda med `metodik/videoklipp/skript/greenscreen/publicera-format.sh`, AV1 crf 38, HEVC crf 26 och
   H.264 crf 23, samma format som Emil valde 28 okt. `clip-format.js` hämtar nu Paows klipp i besökets format.
3. `dealers.js`: `preloadHits` (hit-tagningarna -v/-iv laddas innan bordet öppnas) och `lipPlaces`.

Läppsynk i tempo kan bara provas på staging (det finns ingen GPU lokalt). Gör så här: skapa ett bord med Paow i Table
Studio, ett i Normal och ett i Fast, och spela några rundor.

## Ta tillbaka en dealer eller ett språk

1. Hämta hans media och kod ur taggen (se ovan).
2. Lägg till honom i `DEALER_LANGS` (`server/studio-tables.mjs`), `DEALERS` (`public/dealers.js`), studions `DEALERS`
   och `VOICES` (`public/studio/studio.js`) och knappen i `public/studio/index.html`, och ta bort honom ur `RETIRED_DEALERS`
   och `RETIRED` (fyra filer).
3. Ett språk: lägg till det i `DEALER_LANGS`, `STUDIO_CHOICES.lang`, `DEALER_LANGUAGES` (server och klient) och i
   översättningarna. Ta sedan tillbaka `repliker/<språk>/` för dealern.
4. Ska han ha tempo behöver han `lapprutor.json` och formatmapparna (avsnittet ovan).
