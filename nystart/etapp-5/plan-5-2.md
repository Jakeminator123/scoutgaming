# Etapp 5, steg 2: spelarens webb och spelbordets klient (förplan)

**Slutsats.** Bygg ett platt bord först: kort, marker och knappar utan 3D. Då går spelet att spela innan dockan finns, och kravet "spelbart med 3D-filen blockerad" är uppfyllt från första handen i stället för att bli en reserv på slutet. Dockan och filmen läggs sedan ovanpå samma läge och kan aldrig hålla kvar en knapp eller ett kort. Tio PR:er och ett förarbete. Ett demospel ligger i lobbyn på webben redan efter PR 2b, och den första handen går att spela där efter PR 4a. Ingen av dem väntar på dockan.

> **[dorrar-5.md](dorrar-5.md) gäller före den här planen.** Texten är rättad mot de tre andra förplanerna i etapp 5 och mot etapp 4:s `dorrar.md`, som den såg ut 29 december 2026 klockan 21.44.

| Mått | I dag | Nytt | Slag |
|---|---:|---:|---|
| Rader i flyttlistan, etapp 5 steg 2 | – | 86, varav 24 prov | räknat |
| Varav förplan 5.0 bygger (inloggning, entré, ingång) | – | 35, och en delad | räknat |
| Steg i Scouts lobby | 3 | 2 | läst / räknat |
| Steg i bolagets lobby | 3 | 1 | läst / räknat |
| Moduler i bordets klient | 19 filer, 3 641 rader | 17 filer, omkring 2 400 rader, och två filer till med PR 6b | räknat / skattat |
| Saker som kan låsa en knapp | klockan, servern, filmen, bindningen | klockan och servern | läst / räknat |

Skriven 29 december 2026 mot commit `09a3002b`, flyttlistan, läsarnas underlag, `scenytan.md`, förplanerna för etapp 4 (steg 3 till 7) och förplanerna 5.0 och 5.3. Koden är läst, inte körd. Planen för steg 1 (`plan-5-1.md`) kom samtidigt, och texten är stämd mot den. Rättad efter tre granskningar 29 december; `slut-5.json` säger vad som ändrades och varför.

Förkortningar: `G/` = `services/game/public/`, `L/` = `apps/admin/client/lobby/`, `W/` = `apps/web/`, `A/` = `apps/admin/`, `N/` = `packages/navigation/`, `cas/` = casino. `klient/` = `spel/blackjack/klient/`, `app/` = `ytor/webb/app/`.

## 1. Vad delen levererar, och vad ägaren kan se och klicka på när den är klar

| Vad | Spelaren kan |
|---|---|
| Scouts lobby | Välja spelbolag, sedan spelbord. Se insatsgräns och språk utan konto. Inloggad ser namn, saldo och en meny med *Profil*, *Historik* och *Logga ut* |
| Bolagets lobby | Välja spelbord direkt. Inget annat bolag syns |
| Bordet | Ta plats, satsa, spela alla handlingar, se utfallet, lämna. På dator och telefon. Byta bakgrund och bord under *Mer* (PR 6b) |
| Dealern | Se en neutral docka i 3D eller en neutral filmdealer dela samma kort. Dealern är bordets och byts aldrig av spelaren |
| Profil och historik | Byta visningsnamn och språk, se saldo och rundor, logga ut |

**Klickprovet när allt är inne**

1. Öppna `/` och tryck *Spela*. Välj bolag och bord. Inget konto behövs än.
2. Tryck *Spela* på bordet. Inloggningen kommer. Tryck *Skapa konto*. Du hamnar vid samma bord.
3. Tryck på en ruta, välj en mark, tryck *Redo*. Spela handen. Saldot sjunker när insatsen läggs, och vinsten kommer när handen är avgjord.
4. Öppna samma bord i ett annat fönster mitt i handen. Korten ligger redan rätt.
5. Stäng av nätet i tio sekunder. Senaste läget ligger kvar, knapparna är borta, och bordet kommer tillbaka av sig självt.
6. Blockera 3D-filen och ladda om. Spela en hand till, med kort på bordet och en stillbild.
7. Öppna *Historik*. Båda händerna finns där med rätt belopp.

### Avgöranden

| # | Val | Skäl |
|---:|---|---|
| 1 | **Platt bord före 3D.** Kort, marker och summor ritas i klienten som SVG, med rutor och knappar i vanlig HTML ovanpå. | Dagens kort ritas bara genom filmkedjan, som klipps. Reserven behövs ändå. Då väntar bara PR 6 och 7 på scenytan, inte hela klienten. Avviker från `scenytan.md`, som låter klienten vänta på leverans B. |
| 2 | **Läget gäller direkt.** Klienten väntar aldrig på bilden innan den tar emot ett läge eller öppnar en knapp. | Dagens styrning sätter `connected=false` tills bilden är återställd (`G/shared-room-controller.mjs:156-162`) och låser med `presenting` (rad 73 och 177-186). Båda vänds. |
| 3 | **Klockan bestämmer när ett kort syns**, i alla tre bilderna. | Då visar platt bord, docka och film samma sak samtidigt, och ett klipp som aldrig svarar ändrar inget. |
| 4 | Förplan 5.0 äger inloggning, rollval, registrering, entré, ingång och sidskydd. Den här delen lämnar sina krav dit och bygger det efter. | Uppdraget räknar inloggning och entré hit, men 5.0 bygger dem redan. En ägare per fil. Kraven står i avsnitt 3. |
| 5 | Varje spelarsida skapas av den PR som fyller den. | Tomma ramar i 5.0 PR 5 hade låtit lobbyn vänta på registreringen utan skäl. 5.0 är rättad: dess PR 5 är bara registreringen, och språk och mapparna för texter ligger i dess PR 2. |
| 6 | Bolagets kort och bild ligger i `ytor/webb/delar/`, inte i lobbyns mapp. | Bolagets förhandsvisning ska vara samma komponent som spelaren ser (förplan 5.3). |
| 7 | Ett omförsök av ett osäkert svar görs automatiskt en gång, med samma kommando-id. Sedan *Försök igen*. | Spelservern svarar 503 om läsningen faller efter att kommandot sparats. Samma id ger det sparade svaret och drar aldrig pengar två gånger. |
| 8 | Ett okänt meddelande hoppas över. | I dag avslutar det klienten för gott (`G/shared-room-client.mjs:317-318`). Då kan servern aldrig lägga till något. Ett trasigt *känt* läge kastas och hämtas på nytt. |
| 9 | Bordets utskick prövas en gång till i webbläsaren med `synligtLage` och `synligPresentation`. | Samma rena kod som servern använder. Ett läge för fel bord eller med dealerns dolda kort visas aldrig. |
| 10 | Få val vid bordet: marker och *Redo* syns. *Ångra* kommer när något är satsat, *Upprepa* bara när det finns en förra insats och inget är satsat. *Rensa*, *Dubbla insatsen*, *Alla mina rutor* och *Sidoinsats* ligger under en enda knapp, *Fler val*. Paus, påfyllning, ljud, *Bakgrund och bord* (från PR 6b), *Profil*, *Historik* och *Lämna bordet* ligger under *Mer*. | Dagens bord har sex knappar i insatsläget utöver marker och sidoinsatser (räknat ur läsarens underlag). |
| 11 | Språket vid bordet är spelversionens, överallt annars spelarens. | Som i förplan 5.0. |
| 12 | Tangenterna H, S, D och P behålls. | Casinos K, S, D och L är nya för spelaren och krockar med engelska. |
| 13 | Scenen läses i en egen transaktion, efter att sidan har prövat spelaren. | Ett databasfel förgiftar hela sin transaktion även när det fångas (läst i `grund/databas/transaktion.ts`). Låg scenen i samma läsning som prövningen hade en bild som inte går att läsa fällt hela sidan, och spelaren hade inte nått sin pågående hand (regel 8). |
| 14 | Bordssidan hittar klienten genom `spelklienter.ts`, en rad per speltyp. | Målbilden lovar att nästa speltyp är en rad. En okänd speltyp ger *Sidan finns inte*. |
| 15 | Ett demospel läggs ut av ett kommando innan bolagets yta finns. | Annars är lobbyn tom på webben tills 5.3 PR 3a, en lång väg senare. |
| 16 | **Spelaren får byta bakgrund och bord i spelets meny**, bland det som finns i de scener som spelets bolag har tilldelats. **Förvalet är det bolaget valde för spelet.** Valet sparas i webbläsaren, inte i profilen. Finns det sparade valet inte hos bolaget gäller bolagets val för spelet. Med en filmdealer går bara bord i samma form att välja. | Regel 5 om scen och bolag, med ny lydelse efter ägarens svar 30 december. Ägaren vill ha valet. Valen läses med samma läsning som *Nytt spel* (5.1 F7), så de räknas ur en enda källa och ingen bockar i något. Ingen ny tabell: bolagets val ligger i två kolumner i spelversionen (etapp 4 steg 5), och spelarens val sparas inte på servern. Underlag: [scen-och-bolag](../malbild/scen-och-bolag.md) |
| 17 | Inga versioner, id:n eller filnamn syns för spelaren. | Regel 6. Adressen bildas ur namnet, och ordet *version* läggs i ordlistan av 5.0 PR 2 |

## 2. Skärmar eller format

### Skärmar

| Vad | Förlaga för utseende | Förlaga för flöde | Ny plats |
|---|---|---|---|
| Entré `/` | `cas/studion/webb/publik.css`, `Entre.tsx` | `W/app/page.tsx` | `app/page.tsx` (5.0) |
| Inloggning, registrering, rollval | `cas/studion/webb/publik.css:36-46` | `G/blackjack-entry.html`, `A/components/studio-login.tsx` | `app/logga-in/…` (5.0) |
| Scouts lobby `/lobby?bolag=` | `cas/studion/webb/Lobby.tsx`, `lobby.css` (glaskort över en bild) | `L/app/page.tsx` | `app/lobby/page.tsx` |
| Bolagets lobby `/<bolag>` | samma | `L/components/sections/rooms-section.tsx` | `app/[bolag]/page.tsx` |
| Bordssidan `/<bolag>/<spel>/<bord>` | – | `W/app/game/route.ts` | `app/[bolag]/[spel]/[spelbord]/page.tsx` |
| Bordet, platt | `cas/visningen/components/spelbordet.tsx` (SVG 1600 × 1000, sju platser) | `G/shared-room-view.mjs` | `klient/Spelbord.tsx`, `klient/PlattBord.tsx` |
| Konsolen | `cas/visningen/components/spela-vy.tsx`, `cas/studion/webb/bordet.css` | `G/shared-room-controller.mjs` | `klient/Konsol.tsx` |
| Bordet med docka eller film | `cas/studion/webb/Scen.tsx` | – | `klient/Dealerbild.tsx` över `visning/scen3d` |
| Profil `/profil` | 5.0:s fält och sektioner | `W/components/player/player-profile-form.tsx` | `app/profil/` |
| Historik `/historik` | 5.0:s tabell | `W/app/play/historik/page.tsx` | `app/historik/page.tsx` |

Casinos visningsnamn, personnamn, bilder och dealrar följer inte med.

### Lobbyn

| Läge | Text |
|---|---|
| Inget bolag valt | *Välj spelbolag*. Steg 2 är låst och leder tillbaka till steg 1 |
| Bolag valt | *Välj spelbord*. Kort med bild, namn, insats från och till, språk |
| Ett enda bolag eller ett enda bord | Förvalt, men aldrig automatisk start |
| Tomt | *Här finns inga öppna spelbord just nu* |
| Kunde inte läsas | *Det gick inte att hämta spelborden* och *Försök igen*. Aldrig en tom lista |
| Trasig länk | *Det valet finns inte längre. Välj ett annat* |

Valet ligger i adressen, så en länk och bakåtknappen fungerar. *Ditt val* ligger kvar längst ner med *Spela* och *Börja om*. Orden *publicerad*, *katalog* och *rum* visas aldrig.

**Huvudet**, samma i lobbyn, på profilen och i historiken:

| Vem | Ser |
|---|---|
| Utloggad | *Logga in* |
| Inloggad spelare | Namn och saldo. Menyn har tre val: *Profil*, *Historik*, *Logga ut* |
| Vid bordet | Samma tre val under *Mer* |

**Utseendet** är casinos lobby: stor rubrik (56 till 168 px i `lobby.css`), en bild bakom glaskort och runda knappar. Bilden ritas tills fillagret finns, och casinos bilder av personer följer aldrig med.

### Bordssidan på servern

1. `slaUppAdress`. Ett gammalt namn skickas vidare med 308. Okänt ger *Sidan finns inte* med länk till lobbyn.
2. `skyddadSida` för spelare. Utloggad går till inloggningen och tillbaka hit.
3. `lasSpelstart`. Går spelet inte att spela visas samma sida som för en okänd adress: *Spelbordet finns inte eller är stängt just nu*, med länk till lobbyn. Etapp 4 (O5) ger med flit samma svar för okänt, pausat och borttaget. Bara den som redan sitter vid bordet får veta att det stängdes, genom kanalens skäl.
4. `provaSpelartilltrade`, med spelet ur `lasAktuellVersion`, bolagen ur `lasBolag` och spelaren ur `spelarkonto` med spelarens eget läsbevis. Nej ger *Ditt konto gäller inte vid det här bordet*. Bara spelarens egen stängning får en egen text.
5. `lasBordForSpel` ur `grund-spelbord/uppslag` ger bordets id. Webbläsaren skickar aldrig bolag, spel, version eller scen.
6. Scenen läses i en **egen transaktion**, efter `skyddadSida` och aldrig i dess läsning. Ett fel ger `scen: null`, och bordet öppnar ändå, platt.
7. `spelklienter.ts` ger klienten för spelets typ.

### Bordets lägen

| Fas | Det spelaren ser | Knappar |
|---|---|---|
| Laddar | Bordet platt direkt, *Ansluter* | – |
| Utan plats | Lediga rutor lyser. *Tryck på en ruta* | Rutor |
| Fullt bord | *Bordet är fullt. Vi säger till när en ruta blir ledig* | – |
| Insats | Marker, nedräkning på *Redo* | *Redo* och marker. *Ångra* när något är satsat. *Upprepa* när inget är satsat och det finns en förra insats. Under *Fler val*: *Rensa*, *Dubbla insatsen*, *Alla mina rutor*, *Sidoinsats* |
| Given | Korten kommer efter klockan | – |
| Min tur | Ruta och hand markerade, sekunder kvar | *Ta kort*, *Stanna*, och bara när det går *Dubbla*, *Dela* |
| Försäkring | *Vill du försäkra handen?* med belopp | *Ja*, *Nej* |
| Avgjord | Utfall per hand i ord, tecken och färg. Resultatet på en rad | *Nästa runda* |
| Bruten anslutning | Senaste läget kvar, *Ansluter igen*. Efter 60 s *Återanslut* | – |
| Osäkert svar | *Vi vet inte om det gick fram* | *Försök igen* |
| Paus i 24 timmar | Frågar först. Fokus på *Avbryt* | *Avbryt*, *Ja, pausa* |
| Utloggad, spelet stängt | En mening och en väg vidare. Vid stängt spel: *Din hand avgörs ändå. Se Historik* | *Logga in* eller *Till lobbyn* |

### Klientens moduler

All logik ligger i `.ts`. Node läser inte `.tsx` (provat med 24.22.3: `ERR_UNKNOWN_FILE_EXTENSION`), så `.tsx` ritar bara.

| Fil i `klient/` | Ansvar | PR |
|---|---|---:|
| `anslutning.ts` | WebSocket, kö på 4 lägen, aldrig bakåt, 250 ms till 5 s väntan, 20 försök eller 60 s | 3 |
| `klocka.ts` | `serverNow` minus mottaget. När ett kort, en tur och ett utfall får synas | 0 |
| `bordslage.ts` | Senaste läget, vald ruta och mark, vad som får tryckas | 3, 4a |
| `regler.ts` | Summor (genom `kontrakt/hand.ts`, aldrig en egen räkning), markstaplar, utfall, lediga rutor | 0 |
| `bordsvy.ts` | **Ren funktion:** läge, klocka och val in, allt som visas ut | 3 |
| `avbryt.ts`, `uppstart.ts` | Avbrutna anrop, start med tidsgräns | 0, 3 |
| `texter.ts` | Svenska och engelska, en text per felkod | 3 |
| `kommandon.ts` | Ett kommando i taget, samma id och samma byte vid omförsök | 0 |
| `vanta.ts`, `genvagar.ts` | Köplats vid fullt bord. Tangenter | 0 |
| `netto.ts` | Netto med sidoinsatser och försäkring, ur `me.lastSettlement` | 0 |
| `valj-rorelse.ts`, `moment.ts`, `vilosignal.ts` | Händelser till moment, variant, komma ikapp, vilans signal. Skrivs av förplan 5.1 | 5.1 PR 6a, kopplas i 6 |
| `utseendeval.ts`, `Utseende.tsx` | Spelarens val av bakgrund och bord. Läser och sparar i webbläsaren, och faller tillbaka på bolagets val för spelet. `.tsx` ritar menyvalet | 6b |
| `Spelbord.tsx`, `PlattBord.tsx`, `Konsol.tsx`, `Dealerbild.tsx` | Ritar | 3, 4a, 4b, 6 |

**Klientens dörr mot webben**

```ts
export function Spelbord(p: {
  bordId: string; spelareId: string; sprak: 'sv' | 'en';
  scen: Bordsscen | null;                                        // null: platt bord med stillbild eller färg
  hamtaScen(configVersion: number): Promise<Bordsscen | null>;   // vid ny version, från nästa runda
  vagar: { loggaIn: string; lobby: string; historik: string };
}): ReactElement;
```

`hamtaScen` läser `GET /api/spelare/scen`, som PR 7 lägger till. Till dess behåller bordet den scen som sidan öppnades med. PR 6b lägger till ett fält med bakgrunderna och borden i bolagets tilldelade scener, lästa med samma läsning som *Nytt spel* (5.1 F7), och med bolagets val för spelet som förval. En tom lista döljer menyvalet.

**Så kan bilden aldrig stoppa ett utfall**

| Regel | Hur | Prov som ska ses falla |
|---|---|---|
| Läget väntar inte på bilden | `bordsvy` tar bara läge och klocka. Uppspelaren finns inte bland dess argument | Uppspelare som aldrig svarar: alla knappar öppnar i tid |
| Kortet ligger när tiden är ute | Alla planens kort ligger senast vid `turnAt`, alla i insamlingen vid `endAt` | `play()` nekas, fliken ligger i bakgrunden |
| Utfallet visas aldrig för tidigt | Först vid `serverNow >= plan.endAt` | Klockan ställs strax före och efter |
| Fel i 3D fångas | `visning/scen3d` hämtas för sig. Fel eller 30 s utan bild ger platt bord för resten av besöket | Filen blockeras, trasig fil, förlorad grafikkontext |
| Ny plan spolar fram den gamla | Moment ur en äldre `presentationVer` avbryts och korten läggs | Två planer efter varandra |

### Komma ikapp

| Situation | Det som händer |
|---|---|
| Första läget, återanslutning, eller hopp i `presentationVer` | Alla kort på plats direkt. Ingen rörelse spelas i efterhand |
| Planen är halvvägs | Korten vars tid gått ligger. Nästa moment spelas från vilan |
| Planen är slut (`endAt` har passerat) | Utfallet visas direkt |
| Fliken har legat i bakgrunden | Samma som halvvägs |
| Ny `configVersion` | Ny scen från nästa runda. Hämtas bakom den spelbara bilden |
| Scenen har ändrats i studion | Alla spel som visar den följer med vid nästa runda, och bolaget trycker inte en gång till. Ett spel kan då gå från 3D till film. När scenen får en ny version skriver samma transaktion en ny spelversion per spel: en kopia med den nya scenversionen, där bolagets val följer med (ledarens avgörande 30 december). Klienten behöver inget nytt, för den byter redan scen vid ny `configVersion`. Koden kommer i etapp 6, tillsammans med *Lägg ut* (omkring 80 rader med prov, skattat), för etapp 5 sparar inga scener |
| Spelaren har ett eget val av bakgrund eller bord (PR 6b) | Valet läggs ovanpå scenen, också efter ett scenbyte. Finns det inte längre hos bolaget gäller bolagets val för spelet |

Varianten av en rörelse räknas ur spelversion, rundans id, sändningens nummer och ordningen i den, aldrig ur ett dolt kort, ett belopp, ett saldo eller ett namn (förplan 5.1 PR 6a). Alla vid bordet ser samma, också den som ansluter sent. Varianten väljs alltid bland den låsta scenversionens klipp.

**Sömmen för en regissör utifrån.** Valet av variant är en funktion med slumpen som förval. Mer byggs inte i etapp 5. En regissör väljer bara bland varianterna i den låsta scenversionen, påverkar aldrig utfall eller saldo och ser aldrig skon. Saknas den, eller är den långsam, försenas aldrig rundan: då slumpas varianten. Dörren och minnet byggs efter etapp 6 (ledarens avgörande 30 december).

### Telefonen

| Mått vid 390 px bredd | Värde | Slag |
|---|---|---|
| Kortets bredd om datorbordet bara krymps | 15,6 px | räknat (64 av 1600) |
| Satsningsringens radie om det krymps | 13 px | räknat |
| Sju rutor på rad, 44 px stora och 50 px mellan mitterna | 344 px | räknat (6 × 50 + 44) |

Datorns bord går alltså inte att krympa. Telefonen får en egen ordning, vid 860 px och smalare: dealern överst, sju rutor på en rad, min hand stort i mitten, konsolen längst ner. Under 376 px (344 och två marginaler på 16, räknat) ligger rutorna i två rader, fyra och tre. Rutorna är HTML med minst 44 px, i båda ordningarna.

## 3. Rad för rad ur flyttlistan

Alla 86 rader. Sättet är flyttlistans om inget annat står. **"flytta" blir ändå TypeScript**, så räkna dem som "bind om".

### Bordets klient (13 rader)

| Dagens fil | Ny fil | Sätt | PR | Det som måste överleva, och det som klipps |
|---|---|---|---:|---|
| `G/shared-room-client.mjs` | `klient/anslutning.ts` | bind om | 3 | Aldrig bakåt, aldrig repris, en ny socket vid 1008. Rad 2-5, 12-32 och 292-315 klipps (chatt, tal, film) |
| `G/shared-room-controller.mjs` | `klient/bordslage.ts` | bind om | 3, 4a | Vad som får tryckas (57-88). Rad 73, 156-162 och 177-186 vänds. Rad 27-31 klipps |
| `G/shared-room-layout.mjs` | `klient/regler.ts` | bind om | 0 | Staplar, utfall, `availableBettingSeat`. Summorna kommer ur `kontrakt/hand.ts` (5.1 F6). Rad 87-109 klipps |
| `G/shared-room-app.mjs` | `klient/Spelbord.tsx`, `klient/bordsvy.ts` | skriv om | 3 | Kopplingen. Omkring 195 rader film klipps |
| `G/shared-room-view.mjs` | `klient/{Spelbord,PlattBord,Konsol}.tsx` | skriv om | 3, 4a, 4b | 44 px, paus med fråga, uppläsning av varje hand, fokus som stannar, 400 ms spärr mot dubbeltryck |
| `packages/presentation/runtime/game-overlay-layout.mjs` | `klient/bordsvy.ts` | skriv om | 3 | Bara rad 6-22 och 48-60: sju platser, 44 px, 50 px mellan mitterna |
| `G/presentation-startup.mjs` | `klient/uppstart.ts` | bind om | 3 | Bordet öppnar utan dealer. Väntan på klick och kravet på dealer klipps |
| `G/abort-signals.mjs` | `klient/avbryt.ts` | flytta | 0 | – |
| `G/shared-room-command-client.mjs` | `klient/kommandon.ts` | flytta | 0 | 10 s, 256 KiB, samma byte vid omförsök. Nytt: ett automatiskt omförsök |
| `G/shared-room-waiting.mjs` | `klient/vanta.ts` | flytta | 0 | Förnyar platsen i kön |
| `G/shared-room-shortcuts.mjs` | `klient/genvagar.ts` | flytta | 0 | H, S, D, P. Aldrig medan man skriver i ett fält |
| `G/blackjack-feedback.mjs` | `klient/netto.ts` | skriv om | 0 | Bara `roundWin` (20-29): en nettoförlust firas aldrig som vinst |
| `G/blackjack-entry.mjs` | `app/logga-in/` (5.0) | bind om | 5.0 | **Avviker:** listan säger klienten. Den är inloggning, inte blackjack |

### Bordets prov (7 rader)

| Dagens fil | Ny fil | Sätt | PR | Fall (räknat) och urval |
|---|---|---|---:|---|
| `test/rooms/shared-room-app.mjs` | `spel/blackjack/klient/prov/bord.test.ts` | bind om | 3, 4a, 4b | 123. Omkring 42 bärs, valda på fallens namn. Resten är film, bindning och chatt |
| `test/rooms/shared-room-client.mjs` | `spel/blackjack/klient/prov/anslutning.test.ts` | bind om | 3 | 42. 6 stryks (rad 68, 78, 90, 583, 633, 651) |
| `test/rooms/shared-room-layout.mjs` | `spel/blackjack/klient/prov/regler.test.ts` | bind om | 0 | 33. Geometri och filmens platser stryks |
| `test/presentation/runtime/abort-signals.mjs` | `spel/blackjack/klient/prov/avbryt.test.ts` | flytta | 0 | 4 |
| `test/rooms/shared-room-shortcuts.mjs` | `spel/blackjack/klient/prov/genvagar.test.ts` | flytta | 0 | 4 |
| `test/rooms/shared-room-waiting.mjs` | `spel/blackjack/klient/prov/vanta.test.ts` | flytta | 0 | 7. Tiderna läses ur kontraktet, inte ur koordinatorn |
| `test/rooms/shared-room-command-client.mjs` | `prov/hand/klientens-kommandon.test.ts` | flytta | 4a | 17. Mot den riktiga spelservern |

Fallen i `shared-room-app` som bärs: rad 42, 57, 68, 79, 101, 111, 153, 174, 186, 199, 233, 651, 693, 713, 735, 756, 772, 791, 838, 845, 869, 1015, 1021, 1287, 1563, 1584, 1612, 1647, 1669, 1684, 1715, 1747, 1789, 1810, 1890, 1909, 1945, 1964, 1986, 2017, 2037 och 2048. Rad 1647 till 1810 är beviset för att bilden inte låser bordet. Rad 1647 vänds: *alla* knappar följer klockan.

### Lobbyn (15 rader)

| Dagens fil | Ny fil | Sätt | PR | Not |
|---|---|---|---:|---|
| `L/app/page.tsx` | `app/lobby/page.tsx`, `app/[bolag]/page.tsx` | skriv om | 2 | Två steg respektive ett. Dealersteg och sidfot klipps. Hjältebilden ersätts av casinos bild bakom glaskorten |
| `L/lib/catalog.mjs` | `app/lobby/katalog.ts` | skriv om | 2 | Spellänk bara för ett öppet spel hos rätt bolag |
| `L/lib/catalog.d.mts` | `app/lobby/katalog.ts` | skriv om | 2 | Typerna skrivs in |
| `L/lib/lobby-data.ts` | `app/lobby/katalog.ts` | skriv om | 2 | Bara genitivformen och tvåsiffriga nummer |
| `A/client/runtime/public-lobby-catalog.mjs` | `app/lobby/katalog.ts` | skriv om | 2 | Kan ett bolag inte läsas visas ett fel, aldrig en halv lista |
| `packages/player-catalog/index.mjs` | `app/lobby/katalog.ts` | bind om | 2 | Prövningen ur `grund/publicering/lobbyform` |
| `N/player-lobby.mjs` | `app/lobby/lobbyval.ts` | flytta | 2 | Dealer, bordsbild och bakgrund stryks |
| `L/components/lobby-provider.tsx` | `app/lobby/lobbyval.ts` | skriv om | 2 | Valet i adressen. Ett sent svar skriver aldrig över ett nyare |
| `L/components/sections/operators-section.tsx` | `app/lobby/bolagslista.tsx` | skriv om | 2 | Bara i Scouts lobby |
| `L/components/sections/rooms-section.tsx` | `app/lobby/spelbordslista.tsx`, `delar/spelkort.tsx` | skriv om | 2 | Kortet delas med bolagets förhandsvisning |
| `L/components/catalogue-artwork.tsx` | `delar/spelbild.tsx` | skriv om | 2 | **Avviker i plats** (avgörande 6). Sista reserven är en färgton |
| `L/components/selection-ticket.tsx` | `app/lobby/ditt-val.tsx` | skriv om | 2 | Dealerraden klipps |
| `L/components/header.tsx` | `delar/spelarhuvud.tsx`, `app/lobby/steg.tsx` | skriv om | 2 | *Min profil* och *Historik* (rad 155-157) följer med. Stegen som låst, aktuellt och klart |
| `L/components/locked-overlay.tsx` | `app/lobby/last-steg.tsx` | skriv om | 2 | Leder till steget före |
| `L/components/ui/dropdown-menu.tsx` | rullistan i `visning/utseende` | skriv om | 2 | **Avviker:** ingen egen meny. Kravet på tangentbord följer med |

### Bordssidan, profil och historik (8 rader)

| Dagens fil | Ny fil | Sätt | PR | Not |
|---|---|---|---:|---|
| `W/app/game/route.ts` | `app/[bolag]/[spel]/[spelbord]/page.tsx` | skriv om | 3 | Servern väljer bord och version |
| `G/index.html` | samma sida, och `klient/Spelbord.tsx` | skriv om | 3 | Bara upplysningen: dealern är inte en människa, demo utan riktiga pengar, 18+. Solobord, chatt och kassa följer inte med |
| `W/lib/server-ui.mjs` | `ytor/webb/sida.ts` (5.0), bordssidan | skriv om | 3 | Okänt bolag ger 404, oläsbar session ger 503 utan cache |
| `W/lib/player-area.mjs` | `app/profil/spelaruppgifter.ts` | skriv om | 5 | Oläsbart belopp blir aldrig 0. Valutor läggs aldrig ihop |
| `W/components/player/player-area-document.tsx` | `app/profil/spelarsida.tsx` | skriv om | 5 | Delas av profil och historik |
| `W/components/player/player-profile-form.tsx` | `app/profil/formular.tsx` | skriv om | 5 | Namn 2 till 40 tecken, språk |
| `W/app/play/profil/page.tsx` | `app/profil/page.tsx` | bind om | 5 | Nytt: *Logga ut* |
| `W/app/play/historik/page.tsx` | `app/historik/page.tsx` | bind om | 5 | Tillbaka hit efter inloggning, inte till lobbyn |

### Inloggning, entré och ingång: byggs av förplan 5.0 (23 rader)

Ny fil och sätt står i förplan 5.0. Här står bara vad spelarens del kräver av dem.

| Dagens fil | Ny fil (5.0) | Krav från spelaren |
|---|---|---|
| `G/blackjack-entry.html`, `W/app/player-login/route.ts` | `app/logga-in/page.tsx`, `registrera/page.tsx` | *Skapa konto* syns bara från en lobby eller ett bord. Bolaget tas ur adressen, aldrig ur ett fält |
| `A/components/studio-login.tsx`, `A/components/studio-login.module.css`, `A/components/partner/partner-login.tsx`, `A/app/admin/login/page.tsx` | `app/logga-in/formular.tsx`, `page.tsx` | En spelare ser aldrig rollvalet |
| `A/app/admin/set-password/page.tsx` | `app/logga-in/valj-losenord/page.tsx` | – |
| `A/lib/studio-login-client.mjs`, `A/lib/studio-login-client.d.mts` | `app/logga-in/skicka.ts` | – |
| `A/lib/partner-login-return.mjs`, `A/lib/partner-login-return.d.mts`, `A/lib/next-page-navigation.mjs`, `A/lib/next-page-navigation.d.mts`, `A/lib/design-preview-paths.mjs` | `app/logga-in/tillbaka.ts` | Bordets adress, `/<bolag>`, `/profil` och `/historik` godtas. Allt annat ger lobbyn |
| `N/workspace-surfaces.mjs` | `ytor/webb/sidor.ts` | Spelarens sidor läggs i listan av den PR som skapar dem. `lobbyadress(slug)` läggs där av PR 2. Bordets adress bildas av `speladress` i `@scout/grund-publicering/adress`, aldrig i ytan |
| `A/app/api/auth/[action]/route.ts`, `A/app/api/auth/session/route.ts` | `app/api/konto/*/route.ts`, `provaSida` | – |
| `A/app/api/health/route.ts` | `app/api/halsa/route.ts` | – |
| `A/proxy.ts`, `W/proxy.ts` | `ytor/webb/proxy.ts` | Signerar `/api/shared-room/<bord>/command`. Nyckeln når aldrig webbläsaren |
| `A/lib/admin-page-security.mjs` | `visning/utseende/csp.ts` | Se avsnitt 4, "Av andra delar" |
| `W/app/layout.tsx`, `A/app/error.tsx` | `app/layout.tsx`, `app/error.tsx` | – |

### Entré och bygge: byggs av förplan 5.0 (3 rader)

| Dagens fil | Ny fil (5.0) | Krav från spelaren |
|---|---|---|
| `W/app/page.tsx`, `W/components/landing/site-nav.tsx` | `app/page.tsx` | Ett huvudval, *Spela*, till `/lobby`. Texten *18+* och *demo utan riktiga pengar* |
| `W/postcss.config.mjs` | `ytor/webb/postcss.config.json` | JSON räcker. Namnet står både i Nexts laddare och i Turbopacks fil för 16.4.6 (mätt). Bygget är inte kört |

### Webbens prov (17 rader)

| Dagens fil | Fall (räknat) | Ny fil | PR | Urval |
|---|---:|---|---:|---|
| `A/client/lobby/lib/catalog.test.mjs` | 18 | `ytor/webb/prov/lobbykatalog.test.ts` | 2 | Rad 17, 110, 126, 137, 148, 219, 237 |
| `W/test/player-lobby.mjs` | 7 | `ytor/webb/prov/lobbyval.test.ts` | 2 | Bara publicerade spel. Tomt, okänt och fel skiljs åt |
| `test/operators/public-lobby.mjs` | 13 | `ytor/webb/prov/lobby.test.ts` | 2 | Rad 41, 131, 158, 176. Rad 435 togs i etapp 4 |
| `W/test/table-address.mjs` | 4 | `ytor/webb/prov/bordsadress.test.ts` | 3 | Första fallet togs i etapp 4. Gammalt namn skickas vidare |
| `test/access/game-entry-contract.mjs` | 15 | `ytor/webb/prov/bordssida.test.ts`, `spel/blackjack/klient/prov/uppstart.test.ts` | 3 | Rad 8, 27, 40, 183, 195. Rad 131 och 142 till klienten |
| `W/test/game-entry.mjs` | 17 | `ytor/webb/prov/bordssida.test.ts` | 3 | Rad 119 och 148 till 5.0. Modal, startlänk och bakning stryks |
| `W/test/platform-ui.mjs` | 38 | `ytor/webb/prov/` | 5.0, 3 | Rad 292, 393, 706. Rad 510 till `grund/ingress` |
| `W/test/player-area.mjs` | 9 | `ytor/webb/prov/spelaruppgifter.test.ts` | 5 | Nytt fall: oläsbart belopp |
| `W/test/player-profile.mjs` | 4 | `ytor/webb/prov/profil.test.ts` | 5 | Rad 54 stryks |
| `W/test/game-framing.mjs` | 2 | `ytor/webb/prov/proxy.test.ts` | 5.0 | Bara egen adress får rama in |
| `A/test/access/studio-proxy-ingress.test.mjs` | 2 | samma | 5.0 | – |
| `A/components/studio-login.test.mjs` | 12 | `app/logga-in/prov/` | 5.0 | – |
| `A/test/access/partner-login.test.mjs` | 6 | samma | 5.0 | Rad 167 väntar på bolagets data |
| `A/test/access/studio-login-client.test.mjs` | 10 | samma | 5.0 | – |
| `A/test/access/studio-login-form.test.mjs` | 4 | samma | 5.0 | – |
| `A/test/navigation/next-page-navigation.test.mjs` | 19 | `ytor/webb/prov/sidor.test.ts` | 5.0 | Rad 41 och 75, nya för 403 och 503 |
| `A/test/navigation/operator-slug-reserved.test.mjs` | 2 | samma | 5.0 | Bolagsnamn mot verkliga sidor |

### Skjutet hit från etapp 4

| Fall | Ny plats | PR |
|---|---|---:|
| `test/blackjack/shared-table-full.mjs:333` (fullt bord genom kanal och klient) | `prov/hand/fullt-bord.test.ts` | 4b |
| `test/speech/generated/platform-native-websocket.mjs:289` (riktiga klienten genom kanalen) | `prov/hand/anslutning.test.ts` | 3 |
| `test/operators/table-address-api.mjs:186` (vidare från gammalt namn) | `ytor/webb/prov/bordsadress.test.ts` | 3 |
| `test/access/player-registration.mjs:191-252`, `test/blackjack/blackjack-entry-http.mjs:79` | inloggningens prov | 5.0 |
| Nettoförlust firas aldrig (`test/blackjack/blackjack-feedback.mjs:20, 32`) | `spel/blackjack/klient/prov/netto.test.ts` | 0 |

### Ur casino, utanför flyttlistan

| Källa | Ny fil | Sätt | PR |
|---|---|---|---:|
| `cas/visningen/components/spelbordet.tsx` (176 rader) | `klient/PlattBord.tsx` | skriv om med 5.0:s färger, utan bilder och namn | 3 |
| `cas/visningen/components/spela-vy.tsx` (267 rader) | `klient/Konsol.tsx` | bara utseendet | 4a |
| `cas/studion/webb/Lobby.tsx`, `lobby.css` | `app/lobby/`, `delar/spelkort.tsx` | bara utseendet | 2 |
| `cas/filmen/spel/spelordnare.ts` | `klient/valj-rorelse.ts` | bind om, utan gissningar | 5.1 PR 6a |
| `cas/studion/server/spel-routes.ts:385-552` (ordningen i `planAv`) | `klient/moment.ts` | skriv om. Räknas i webbläsaren, efter svaret | 5.1 PR 6a |
| `cas/studion/sidor/lib/{vilospel,spelet,spelmarker}.ts` | `klient/{vilosignal,klocka,regler}.ts` | dela: vilans signal (33-38), fas (115-119, 157-174), marker (47-64) | 5.1 PR 6a, 0, 0 |

Flyttas inte: chatt, tal, solobord, kortfält i kassan, musik, partnernyckel, roulette och dealerval. Den gamla menyn för utseende flyttas inte heller. PR 6b skriver en ny, med bara bakgrund och bord.

## 4. Vad delen behöver av andra

### Finns i förplanerna för etapp 4

| Paket | Funktion | Används till |
|---|---|---|
| `@scout/grund-publicering` | `lasBolagslista(db)`, `lasBolagslobby(db, slug)`, `slaUppAdress(db, sokvag)`, `lasSpelstart(db, gameId)`, `lasAktuellVersion(db, gameId)`, `lasSpelversion(db, gameId, version)` | Lobby, bordssida, tillträde, ny scen |
| `@scout/grund-publicering/lobbyform`, `/adress` | `provaBolagslista`, `provaBolagslobby`, `speladress`, `lasSpeladress` | Fel form blir fel, aldrig tom lista |
| `@scout/grund-spelbord/uppslag` | `lasBordForSpel(db, spelId, nr?): Promise<{ bordId } \| null>` | Bordets id. Databasen skapar raden när spelet publiceras. Paketets huvuddörr får bara spelservern läsa |
| `@scout/grund-bolag` | `hittaBolag(db, { slug })`, `lasBolag(db, ids)`, `arBolagsslug` (steg 4) och `provaSpelartilltrade(underlag)` (steg 7, inte 4) | Bolagets lobby, tillträde |
| `@scout/grund-konton` | `skyddad(app, krav, gor)`, `lasEgenProfil`, `sparaProfil`, `loggaUt`, och `egetBevis(tx, aktor)`: spelarens rätt att läsa sina egna pengar. Beviset dör med transaktionen | Profil, historik, scenens rutt |
| `@scout/grund-planbok/rapport` | `spelarhistorik(tx, bevis)`: summor och den senaste rundan. Listan med rundor och spelarens saldo saknas, se nedan | Historik |
| `@scout/spel-blackjack/kontrakt/lage` | `synligtLage(ratt, { bordId, spelareId }): Bordslage` | Varje läge prövas i webbläsaren |
| `…/kontrakt/handelser` | `synligPresentation(ratt, bordId): Presentation \| null`, `Handelse` | Moment och kort |
| `…/kontrakt/kommandon` | `Bordskommando`, `synligtSvar(ratt)`, `FELKODER`, `Stangningsskal`; de 15 kommandona | `kommandon.ts`, `texter.ts`, `anslutning.ts` |
| `…/kontrakt/ateranslutning` | `reconnectPresentation(lage, presentation, { appliedVer })` | Komma ikapp |
| `…/kontrakt/lage`, `/tider` | `Atgard` för spelarens drag, tiderna. Gränser och marker följer med läget i hela ören; klienten läser aldrig `kontrakt/granser`, som är i marker | Konsol, klocka |
| Spelservern | `POST /api/shared-room/<bord>/command` ger `{ result, replay, snapshot }`. `GET /shared-room/<bord>` ger ramar `{ type, roomId, snapshot, presentation }`. Stängning 1008, 1011, 1012, 1013 | Klienten |

### Beställningen till etapp 4 är inlagd, utom B7 till B10

| Nr | Steg | Vad | Så står det nu | PR |
|---:|---:|---|---|---:|
| B1 | 5 | Valuta i lobbyn | `LobbySpel.valuta`, och `valuta` i `Spelversion` | 2 |
| B2 | 7 | Felkoderna i kontraktet | `FELKODER` och `Felkod` i `kontrakt/kommandon` | 4a |
| B3 | 6 | Fyra nya händelser | `split`, `double`, `insurance`, `peek` | 6 |
| B4 | 6 | Fast nummer per hand | `handNr` i händelserna och på varje hand i läget (`Bordshand`), så att korten ligger rätt för den som ansluter efter en delning | 3 |
| B5 | 6 | Rundans avräkning | `me.lastSettlement: { roundId, insats, ater, hands?, dealer? } \| null`. `hands` och `dealer` kom 31 december (#1441, #1444): spelarens händer med utfall och dealerns alla kort, så att den avräknade rundan går att rita när `round` är null. En äldre rad ger tomma listor | 4a |
| B6 | 7 | Skäl vid stängning 1008 | `Stangningsskal` med de fyra orden | 3 |
| B7 | 3 | **Ny:** `spelarrundor(tx, bevis, { antal?, fore? })` ger avgjorda rundor, nyast först: `{ rundaId, spelId, insats, ater, netto, valuta, vid }` | Gjort, och inne på `main` (30 december, läst i `grund/planbok`). Skälet: `spelarhistorik` ger bara summor och den senaste. Annars visar *Historik* summorna och senaste rundan, och klickprovets punkt 7 läser *2 rundor* | 5 |
| B8 | 6 | **Ny:** databasfilen `040` ger också bord åt spel som redan är utlagda | Triggern skapar bordet bara när ett spel går från ingen version till en (läst). Ett demospel som lades ut före `040` får annars aldrig något bord. Annars läggs demospelet ut på nytt som ett nytt spel | 2b |
| B9 | 3 | **Ny:** `spelarkonto(tx, bevis): Promise<{ id, bolagId, valuta, saldo, status } \| null>` i `./rapport`, med spelarens eget bevis | Gjort, och inne på `main` (30 december, läst i `grund/planbok`). Skälet: etapp 4 stängde plånbokens huvuddörr för ytorna, och `hamtaSpelare` ligger där. Utan den nya dörren kan bordssidan inte pröva tillträdet och huvudet inte visa saldot | 2, 3, 5 |
| B10 | 6 | **Ny:** `provaRegler` går in först i steg 6, i en egen liten PR med kontraktets typer | Den står i steg 6 del D. Den behöver bara `spelgranser`, `speltider` och typen `Regelprov`, och utan den kan inget spel publiceras. Annars väntar demospelet på hela steg 6. **Kom för sent (30 december):** steg 6 byggs som ett steg, så demospelet väntar på det | 2b |

Spelets namn i listan hämtas med `lasSpelnamn(tx, bevis, ids)`, som förplan 5.3 beställer (D9).

**Skyddsnätet.** Etapp 4 lämnar fyra nummer hit. D9 (klientens del): PR 3. D10 och D11: PR 0, 3 och 4a. D12 (frågan före pausen): PR 4b.

### Av andra delar i etapp 5

| Från | Vad | PR |
|---|---|---:|
| 5.0, PR 1 | Färger, typsnitt, knapp, fält, kort, valkort, lägen, `belopp.ts` | 2 |
| 5.0, PR 2 | `sidor.ts`, `sida.ts` med `skyddadSida` och `oppenSida`, `miljo.ts`, `proxy.ts`, mappen `texter/spelare/` och språkvalet | 2 |
| 5.0, PR 2b | Startprogrammet för webb och databas, fördelaren och provkontona för Scout och bolaget | 1, 2, 2b |
| 5.0, PR 3a | Inloggning med säker väg tillbaka, `delar/skicka.ts` | 1, 3, 5 |
| 5.0, PR 5 | Registrering med bolag. Behövs bara av klickprovet med ett nytt konto | 3 |
| 5.0, `csp.ts` | Bara för bordssidan: filernas värd för bild, media och hämtning, `wss:` till egen värd, `blob:` för arbetare och media, `wasm-unsafe-eval` för 3D-filens avkodare | 3, 6 |
| 5.0, PR 6a, 6b | Tabell (6a). Dialog och kvitto (6b) | 4b, 5 |
| 5.1 F3, F12 | `prov/klick` med webbläsarens beroende (F3) och CI-jobbet (F12) | 1 |
| 5.1 PR 3a | En låst scen av slaget *stillbild*, inläst av startinnehållet | 2b |
| 5.1 F6 | Det tomma paketet `spel/blackjack/klient`, `kontrakt/hand.ts` | 0 |
| 5.1 F7, `innehall/scener/lagring.ts` | `lasPublikScen(db: Las, sceneId, version, adress): Promise<Bordsscen \| null>`: dealerslag, filadresser, stillbild och bordets mått. Aldrig person, underlag eller rättighet | 3, 6 |
| 5.1 PR 6a | `klient/valj-rorelse.ts` med `momentUr(presentation, lage)`. Studions provrunda behöver den först, och spelet ska räkna samma moment. En ägare | 6 |
| 5.1 PR 6a, `visning/scen3d` | `skapaUppspelare({ element, scen, niva, farger, fel }): Uppspelare` med `klar`, `forbered`, `spela`, `kort`, `lagg`, `vidPlatser`, `avbryt`, `paus`, `stang`, samma för docka och film. `vidPlatser(cb)` ger de sju platsernas läge på skärmen, så att HTML-rutorna följer kameran | 6 |
| 5.1 PR 5a | En neutral docka under telefonens gräns (100 000 trianglar, 3 MB) i en låst scen | 6 |
| 5.1 PR 3a | Bakgrunderna, borden och de låsta scenernas filer i lagringen. Webben får redan läsa dem | 6b |
| 5.1 F7, `innehall/scener/lagring.ts` | Läsningen av valen, bredvid `lasPublikScen`: dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig med bild (ledarens avgörande 30 december). Samma läsning som *Nytt spel* använder (5.3 PR 3a). Spelets meny tar bara bakgrunder och bord ur den. Den heter `lasBolagsval(db, operatorId, adress)` (F7, inne) | 6b |
| 5.1 A och PR 8 | Telefonprovet av film (klart på dator, återstår på telefon), sedan den neutrala filmdealern | 7 |

### Det den här delen ger andra

| Till | Vad | PR |
|---|---|---:|
| 5.3, 5.1 | Startprogrammet i `prov/klick` med spelserver och kanal, ovanpå webben och databasen från 5.0 PR 2b | 1 |
| 5.3 | Demokommandot: provbolaget, provspelaren, tilldelade scener och ett utlagt spel | 2b |
| 5.3 PR 1 och 3a | `lobbyadress(slug)`, `delar/spelkort.tsx`, `delar/spelbild.tsx` | 2 |
| 5.1 PR 6a | `klocka.ts` och `regler.ts` i `spel/blackjack/klient` | 0 |

**Demokommandot (PR 2b)** ligger i `prov/klick/demo.ts` och går genom de vanliga dörrarna med rollen `webb`, aldrig med egen SQL. Förlagan är etapp 4:s skript i `prov/hand`.

| Det gör | Med dörren |
|---|---|
| Tar provkontona och provbolaget ur 5.0 PR 2b, eller skapar dem | `skapaBolag`, `bjudIn`, `valjLosenord` |
| Registrerar en provspelare | `registreraSpelare` |
| Tilldelar scenerna till Scout och provbolaget | `tilldelaScen` |
| Lägger ut ett spel hos provbolaget och ett hos Scout, med nivån *Mellan* | `skapaSpel`, `provaRegler`, `provaScen`, `publiceraVersion`, `sattLage` |

Lösenord skrivs in vid körningen, aldrig i en fil eller ett argument. Kommandot kan köras om utan att något läggs dubbelt. När 5.1 PR 5a är inne körs det igen och spelen får de riktiga scenerna. Ägaren har sagt ja till provkonton och två demospel i molnets databas (29 december). Ledaren säger till när det körs.

## 5. Prov

**S** = ska ses falla en gång innan det räknas.

### Utan webbläsare

| Vad | Prov |
|---|---|
| Bilden stoppar inget | **S** Uppspelare som aldrig svarar, kastar, svarar för sent eller två gånger. Alla knappar, kort och utfall kommer på klockans tid |
| Samma händelser, tre bilder | **S** En inspelad runda genom platt bord, påhittad docka och påhittad film ger samma kort på samma tider |
| Komma ikapp | **S** Anslut vid varje händelse i en hel runda. Bordet är lika med bordet hos den som satt med från början |
| Pengar | **S** Uteblivet svar, 503, avbrott och dubbeltryck ger ett kommando-id och samma byte. Klienten räknar aldrig ut ett saldo |
| Netto | **S** Vunnen hand med större förlorad sidoinsats är ingen vinst. Försäkring räknas med |
| Aldrig för tidigt | **S** Utfall, dealerns andra kort och ny summa före sin tid finns inte i `bordsvy` |
| Dolt kort | **S** Ett läge med dealerns dolda kort kastas och visas aldrig. Valet av rörelse är lika för två olika dolda kort |
| Delning | Sju platser. Två grannar delar till fyra, hand 1 sist. Inget liggande kort byter plats |
| Långa händer | Kort 8 och senare, dealern med tolv kort: varje valör syns i `bordsvy` |
| Anslutning | Aldrig bakåt, aldrig repris, okänt meddelande hoppas över, 1008 med varje skäl, budget och *Återanslut* |
| Lobbyn | Tomt, fel och okänt ger tre olika svar. Bolag A:s lobby nämner aldrig bolag B |
| Bordssidan | Okänt, flyttat, pausat, fel bolag, utloggad. Id och version i adressen ändrar inget |
| Scenen går inte att läsa | **S** Rollen `webb` förlorar läsrätten på `studio.scene_versions` i provdatabasen. Bordssidan svarar ändå, med bordets id och ett platt bord |
| Speltyper | `spelklienter.ts` mot mapparna `spel/*/klient`, åt båda håll |
| Spelarens val (PR 6b) | **S** Listan innehåller bara bakgrunder och bord ur scener som spelets bolag har tilldelats, aldrig ett annat bolags. Utan sparat val visas det bolaget valde för spelet, och ett sparat val som inte finns i listan ger samma sak. Med en filmdealer finns bara bord i samma form. Dealern finns aldrig i listan. Valet ändrar inget läge, ingen knapp och inget utfall |
| Bygget (PR 4a) | **S** Med `VERCEL_ENV=production` och utan spelserverns inställningar stannar webbens bygge. I alla andra lägen går det |
| Texter | Varje felkod har text på två språk. Typen fäller en som saknas |
| Riktig server (`prov/hand`) | De 17 kommandofallen. En hel hand med två klienter där en tappar nätet mitt i given. Saldo, journal och kvitto stämmer |
| **En rörelse ändrar aldrig pengar** (`prov/hand`, PR 6) | **S** Samma hand med samma frö körs två gånger mot den riktiga spelservern: en gång med fungerande klippval, en gång där `momentUr` och uppspelaren kastar vid varje moment. Saldo, journal, avräkning och kvitto jämförs rad för rad. Provet ses falla genom att klientens kommando får vänta på klippet |

### Med webbläsare (datorns installerade Chrome i CI, eftersom den fria varianten saknar H.264)

| Vad | PR |
|---|---:|
| Från `/` till bolagets lobby och ett bord, utan konto | 2 |
| Från lobbyn till *Historik* med två tryck, och ut igen | 5 |
| Till bordet med ett nytt konto, och tillbaka till samma bord | 3 |
| En hel hand med tryck, en med bara tangentbord | 4a |
| Historiken mot fixturens rader. Den spelade handen mot historiken provas av den av PR 4a och 5 som går in sist | 5, 4a |
| 3D-filen blockerad, trasig, och grafiken borttagen mitt i given: handen går klart | 4a, 6 |
| Omladdning och 10 s utan nät mitt i en runda | 4a |
| 320, 390, 860 och 1280 px: inga rutor under 44 px, inget överlappar, sju platser syns | 3, 4a |
| Fokus stannar när bordet ritas om (4a). Paus öppnar med fokus på *Avbryt* (4b) | 4a, 4b |
| Kontrast 4,5:1 och 3:1, tvingade färger, mindre rörelse, 200 % text | 4b |
| Konsolen är tom under CSP, med 3D och film igång | 6, 7 |
| Samma hand med docka och film. Filmen görs av webbläsarens egen kodare i provet | 7 |
| Byt bakgrund och bord under *Mer*, ladda om, och valet ligger kvar. Handen går klart under bytet | 6b |

### Kräver en riktig telefon

| Vad | Godkänt när | PR |
|---|---|---:|
| Platt bord, iPhone och enkel Android | En hand spelas med tummen utan feltryck, stående och liggande | 4a |
| Docka | Minst 30 bilder per sekund i läget *enkel*, annars byter bordet själv till stillbild. Bordet spelbart innan dockan syns | 6 |
| Värme och batteri | 15 minuters spel utan att bildtakten faller under gränsen | 6 |
| Film med genomskinlighet, två element | Som leverans A, nu i det riktiga bordet | 7 |
| Samtal in, låst skärm, byte från wifi till mobilnät | Bordet kommer ikapp utan omladdning | 4a |

En telefon med strypt processor på datorn räcker inte: grafikkretsen stryps inte.

## 6. Leveranser i ordning

Rader med prov, skattade. Gränsen är 1 500 rader per PR. *(Ersatt 31 december: se [protokollet](../PROTOKOLL.md), Beslut, nummer 13 från den kvällen.)*

| PR | Namn | Det man ser | Beror på | Rader (skattat) |
|---:|---|---|---|---:|
| 0 | Förarbete, syns inte | De rena filerna `avbryt`, `genvagar`, `klocka`, `regler`, `netto`, `kommandon` och `vanta` med sina prov | 5.1 F6 och kontraktets typer ur etapp 4 steg 6 (dess del 0) | 600 |
| 1 | Provet som klickar, syns inte | Ett kommando startar hela spelet lokalt, med spelserver och kanal | Etapp 4 steg 7, 5.0 PR 3a, 5.1 F12 | 450 |
| 2 (inne, #1387) | Lobbyn | Välj bolag och bord utan konto. Bolagets egen lobby på `/<bolag>`. Huvudet med namn, saldo och meny | 5.0 PR 2b och etapp 4 steg 5, som är inne | 1 100 |
| 2b | Demospelet | Ett riktigt spelbord i lobbyn, hos provbolaget och hos Scout. En provspelare att logga in som | 5.0 PR 2b, 5.1 PR 3a, etapp 4 steg 3 och 5, och `provaRegler` (B10) | 500 |
| 3 | Bordet syns | Öppna ett bord och se rutor, kort, summor och klocka när andra spelar. Kommer ikapp och ansluter igen. `spelklienter.ts` | 0, **1**, 5.0 PR 3a, 5.1 F7, etapp 4 steg 6 och 7 | 1 500 |
| 4a | **Första handen** | Ta plats, satsa, ta kort, stanna, se utfallet och lämna, på dator och telefon, helt utan 3D. Webbens produktionsbygge stannar när `VERCEL_ENV` är `production` och spelserverns inställningar saknas | 3 | 980 |
| 4b | Hela spelet | Dela, dubbla, försäkra, sidoinsats, paus och fullt bord | 4a, 5.0 PR 6b | 700 |
| 5 | Profil och historik | Se saldo och rundor, byta namn och språk, logga ut | 5.0 PR 3a, 6a och 6b, etapp 4 steg 3 (B7, B9) och 5 (D9) | 600 |
| 6 | Dockan delar | Neutral docka i 3D vid samma bord. Faller den blir bordet platt. `Dealerbild` byggs så att bakgrund och bord kan bytas utan ny scenversion | 4a, 5.1 PR 6a | 900 |
| 6b | Bakgrund och bord | Spelaren byter bakgrund och bord under *Mer*, bland det som finns i bolagets tilldelade scener. Förvalet är det bolaget valde för spelet. Listan läses med samma läsning som *Nytt spel* (5.1 F7). Valet ligger kvar i webbläsaren. Ingen ny tabell | 6, 5.1 F7 | 350 |
| 7 | Filmen delar | Samma hand med filmdealer. Ny scen byter vid nästa runda | 6, 5.1 PR 8 | 700 |

Summa omkring 8 400 rader (skattat). Går PR 3 över 1 500 läggs bordssidan på servern för sig och klienten för sig.

**Byggspärren i PR 4a** är godkänd (ledarens avgörande 30 december) och gäller spelserverns två inställningar, `SPELSERVER_ADRESS` och `INGRESS_HEMLIGHET`. Den gamla koden stoppade produktionsbygget när spelserverns adress saknades, och etapp 4 steg 7 a lämnade spärren hit. Den går in med första handen, för från den leveransen tar bordet insatser. De två krävs då i produktionen, tillsammans med `PUBLIK_ADRESS`, som redan krävs. Stannar bygget ligger den förra utläggningen kvar. Ledaren ser att inställningarna är satta i webbens projekt före mergen. Omkring 30 rader med prov (skattat).

**Första handen på webben** kräver att spelservern finns på Render. Ägarens ja (30 december) täcker tjänsten `spelserver`, som är en webbtjänst, dess miljövariabler och den första utrullningen, som en åtgärd. Ledaren säger till innan, när etapp 4 steg 7 rullas ut. Senare ändringar kräver ett nytt ja. Lokalt går handen att spela ändå.

**Samtidigt**

| När | Vad |
|---|---|
| Före etapp 4:s sista steg | 0. Filerna behöver bara kontraktets typer |
| Efter 5.0 PR 2b | 2. Sedan 2b, när `provaRegler` finns |
| Efter 5.0 PR 3a | 1 och 5. Sedan 3 efter 1 |
| Efter 4a | 4b och 6. Olika filer |
| Efter 6 | 6b och 7. Olika filer |

**Så krockar de inte**
- PR 2 äger `delar/spelkort.tsx`, `delar/spelbild.tsx` och `delar/spelarhuvud.tsx`. PR 3 äger `[bolag]/[spel]/[spelbord]/` och `spelklienter.ts`.
- PR 3 lägger tomma `Konsol.tsx` och `Dealerbild.tsx`. PR 4a fyller den första och 4b lägger sina delar i `Delning.tsx`, `Forsakring.tsx` och `Mer.tsx`. PR 6 fyller den andra. `Spelbord.tsx` ändras då inte.
- PR 6b lägger sitt menyval i egna filer, `utseendeval.ts` och `Utseende.tsx`, och läser listan i en egen fil bredvid bordssidan. `Mer.tsx` och `Dealerbild.tsx` ändras bara på raden som tar emot valet.
- Nya sidor lägger en rad var i `sidor.ts`, som 5.0 äger. Varje sida har sin egen textfil.

**Etappens "klart när"**

| Krav | Uppfylls av |
|---|---|
| Spelaren spelar en hand på dator och telefon | 4a |
| Neutral docka i 3D | 6 |
| Spelbart med 3D-filen blockerad | 4a, provat igen i 6 |
| En rörelse som saknas ändrar aldrig utfall eller saldo | 6 |
| Chefen ser rätt belopp | 4a och förplan 5.3 PR 4 |
| Spelaren byter bakgrund och bord, och dealern är densamma | 6b |

**Kan strykas utan att etappen faller:** scenens byte mitt i ett besök, och *Alla mina rutor*. **Bara ägaren kan stryka** filmen vid spelarens bord (PR 7) och valet av bakgrund och bord (PR 6b), eftersom han bad om dem.

## 7. Risker, och det som lämnas till etapp 6

Sannolikhet (S) och påverkan (P) är skattningar, 1 till 5. Sorterat efter produkten.

| Risk | S | P | S × P | Motmedel |
|---|---:|---:|---:|---|
| En riktig telefon klarar inte dockan | 3 | 5 | 15 | PR 4a är helt spelbar utan. Tre lägen: telefon, enkel, stillbild |
| Ett svar försvinner efter commit och spelaren satsar igen med nytt id | 3 | 5 | 15 | Ett kommando i taget, samma id, ingen ny insats förrän svaret är känt |
| Väntan på bilden smyger tillbaka in i låsningen när PR 6 kopplar dockan | 3 | 4 | 12 | `bordsvy` tar inte emot uppspelaren. Provet med uppspelaren som aldrig svarar körs i varje PR |
| Fokus, uppläsning eller spärren mot dubbeltryck tappas när vyn skrivs om | 4 | 3 | 12 | Står som egna webbläsarprov i PR 4a |
| Demospelet ligger kvar i lobbyn när riktiga bolag kommer in | 3 | 2 | 6 | Bolaget heter *Provbolaget*, och chefen kan pausa och ta bort spelet från 5.3 PR 6 |
| Två grannar delar till fyra händer och korten får inte plats på 390 px | 4 | 3 | 12 | Min hand visas stor i mitten, de andra som summor. Provas i PR 3 |
| Tre planer bygger i samma app och äger samma fil | 4 | 3 | 12 | Ägare per fil i avsnitt 3 och 6 |
| Händelsernas form ändras när dockan kopplas in | 4 | 3 | 12 | En inspelad runda som gemensamt facit för alla tre bilderna |
| Säkerhetshuvudena stoppar 3D-filen, avkodaren eller filmen | 3 | 3 | 9 | Kraven i avsnitt 4. Webbläsarprovet fäller varje fel i konsolen |
| En dörr i etapp 4 byggs annorlunda än förplanen: handens nummer, händelserna eller felkoderna | 2 | 4 | 8 | PR 0 byggs mot typerna så snart steg 6 del 0 finns, och märker det innan steg 6 går in |
| Klockan i telefonen går fel, och knappen öppnar för sent | 2 | 4 | 8 | Bara skillnaden mot serverns tid används, aldrig telefonens klocka |
| Vägen tillbaka efter inloggning leder till fel ställe | 2 | 4 | 8 | En funktion och en fast lista (5.0) |
| Spelaren väljer ett bord i en annan form bakom en filmdealer, och filmen passar inte | 2 | 3 | 6 | Listan tar bara med bord i samma form när dealern är film. Eget prov i PR 6b |
| Webbläsarprovet blir långsamt eller opålitligt | 3 | 2 | 6 | Gemensamt tak på 5 minuter för hela jobbet, också studions prov. Resten i Node |

**Inte kontrollerat:** att kanalen släpper igenom en anslutning i en förhandsversion av webben, att en webbläsare i CI ritar 3D utan grafikkort, och att bygget går med `postcss.config.json`. Provas i PR 1.

**Lämnas till etapp 6**

| Vad | Skäl |
|---|---|
| Riktiga dealrar, i docka och på film | Kräver samtycke och studions steg 1 till 3 |
| Spara, låsa och byta scen från studion | Studions egen etapp |
| En ändrad scen följer med i alla spel vid nästa runda | Samma transaktion som ger scenen en ny version skriver en ny spelversion per spel. Byggs med *Lägg ut*, omkring 80 rader med prov (skattat). Etapp 5 sparar inga scener, så inget kan ändras än |
| Bolaget skapar en egen dealer | Senare, inte i etapp 5 (ägarens svar 30 december). *Skapa dealer* öppnas för bolagets utvecklare, och en egen dealer är en scen som bara det bolaget är tilldelat. Kommer efter 6.8 |
| Egna tider per scen för `lead_ms` och `card_ms` | Förplan 5.1 F8, som är inne, har bytt kontraktets provtal mot räknade tal, och det räcker för etapp 5 |

**Senare, utan etapp**

| Vad | Skäl |
|---|---|
| Glömt lösenord för spelare | Spelaren har ingen e-post. Chefen sätter ett nytt |
| Musik | Ingen har bett om den |
| Skobevis för spelaren | Chefen har det |
| Chatt, tal, roulette | Egna moduler om de kommer tillbaka |
