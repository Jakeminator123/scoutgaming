# Ny Admin i tre steg

Jakobs beslut 2026-11-06. Det här dokumentet är uppdraget för den som bygger gränssnittet. Det ska gå att läsa
utan annat sammanhang. Leveransregler finns i [AGENTS.md](../../AGENTS.md) och [START-HERE.md](../../START-HERE.md).

## Varför

Admin (appen i `apps/studio`) har varit svår att arbeta i hela projektet. Orsakerna i koden:

- Två byggen i en app. Next renderar inloggningen och Partnerportalen (`app/`, `components/partner/`). Admin och
  lobbyn byggs separat med esbuild (`client/admin`, `client/lobby`) och serveras som färdiga filer av
  `lib/design-preview.mjs`.
- Admins gränssnitt ligger i två mappar som importerar varandra (`client/admin` och 38 filer i `components/`),
  och 25 klientmoduler ligger i servermappen `lib/`.
- Samma sak har flera namn: `studio`, `admin`, `control`, `lab`; `lane`, `composition`, `scene`, `environment`; `operator`,
  `company`, `partner`; `room`, `table`.
- Två stilsystem (Tailwind i `client/admin`, CSS-moduler i `components/`), två navigationslager och statusord
  definierade på flera ställen.

## Besluten

1. Appen heter **Admin** och ingenting annat.
2. Tre nivåer, tre målgrupper. De ska bestå.
   - **Nivå 1, Admin:** Scoutgamings personal. Skapar dealers, scener och material. Skapar bolag och ger dem det
     de får använda.
   - **Nivå 2, Partnerportalen:** bolaget. Sätter ihop sina spelbord av det de fått, väljer spel och gränser, publicerar.
   - **Nivå 3, Lobbyn:** spelaren. Ser spelborden och spelar.
3. **Nivå 2 är förlagan.** Partnerportalens layout och utseende bevaras så långt det går. Den byggs redan av Next
   (`app/partner/[[...path]]/page.tsx`, `components/partner/**`, `components/portal/**`).
   Mallen som kom in senare i Admin (sidmallen från videostudion) är inte förlaga.
4. Nivå 1 ska fungera men vara mycket enklare än i dag, utan de lager som finns i dagens Admin.
5. Bygg nytt och rädda det som går: serverdelen (`lib/`: lagring, publicering, uppladdning, API-rutterna i
   `app/api/**`) återanvänds som den är. Verktyg som fungerar (klippkartan, placeringsverktyget, materialintaget)
   flyttas över i stället för att skrivas om. Det gamla gränssnittet raderas sida för sida när det är ersatt.
6. Där något finns i dubbel uppsättning raderas den ena. Inga broar mellan gammalt och nytt längre än en PR.

## Orden

Ett ord per sak, i gränssnitt, nya filnamn, dokument och Atlas.

| Ordet | Betyder | Ersätter |
| --- | --- | --- |
| Dealer | den som delar ut: klipp, röst, persona | *profil* |
| Scen | en dealer med en bakgrund och ett bord (stolen och bordets plats hör till) | *miljö*, `lane`, `composition`, `environment`, *lounge* som typnamn |
| Spelbord | en scen hos ett bolag, med spel, språk och insats; det spelaren sätter sig vid | `rum`, `room`, `spelrum` |
| Bolag | spelbolaget som äger spelbord | `operator`, `company`, *partner* (utom i portalens namn) |
| Material | uppladdade bilder och klipp: bakgrunder, bord, stolar, loopar | *lager*, `layer`, `asset` |
| Publicera | gör spelbordets ändringar synliga för spelare | *paket*, *release*, *version* |
| får använda | det Scoutgaming gett bolaget: dealers och scener. Rubrik: Dealers och scener. Verbet är ge; att ge är inte att publicera | tilldelning |

Datafält som är kontrakt (`lane`, `operator_packages`, `room`, `operator`) står kvar i databasen och i API:erna.
De syns aldrig i gränssnittet och används inte i nya filnamn. [TERMINOLOGI.md](../TERMINOLOGI.md) och Atlas
(`tools/system-map/`) rättas i samma PR som byter ett ord, utifrån koden.

## De tre stegen

### Steg 1: Nivå 2 som den är, med rätt ord

- Behåll Partnerportalens layout, färger och sidindelning.
- Gå igenom varje text i `components/partner/**` (svenska och engelska i `partner-copy.mjs` och vyerna under
  `views/`) mot ordtabellen. Byt ord som bryter mot den. Ändra inte beteende.
- Ta ut portalens layoutdelar (sidhuvud, sidomeny, kort, tabeller, formulär, knappar) till en liten gemensam
  uppsättning komponenter som nivå 1 kan använda. Inget nytt stilsystem: portalens CSS är utgångspunkten.
- Leverans: en lista över ändrade ord, och skärmdumpar före och efter som visar att utseendet är oförändrat.

### Steg 2: Nivå 1 byggd på nivå 2:s layout

- Nya Next-sidor i samma app, samma Next-version som förstasidan (16.4.5), med komponenterna från steg 1.
- Meny: Översikt, Dealers, Scener, Material, Bolag (med spelborden under bolaget), Konton, System.
- En sak per sida och en primär knapp per sida. Inga utkast som användaren måste förstå: sidan sparar, och
  "Publicera" är ett tydligt eget steg på spelbordet.
- Varje sida anropar de befintliga API-rutterna. Ingen ny serverlogik utan att det behövs för en sida.
- Sidorna byggs en i taget. När en ny sida ersatt den gamla raderas den gamla sidan och dess moduler i samma PR
  eller PR:en efter.
- Först av allt: en sidkarta som Jakob godkänner. En rad per sida: vad man gör där, vilka API-rutter som används,
  vilket befintligt verktyg som flyttas över, vad som raderas.

Verktyg som flyttas oförändrat från `client/admin` står i verktygsytan (`components/admin/tool-surface.tsx`):

- Ytans stilmall är gamla Admins, kompilerad av `tools/admin-tool-css.cjs`. Den laddas bara av sidor som använder ytan;
  `tools/check-admin-build.mjs` fäller bygget om en sida utanför `/admin` gör det.
- Allt utan klass i första ledet, som förflygningen, gäller bara inne i ytan. Elementreglerna i `portal.css` och
  `app/globals.css` gäller inte där: de bär `:where(:not(.admin-tool *))`, som inte ändrar deras specificitet.
- Ett verktyg som ska synas i portalens sidmall läggs i en egen yta, till exempel knappen i sidans åtgärder.
- Verktyget laddas med `next/dynamic` och `ssr: false`: koden läser `location` och är inte byggd för servern.
- `client/runtime/navigation.tsx` byter bara frågeparametrar i samma dokument. Allt annat är en ny sidladdning.

### Steg 3: det gamla bort

- `client/admin`, de 38 Admin-komponenterna i `components/`, de 25 klientmodulerna i `lib/` och Admins del av
  esbuild-bygget raderas när sista sidan är ersatt.
- Lobbyns del av esbuild-bygget och `lib/design-preview*.mjs` står kvar tills Jakob beslutat om lobbyn ska in i
  samma Next-bygge, en fråga som ställs efter steg 2.
- Lobbyn (nivå 3) behåller sitt utseende.
- Mappen `apps/studio` och adressen `/studio` byter namn sist och först efter Jakobs ja, eftersom de rör Vercel,
  kakor och länkar.

## Läget

Admin ligger på `/admin` (`apps/studio/app/admin`, `apps/studio/components/admin`). Adressen under bygget,
`/admin/ny/...`, och gamla Admins adresser leder vidare till sidorna (`apps/studio/lib/admin-old-addresses.mjs`,
`apps/studio/components/admin/old-links.mjs`). Gamla Admins bunt (`client/admin/entry.tsx`), dess sidor och proven
för dem är raderade; klientbygget gör bara lobbyns två paket och assistentens chattimport. Rutten
`apps/studio/app/admin/[...path]/route.ts` bär bara katalogen och filerna (`_data`, `_assets`) och den interna
lobbyn (`/admin/lobby`).

| Del | Finns i Admin |
| --- | --- |
| Översikt | Väntelistan, med rader som leder till sidorna |
| Dealers | Listan; Klipp som spelets gång, med facket till höger (tagningarna med högsta nummer först, spela, Godkänn tal, Underkänn, Ta bort bedömning, Sätt som standard i facket, Ladda upp klipp, Ta bort) och Spela alla; Röst och persona med ett röstformulär; Används av (spelbord, scener, krav för spel, Ta bort); Spara och publicera överst på alla dealerns flikar; Ny dealer från foto (`/snabb`); Ny dealer med egna klipp; Sätt vid bord |
| Scener | Listan med märket Följer standarden eller Avviker, versionen V2 eller V3 och Återställ alla scener till standarden; Ny scen; scenens sida (namn, bakgrund, bord, förhandsbild, Ta bort); Finjustera bordets plats; Arkiv med Ta bort |
| Material | Listan; Ladda upp och Ta bort; Skapa med AI; Ersätt; bord för blackjack eller roulette |
| Bolag | Listan; Nytt bolag; Nytt spelbord; Demolänk; Publicera; spelinställningar (språk, insats); öppna och pausa; Ta bort spelbord; Dealers och scener; Team; Inställningar; Arkiverade bolag med Ta bort |
| Konton | Spelare: Ny spelare, Spärra eller Öppna, Byt lösenord, Stäng för gott. Personal: Bjud in, Skicka mejl, Ta bort |
| System | Spelstatus, kortlekar och spelintegritet med skobevisen; AI-agenter; Integration (API-nycklar); den interna lobbyn |

Det som inte flyttades, med flit: Beroenden (dealerns Används av, scenens sida och Ta bort-kontrollerna svarar på
samma sak), en scen utan spelbord (Ny scen och Nytt spelbord skapar scenen i samma steg), Återställ för arkiverade
bolag (Jakobs beslut 4 november: det arkiverade kan bara tas bort) och stolar (en scen har ingen stol).

Avsteg från sidkartan, beslutade av Jakob 6 november: språk, insatsprofil och öppna eller pausa ändras på bolagets
spelbordskort i Admin, inte i Partnerportalen. Talverktygens kod ligger kvar oanvänd tills talet är beslutat.

Gamla klippkartan är borttagen (7 november): dess adress (`/admin/dealers/<id>/karta`) och gamla val i frågan
(`?flik=`, `?panel=`, `?tool=`) leder till dealerns sidor (`components/admin/old-links.mjs`). Det som inte flyttades
med kartan: vilans schema och körregler, mätning per klipp (Mät omätta klipp finns kvar i Spara och publicera),
klippassning per klipp, uppsättningskategorier, Importera mapp och intaget med förslag på fack, roulettens klipp,
realtidstalets referens och förhandsvisningen av scenen. Spelbordets kort visar alltid Publicera, gråad med orsak.

Kvar av steg 3:

- Flytta det Admin lånar ur `client/admin` (dialogerna, uppladdningens moduler, kitet och libs),
  verktygsytans stilmall och proven som hör till, och rätta Atlas-ankarna i `tools/system-map/relations.json` i
  samma PR.
- Talverktygens kod (Taldrift, Svarsbibliotek, Dialogtest och det de bär: `components/studio-administration.tsx`,
  `components/shared-table-proof.tsx`, `lib/studio-navigation.mjs`, `lib/admin-system-sections.mjs` med flera) står
  kvar oanvänd tills talet är beslutat; raderas eller flyttas då.
- Assistentens chattimport byggs fortfarande ur `client/admin/lib/dealers/dealer-chat-import.mjs` av `client/build.mjs`
  och följer med när det lånade flyttas.
- Skriva om användarguiden (`apps/studio/docs/README.md`), som från rubriken Menyn fortfarande beskriver gamla Admin.

## Kända fel att inte bygga in igen

- Varje sparning gav ny projektrevision, och jämförelsen mot publicerat räknade med revisionen
  (`lib/rooms/room-release.mjs`, `lib/rooms/presentation-room-api.mjs`). Alla spelbord visade då "Redo · Publicera"
  utan att något ändrats.
- Varje sida läste om katalogen, projektet och klippen. Katalogen tar över en sekund (`lib/design-preview-catalog.mjs`).
- Scenlistan laddade fullstora bilder utan cache, omkring 33 MB (`lib/studio-native-runtime.mjs`).

## Arbetssätt

- Egen gren `jakob/claude-*` och en PR per sak. PR-texten har raderna `#Jakobs agent` och `Buggranskning: …`.
- Inga fulla sviter lokalt. Riktade prov, pusha, CI provar. En mergare granskar och mergar.
- Visa hellre en sida i taget för Jakob än en stor leverans.
