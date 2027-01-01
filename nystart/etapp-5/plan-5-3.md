# Etapp 5, steg 3: bolagets yta och chefens översikt (förplan)

**Slutsats.** Åtta PR:er och en liten uppföljning ger bolaget tre menyval (Spel, Rapport, Team) och chefen tre (Översikt, Bolag, Konton). Efter den första kan fyra byggas samtidigt. Skal, inloggning och knappar kommer från förplan 5.0. Allt går att klicka igenom med provkonton, innan mejlet är påslaget. Tre små saker är kvar att lägga till i etapp 4 (avsnitt 4). Det som kan stoppa är scenen: *Nytt spel* (PR 3a) väntar på de tre låsta scenerna i förplan 5.1 PR 5a.

> **[dorrar-5.md](dorrar-5.md) gäller före den här planen.** Texten är rättad mot de tre andra förplanerna i etapp 5 och mot etapp 4:s `dorrar.md`, som den såg ut 29 december 2026 klockan 21.44. Rättad efter tre granskningar 29 december; `slut-5.json` säger vad som ändrades och varför.

| Mått | I dag | Nytt | Slag |
|---|---:|---:|---|
| Menyval för bolaget | 8 | 3 | mätt / räknat |
| Sidor för bolaget | 8 vyer och 5 flikar per spelbord | 6 | mätt / räknat |
| Sidor för chefen, utan studions och inloggningens | 12 | 9 | mätt / räknat |
| Val för att lägga ut ett spel | går inte i dag | 6, alla förifyllda: dealer, bakgrund, bord, namn, språk och gräns | läst / räknat |
| Klientfiler som skickar ändringar | 8 | 1 | mätt / räknat |
| Rader i flyttlistan | – | 110 | räknat |

Skriven 29 december 2026 mot commit `09a3002b`, flyttlistan, målbilden, läsarnas underlag och förplanerna för etapp 4 (steg 3, 4, 5 och 7). Koden är läst, inte körd. Sidor, inloggning och utseende följer förplan 5.0 (`plan-5-0.md`). Förplanerna för scenytan (`plan-5-1.md`) och spelaren (`plan-5-2.md`) kom samtidigt, och texten är stämd mot dem.

## 1. Vad delen levererar, och vad ägaren kan se och klicka på när den är klar

| Vem | Kan göra | Kan inte göra |
|---|---|---|
| Bolagets administratör | Välja dealer, bakgrund och bord, ge spelet namn, språk och gräns och publicera. Pausa och öppna. Se rapporten. Bjuda in läsare och stänga av dem. | Häva Scouts paus, ta bort ett spel, utse en administratör |
| Bolagets läsare | Se spel, rapport och team | Ändra något |
| Chefen | Se insats, utbetalning, resultat, rundor och aktiva spelare per bolag och valuta. Skapa bolag, se och ta bort bolagets scener, sköta team, öppna, pausa och ta bort spel, spärra spelare, bjuda in personal, se om spelet fungerar och kontrollera kortleken. | Publicera, eller ändra ett bolags val |

**Klickprovet när allt är inne**

1. Logga in med provkontot för Scout, välj *Chef*. Skapa ett bolag och lägg till en scen i dess lista.
2. Logga in med provkontot för bolaget. Det är administratör i både Provbolaget och Scout, så listan *Välj bolag* kommer först.
3. Tryck *Nytt spel*: allt är ifyllt. Välj dealer; bakgrund och bord följer scenen tills du byter dem. Tryck *Publicera*.
4. Öppna bolagets lobbyadress i ett privat fönster. Spelet ligger där.
5. Spela en hand (bordets klient). Ladda om chefens översikt: handen syns med rätt belopp i rätt valuta.
6. Pausa spelet som chef. Det försvinner ur lobbyn, och bolaget ser *Pausat av Scout* utan knapp för att öppna.

Provkontona kommer ur 5.0 PR 2b och demospelen ur 5.2 PR 2b. Inget steg kräver mejl. Att bjuda in en riktig person kräver det.

### Avgöranden

| # | Val | Skäl |
|---|---|---|
| 1 | Ett Scoutkonto går aldrig in i bolagets yta. Chefen ser samma tal på bolagets sida under *Bolag*. | I dag bär kundens yta länkar och undantag för intern personal. Då räcker en kaka per yta. Samma val som i 5.0. |
| 2 | Bolagets inbjudan har inget rollval. Den som bjuds in blir läsare. | Etapp 4 låter inte bolagets administratör utse en annan. Ett rollval skulle ha ett enda svar. Texten säger att Scout lägger till fler administratörer. |
| 3 | Chefens inbjudan till ett bolag har två roller. Förval: administratör för den första, sedan läsare. | Som i dag (`defaultInviteRole`) |
| 4 | Tilldelningen är inget eget steg. Den följer av att utvecklaren trycker *Lägg ut* i studions steg 5 och väljer ett eller flera bolag, med Scout förvalt. Chefens lista på bolagets sida visar scenerna och tar bort dem. **Tills steg 5 finns (etapp 6)** har listan också *Lägg till*, och chefens vy behåller rätten `scen.tilldela`. | Regel 2 om scen och bolag. Samma konto har båda vyerna, så två steg var ett för mycket. *Lägg till* är ledarens avgörande 30 december: utan knappen kan inget nytt bolag publicera i etapp 5. Knappen tas bort när *Lägg ut* finns. Underlag: [scen-och-bolag](../malbild/scen-och-bolag.md) |
| 5 | *Ny spelare* i chefens yta byggs inte. | Spelaren registrerar sig själv på Scouts eller bolagets adress. Etapp 4 har ingen dörr för det, och det vore en väg till med startkredit. |
| 6 | Sökpaletten byggs inte. | Tre menyval behöver ingen. Två av de fem felvända kopplingarna i flyttlistan försvinner med den. |
| 7 | Inget diagrambibliotek. Dagens staplar ritas med vanlig SVG. | Ett diagram med högst 30 staplar motiverar inte ett nytt beroende. Tabellen under bär samma tal. |
| 8 | Period och valuta ligger i adressen, och servern räknar. | Webbläsaren får då aldrig plånbokens kod (regel 7), och en länk visar samma tal för alla. |
| 9 | Bolagets yta har ingen journal. Spelet visar *Senast publicerat* med datum. | Journalen är brus för bolaget. Chefen har den. |
| 10 | *Drift* är en enda rad på chefens översikt, inte ett menyval. | Chefen behöver veta om spelet fungerar, inte hur. Version och commit står i hälsosvaret, som utvecklaren läser. |
| 11 | Spelets adress väljs inte. Den bildas ur namnet. | Ett val mindre. Chefen och bolaget ser den färdiga adressen med *Kopiera*. |
| 12 | Vanliga sidor i stället för en samlingssida med `[[...path]]`. | En okänd adress ger då 404 utan egen kod, och 5.0:s sidlista kan prövas mot filerna. Avviker från flyttlistans rad. |
| 13 | Ingen `layout.tsx` läser uppgifter. Sidan skickar in bolagets namn, roll och meny till skalet i `delar/skal.tsx`. | Next kör inte om en layout vid varje byte av sida, så ett skydd där räcker inte. Grinden i 5.0 PR 2 nekar det. |
| 14 | Varje sida och rutt under `[bolag]` går genom ett hjälpanrop, `medBolag(ratt, gor)`. | Det kör `bolagBakom` först och lämnar ut det prövade bolaget och läsbeviset. Utan beviset svarar ingen läsning av pengar, så en glömd prövning blir ett typfel. |
| 15 | Bolaget ser märket *Demo* på en scen. Chefen ser hela meningen om rättigheter i bolagets lista över scener. | Meningen hade stått på i stort sett varje scen (148 av 215 spår och 11 till, mätt och räknat). Bolaget kan ändå inte göra något åt den. Spärren för skarp drift ligger kvar i publiceringen. |
| 16 | Scout lägger ut egna spel genom ett bolagskonto som är medlem i bolaget Scout. Ett konto kan vara medlem i flera bolag. | Scout är självt ett spelbolag i databasen, och inget hindrar ett medlemskap där (läst). Demokommandot lägger ut det första spelet åt Scout. Studions steg 5 tar över i etapp 6: hos Scout öppnas då ett spel direkt, hos andra bolag hamnar scenens dealer, bakgrund och bord bland deras val. |
| 17 | En ändrad scen följer med i alla spel som visar den, vid nästa runda. Ingen trycker en gång till. | Regel 4. Det gamla krävde ett tryck per spelbord, och planen hade flyttat samma tryck till bolaget. Ett spel kan då gå från 3D till film, och bolaget ser märket *3D* eller *Film* på kortet. När scenen får en ny version skriver samma transaktion en ny spelversion per spel, och bolagets val följer med (ledarens avgörande 30 december). Koden kommer i etapp 6, tillsammans med *Lägg ut*, för etapp 5 sparar inga scener. |
| 18 | En återkallad scen stoppar bara nya val. Publiceringen nekar ett nytt val av en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. | Regel 3. Ett spel som redan använder dealern, bakgrunden eller bordet fortsätter och kan få nya versioner, till exempel ny gräns eller nytt språk. Annars låses spelet tyst. |
| 19 | Bolagets valuta visas inte som ett val så länge allt är demokrediter. Ett nytt bolag får Scouts valuta. | Regel 3. Ett fel val stänger ute Scouts spelare och går inte att byta. Ett val med ett svar är inget val. |
| 20 | Inga versioner, id:n eller filnamn visas för bolaget eller chefen. | Regel 6. Adressen bildas ur namnet (avgörande 11), och ordet *version* läggs i ordlistan av 5.0 PR 2. |
| 21 | Bolaget väljer dealer, bakgrund och bord var för sig, med bild. Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Småval som sko och slask ligger under *Fler val*, som regel 1 säger. | Regel 3, med ny lydelse efter ägarens svar 30 december. Valen räknas ur de scener bolaget har tilldelats, med läsningen av valen i 5.1 F7. Inga nya tabeller: spelversionen får två kolumner som får vara tomma, och tomt betyder scenens egen (etapp 4 steg 5 del D). Senare, inte i etapp 5, kan bolaget skapa en egen dealer. |

## 2. Skärmar, en rad var

Alla nya sökvägar ligger i `ytor/webb`. `G/` är gamla koden `apps/admin/`, `cas/` är casino. Games har inga sidor för bolag eller chef (sökt, inga träffar), så därifrån kommer inget.

### Bolagets yta, `app/spelbolag/`

| Skärm | Vad | Flödets förlaga (gamla koden) | Utseendets förlaga (casino) | Ny plats |
|---|---|---|---|---|
| Välj bolag | Bara vid fler än ett bolag; annars direkt in. Provkontot har två | `G/components/partner/partner-workspace.tsx` | `cas/visningen/components/ui/item.tsx` | `page.tsx` |
| **Spel** (start) | Lobbyadress med *Kopiera*. Ett kort per spel: stillbild, namn, *Öppet* eller *Pausat*, märket *3D* eller *Film*, rundor 7 dagar. Knapp: *Nytt spel* | `G/components/partner/views/rooms.jsx` | `cas/visningen/components/borden-vy.tsx:86-125` (kortet) | `[bolag]/page.tsx` |
| **Nytt spel, Ändra spel** | Tre rader med bilder: dealer, bakgrund och bord, med märket *Demo*. Scenen är förvalet: den som väljer en dealer får scenens bakgrund och bord tills valet ändras. Sedan namn, språk och gräns, alla ifyllda. Kortet i lobbyn bredvid, som spelaren ser det. Knapp: *Publicera* | `G/components/table-card.tsx`, `G/lib/rooms/table-card.mjs` | `cas/visningen/components/spelbolag-vy.tsx:96-111` (valrader), `cas/studion/sidor/components/ui/` | `[bolag]/nytt/page.tsx`, `[bolag]/spel/[spel]/page.tsx` |
| **Rapport** | Insats, utbetalning, resultat, rundor. Staplar per dag. Tabell per spel. 7 eller 30 dagar | `G/components/partner/views/reports.jsx`, `report-figures.mjs` | `cas/visningen/components/spelbolag-vy.tsx:69-81` (talraden) | `[bolag]/rapport/page.tsx` |
| **Team** | Namn, roll, läge. Bjud in, stäng av, släpp in | `G/components/partner/views/team.jsx` | `item.tsx` | `[bolag]/team/page.tsx` |

Förval för ett nytt spel:

| Fält | Förval |
|---|---|
| Dealer | Dealern i den senast tilldelade scenen; den enda om det bara finns en |
| Bakgrund och bord | Scenens egna, tills bolaget byter dem |
| Namn | Scenens namn |
| Språk | Språket i bolagets senaste spel, annars svenska |
| Gräns | *Mellan*, 5 till 2 000 (läst i `packages/presentation/contracts/room-game-config.mjs:7-8`). De andra är *Låg*, 1 till 500, och *Hög*, 100 till 25 000. |

### Chefens yta, `app/chef/`

| Skärm | Vad | Flödets förlaga (gamla koden) | Utseendets förlaga (casino) | Ny plats |
|---|---|---|---|---|
| **Översikt** (start) | Fyra tal med förändring, aktiva spelare, andel från Scouts spelare. Tabell per bolag, störst insats först. *Väntar*. En rad om spelet fungerar. Rutorna finns med streck från 5.0 PR 3a | `G/components/partner/views/overview.jsx`, `G/components/admin/admin-overview.mjs` | Talraden, `cas/studion/sidor/components/ui/Section.tsx` | `page.tsx` |
| **Bolag** | Namn, läge, öppna spel, resultat 7 dagar. Knapp: *Nytt bolag* | `G/app/admin/companies/page.tsx` | `item.tsx` | `bolag/page.tsx` |
| Nytt bolag | Namn och adress (ur namnet). Valutan är Scouts och visas inte som ett val så länge allt är demokrediter | `G/components/admin/company-new-form.tsx` | `TextField.tsx`, `Select.tsx` | `bolag/nytt/page.tsx` |
| Bolaget | Samma rapport som bolaget ser, plus andel från Scouts spelare. Spelen med öppna, pausa, ta bort. Scenerna bolaget har fått, med *Ta bort*, och *Lägg till* tills studions steg 5 finns | `G/app/admin/companies/[id]/page.tsx`, `reports.jsx` | `borden-vy.tsx` | `bolag/[bolag]/page.tsx` |
| Bolagets team | Som bolagets, men med rollval | `G/components/admin/company-team-panel.tsx` | `item.tsx` | `bolag/[bolag]/team/page.tsx` |
| Bolagets inställningar | Namn. Stäng bolaget tills vidare. Journal. Ta bort | `G/components/admin/company-settings-cards.tsx` | `Section.tsx`, `Dialog.tsx` | `bolag/[bolag]/installningar/page.tsx` |
| Kontrollera kortleken | Nås från bolagets spel. En rad per kortlek med ett svar i klartext, och en fil att hämta | `G/app/admin/system/page.tsx:53-69` | `item.tsx` | `spelintegritet/page.tsx` |
| **Konton**: Spelare | Namn, bolag, saldo, läge. Sök. Sidopanel: senaste händelser, spärra, nytt lösenord, stäng för gott | `G/app/admin/accounts/page.tsx` | `Dialog.tsx` (sidopanelen) | `konton/page.tsx` |
| **Konton**: Personal | Bjud in, skicka mejlet igen, ta bort | `G/app/admin/accounts/personal/page.tsx` | `item.tsx` | `konton/personal/page.tsx` |

**Drift är en rad:** *Allt fungerar*, eller *Spelet svarar inte. Kontrollerat 14.20*. Hälsosvaret säger inte sedan när, så raden lovar det inte. Version, commit och vilken del det gäller står i hälsosvaren. Kostnader hos leverantörerna visas inte; det kräver deras nycklar.

**Kontrollera kortleken svarar med ett av fyra:**

| Läget i svaret | Texten |
|---|---|
| `verified` | *Kortleken stämmer. Den låstes innan första kortet delades.* Knapp: *Hämta underlaget* |
| `open` | *Kortleken används just nu. Den går att kontrollera när den är slut.* |
| `incomplete` | *Underlaget är inte komplett, så kortleken går inte att kontrollera* |
| `failed` | *Kortleken stämmer inte. Hör av dig till utvecklaren* |

### Ord på skärmen

| Används | Används inte |
|---|---|
| Spel, scen, språk, gräns, öppet, pausat | Spelbord, paket, tilldelning, materialval, insatsprofil, revision, version |
| Insats, utbetalning, resultat | Netto, omsättning, ledger |
| Administratör, läsare | Behörighetskoder och konto-id |
| *Demo* för bolaget. För chefen, i bolagets lista över scener: *Rättigheterna till rörelserna är inte klara. Får bara användas med demokrediter.* | `unclear` |
| *Kontrollera kortleken* | Skobevis, åtagande, spelintegritet |

Orden till höger läggs i den gemensamma ordlistan (`visning/utseende/ordlista.ts`, 5.0 PR 1), som ett prov läser. Ordet *version* kommer med 5.0 PR 2. Chefens knappar heter därför *Lägg till* och *Ta bort*, aldrig *Tilldela*.

En rad överst i rapporten och översikten säger *Allt spel är med demokrediter.* Den stryks den dag det inte stämmer.

## 3. Rad för rad ur flyttlistan

Alla 110 rader i "Etapp 5, steg 3", och sist tre rader som etapp 4 lämnar hit. Förkortningar: `A/` = `apps/admin/components/admin/`, `C/` = `apps/admin/components/`, `L/` = `apps/admin/lib/`, `S/` = `apps/admin/app/`, `T/` = `apps/admin/test/`. Nya platser räknas från `ytor/webb/`. PR **5.0** betyder att förplan 5.0 bygger filen; raden står här för att listan ska gå jämnt ut, och ska inte byggas två gånger. **Utgår** betyder att raden inte ger någon ny fil, med skälet bredvid.

### Delat av bolag och chef

| Gammal fil | Ny fil | Sätt | PR | Vad som är facit |
|---|---|---|---:|---|
| `L/partner-words.mjs` | `texter/spelbolag/<sida>.ts`, `texter/chef/<sida>.ts` | skriv om | 1 | Två roller, tre lägen för en medlem. En fil per sida, så att två PR:er aldrig skriver i samma |
| `L/ui-server.ts` | `sida.ts` | skriv om | 5.0 | 401 till inloggningen, 403 stannar. Prövningen är `provaSida()` i `grund/konton`. |
| `C/partner/partner-copy.mjs` | `texter/spelbolag/<sida>.ts`, menyn ur `sidor.ts` | skriv om | 1 | Menyn filtreras med `VYNS_RATT` ur `grund/bolag/behorighet` |
| `C/partner/partner-navigation-guard.mjs` | `delar/osparat.ts` | bind om | 5.0 | Osparat arbete ger en fråga, en gång |
| `A/leave-guard.tsx` | `delar/osparat.ts` | skriv om | 5.0 | Vakten släpper före sidans egen växling |
| `A/use-leave-guard.ts` | `delar/osparat.ts` | skriv om | 5.0 | Fråga vid klick på en länk |
| `C/partner/partner-session-actions.tsx` | `delar/utloggning.tsx` | skriv om | 5.0 | En obekräftad utloggning visas som fel |
| `L/partner-session-actions.mjs` | `delar/utloggning.tsx` | skriv om | 5.0 | Sidan lämnas aldrig efter en halvgjord utloggning. En kaka i stället för två. |
| `C/partner/partner-session-actions.module.css` | – | utgår | 5.0 | Utseendet kommer ur `visning/utseende` |
| `C/portal/portal-shell.tsx` | `visning/utseende` (Skal) | skriv om | 5.0 | Menyn i telefon, aktuell sida märkt |
| `C/portal/portal.css` | – | utgår | 5.0 | Regeln om minskad rörelse finns i `visning/utseende` |
| `C/portal/ui.tsx` | `visning/utseende`, också `belopp.ts` | skriv om | 5.0 | Ett oläsbart tal blir ett streck, aldrig noll |
| `C/portal/form.tsx` | `visning/utseende` (Bekräfta) | skriv om | 5.0 | Dialogen är låst medan åtgärden körs, och följden står i den |
| `C/portal/form.css` | – | utgår | 5.0 | Som ovan |
| `C/portal/portal-toaster.tsx` | `visning/utseende` | utgår | 5.0 | Casinos toast ersätter |
| `C/portal/command-palette.tsx` | – | utgår | – | Avgörande 6 |
| `C/portal/command-palette.css` | – | utgår | – | Avgörande 6 |
| `C/portal/palette-items.mjs` | – | utgår | – | Avgörande 6 |
| `C/portal/charts.tsx` | `delar/dagsstaplar.tsx` | skriv om | 4 | Tomma dagar syns |
| `C/partner/views/overview-visuals.tsx` | `delar/dagsstaplar.tsx`, `delar/forandring.tsx` | skriv om | 4 | Tecken och pil, inte bara färg. En axel. |
| `C/partner/views/overview-visuals.css` | – | utgår | 4 | Som ovan |
| `C/partner/views/report-figures.mjs` | `delar/rapport.ts` | bind om | 4 | En valuta i taget, största insats först, ingen förändring utan period före. Hela ören. |

### Bolagets yta

| Gammal fil | Ny fil | Sätt | PR | Vad som är facit |
|---|---|---|---:|---|
| `S/partner/[[...path]]/page.tsx` | En sida per vy under `app/spelbolag/[bolag]/`, och `delar/med-bolag.ts` | skriv om | 1 | Prövningen sker i sidan, aldrig i en layout. Avgörande 12, 13 och 14 |
| `C/workspace-surface-page.tsx` | `sida.ts` | skriv om | 5.0 | Servern nekar innan data läses |
| `L/partner-data.mjs` | sidorna i `app/spelbolag/[bolag]/` | skriv om | 1 | Bara det egna bolaget, och bara det rollen får se |
| `C/partner/partner-operator-workspace.jsx` | `delar/skal.tsx` (5.0), som sidan fyller | skriv om | 1 | Byte av bolag ritar om allt. Nekad vy: en mening och en knapp |
| `C/partner/partner-workspace.tsx` | `app/spelbolag/page.tsx` | bind om | 1 | Bara kontots egna bolag |
| `C/partner/partner-workspace-context.mjs` | – | utgår | 1 | Sidan läser på servern, så det finns inget främmande svar att avvisa. Kravet blir ett prov av läsningen. |
| `packages/navigation/partner-navigation.mjs` | `sidor.ts` | skriv om | 5.0 | Menyn följer servern |
| `C/partner/views/rooms.jsx` | `app/spelbolag/[bolag]/page.tsx`, `bolagsspel.tsx` | skriv om | 1 | Borttagna och främmande spel visas aldrig. Heter inte `spelkort`: det är lobbyns kort i `delar/` (5.2 PR 2) |
| `C/partner/views/partner-views.css` | – | utgår | 1 | Utseendet kommer ur `visning/utseende` |
| `L/rooms/partner-room-selection.mjs` | `app/spelbolag/[bolag]/spel/[spel]/page.tsx` | skriv om | 3b | En trasig eller främmande länk ger 404 och öppnar aldrig ett annat spel |
| `L/rooms/partner-room-selection.d.mts` | – | utgår | 3b | Typfil |
| `C/table-card.tsx` | `app/spelbolag/spelval.tsx` | skriv om | 3a | Ett val som inte längre finns sägs rent ut |
| `C/table-card.css` | – | utgår | 3a | Som ovan |
| `C/table-card-flow.mjs` | `delar/skicka.ts`, `app/spelbolag/spelval.ts` | skriv om | 3a | Ett okänt svar är aldrig lyckat |
| `C/table-card-flow.d.mts` | – | utgår | 3a | Typfil |
| `L/rooms/table-card.mjs` | `app/spelbolag/spelval.ts` | skriv om | 3a | Språk, gräns, och stoppet före sändning med orsak |
| `L/rooms/table-card.d.mts` | – | utgår | 3a | Typfil |
| `L/rooms/room-game-config-client.mjs` | `delar/skicka.ts` | skriv om | 3a | Kvittot prövas mot bolag, spel och val |
| `L/rooms/room-game-config-client.d.mts` | – | utgår | 3a | Typfil |
| `S/api/partner/[...action]/route.ts` | `app/api/spelbolag/[bolag]/…/route.ts`, fem rutter | skriv om | 2, 3a, 3b | En rutt per ansvar, alla `skyddad()` med `medBolag` |
| `C/partner/views/overview.jsx` | `delar/valutavaxel.tsx` | skriv om | 4 | Bara valutaväxeln; resten går upp i Spel och Rapport |
| `C/partner/views/reports.jsx` | `app/spelbolag/[bolag]/rapport/page.tsx`, `delar/rapportvy.tsx` | bind om | 4 | Samma vy för bolaget och för chefens sida om bolaget |
| `C/partner/views/team.jsx` | `delar/teamvy.tsx`, `app/spelbolag/[bolag]/team/page.tsx` | bind om | 2 | Bekräftelse med följd. Ingen e-post i listan |
| `C/partner/partner-team-loader.mjs` | `delar/team.ts`, `delar/skicka.ts` | skriv om | 2 | Bara det servern tillåter visas (`Medlem.far`) |
| `S/partner/login/page.tsx` | `app/logga-in/page.tsx` | skriv om | 5.0 | Ett formulär för alla. |
| `S/partner/set-password/page.tsx` | `app/logga-in/valj-losenord/page.tsx` | skriv om | 5.0 | Länkens nyckel läcker inte genom referrer |

### Chefens yta

| Gammal fil | Ny fil | Sätt | PR | Vad som är facit |
|---|---|---|---:|---|
| `S/admin/layout.tsx` | `delar/skal.tsx` | skriv om | 5.0 | Sidan prövar och skickar in namn, roll och meny |
| `L/admin-pages.ts` | `sida.ts` | utgår | 5.0 | Varje sida prövar själv och litar aldrig på layouten |
| `L/admin-reads.ts` | `delar/las.ts` | bind om | 1 | En källa per egen transaktion, med eget läsbevis. En misslyckad läsning ger `null` och sägs på sidan |
| `A/admin-shell.tsx` | `delar/skal.tsx` | skriv om | 5.0 | Skal med menyn |
| `A/admin-menu.mjs` | `sidor.ts` | skriv om | 5.0 | Undersidan hör till sin förälder i menyn |
| `A/admin-tabs.tsx` | `visning/utseende` (Flikar) | bind om | 5.0 | Flikar är länkar |
| `S/admin/companies/page.tsx` | `app/chef/bolag/page.tsx` | skriv om | 1 | – |
| `A/admin-companies.mjs` | `app/chef/bolag/bolagslista.ts` | skriv om | 1 | Läget ur databasen. Trasigt id ger 404 |
| `A/admin-companies.d.mts` | – | utgår | 1 | Typfil |
| `S/admin/companies/error.tsx` | `app/chef/error.tsx` | bind om | 1 | *Inget har ändrats* och *Försök igen* |
| `S/admin/companies/not-found.tsx` | `app/chef/bolag/not-found.tsx` | bind om | 1 | – |
| `S/admin/companies/new/page.tsx` | `app/chef/bolag/nytt/page.tsx` | bind om | 2 | – |
| `A/company-new-form.tsx` | `app/chef/bolag/nytt/nytt-bolag.tsx` | skriv om | 2 | Leder till bolagets sida, där scenen väljs |
| `A/company-create-flow.mjs` | `app/chef/bolag/nytt/nytt-bolag.ts`, `delar/skicka.ts` | skriv om | 2 | Kvittot gäller exakt det som skickades |
| `A/company-create-flow.d.mts` | – | utgår | 2 | Typfil |
| `A/company-rules.mjs` | `texter/fel/{bolag,publicering,spelarkonto}.ts` | skriv om | 1 | Varje felkod har en mening. 5.0 PR 3a skapar `fel/konto.ts` |
| `A/company-rules.d.mts` | – | utgår | 1 | Typfil |
| `S/admin/companies/[id]/team/page.tsx` | `app/chef/bolag/[bolag]/team/page.tsx` | bind om | 2 | Ett oläst team sägs vara oläst, inte tomt |
| `A/company-team-panel.tsx` | `delar/teamvy.tsx` | skriv om | 2 | Samma vy som bolagets, med rollval |
| `A/company-team-flow.mjs` | `delar/team.ts` | bind om | 2 | Efter ett osäkert svar står skrivningarna still tills teamet lästs om |
| `A/company-team-flow.d.mts` | – | utgår | 2 | Typfil |
| `S/admin/companies/[id]/page.tsx` | `app/chef/bolag/[bolag]/page.tsx` | skriv om | 2, 4, 6 | U6 |
| `S/admin/page.tsx` | `app/chef/page.tsx` | skriv om | 4 | Varje källa läses för sig |
| `A/admin-overview.mjs` | `app/chef/vantar.ts` | skriv om | 4 | *Inget väntar* sägs bara när allt lästs |
| `A/lib/economy-journal.mjs` | `visning/utseende/belopp.ts` (5.0 PR 1), `app/chef/konton/handelser.ts` | bind om | 5.0, 5 | Format och händelsernas namn. Summeringen utgår: `bolagsrapport` och `chefsrapport` från etapp 4 gör den. |
| `A/lib/economy-journal.d.mts` | – | utgår | 4 | Typfil |
| `A/admin-accounts.mjs` | `app/chef/konton/spelare.ts` | bind om | 5 | Bolaget visas. Oläst lista är aldrig tom |
| `A/admin-search.tsx` | `app/chef/konton/sok.tsx` | bind om | 5 | Sökordet ligger i adressen |
| `A/account-actions.mjs` | `app/chef/konton/atgarder.ts`, `delar/skicka.ts` | bind om | 5 | Orsak krävs. Ett stängt konto har ingen åtgärd |
| `A/account-tools.tsx` | `app/chef/konton/spelarpanel.tsx`, `personal/personal.tsx` | skriv om | 5 | Formuläret *Ny spelare* utgår (avgörande 5) |
| `S/admin/accounts/page.tsx` | `app/chef/konton/page.tsx` | bind om | 5 | – |
| `S/admin/accounts/personal/page.tsx` | `app/chef/konton/personal/page.tsx` | bind om | 5 | Eget konto och sista administratören går inte att ta bort |
| `A/table-card-controls.tsx` | `app/chef/bolag/[bolag]/spellage.tsx` | skriv om | 6 | Bara `TableState` och `TableRemove` |
| `A/table-state.mjs` | `app/chef/bolag/[bolag]/spellage.tsx`, `delar/skicka.ts` | skriv om | 6 | Läst revision skickas, bara ett bekräftat läge godtas |
| `S/admin/companies/[id]/settings/page.tsx` | `app/chef/bolag/[bolag]/installningar/page.tsx` | bind om | 6 | – |
| `A/company-settings-cards.tsx` | `app/chef/bolag/[bolag]/installningar/{journal,ta-bort}.tsx` | bind om | 6 | – |
| `A/company-settings-flow.mjs` | `app/chef/bolag/[bolag]/installningar/journal.ts`, `app/chef/borttagning.ts` | bind om | 6 | 25 rader åt gången. En misslyckad sida lämnar resten kvar |
| `A/company-settings-flow.d.mts` | – | utgår | 6 | Typfil |
| `C/partner-journal-loader.mjs` | `app/chef/bolag/[bolag]/installningar/journal.ts` | bind om | 6 | Journal för ett annat bolag avvisas. Avgörande 9 |
| `A/lib/deletion.mjs` | `app/chef/borttagning.ts` | skriv om | 6 | Kvitto krävs. Aldrig ett eget omförsök |
| `A/lib/deletion.d.mts` | – | utgår | 6 | Typfil |
| `A/tools/delete-dialog.tsx` | `app/chef/ta-bort.tsx` | skriv om | 6 | Följden först. Knappen stängd vid hinder |
| `S/api/admin/[...action]/route.ts` | `app/api/chef/…/route.ts`, en per ansvar | skriv om | 2, 5, 6, 7 | – |
| `A/admin-system.mjs` | `app/chef/spelintegritet/skobevis.ts` | bind om | 7 | En öppen sko visar bara åtagandet |
| `S/admin/system/page.tsx` | `app/chef/spelintegritet/page.tsx` | skriv om | 7 | *Ett tekniskt bevis, inte en certifiering* |

### Rester som etapp 4 lämnar till ytorna

| Gammal fil | Ny fil | Sätt | PR | Vad som är facit |
|---|---|---|---:|---|
| `L/partner-session.mjs`, från rad 773 | `app/api/spelbolag/[bolag]/…/route.ts` för team, `app/api/chef/bolag/…` för journalen | skriv om | 2, 6 | En handling per rutt. `snapshot` utgår, eftersom sidorna läser på servern. `login` och `set-password` bygger 5.0. `branding`, `dealer` och `assignment` utgår: bolaget väljer bland tilldelade scener. `request` (be om material eller ny nyckel) utgår: nycklar finns inte, och material sköts utanför appen |
| `L/partner-table-api.mjs`, ytans del | `app/api/spelbolag/[bolag]/spel/[spel]/lage/route.ts` och `app/spelbolag/[bolag]/spel/[spel]/page.tsx` | skriv om | 3b | Bolaget öppnar och pausar egna spel men häver aldrig Scouts paus. Inställningarna läses ur spelversionen |
| `L/design-preview-catalog.mjs`, sidan | `app/chef/bolag/page.tsx` | skriv om | 1 | Bara chefens lista över bolag och spel. Borttagna bolag syns inte |

### Provfiler

Räknat per fall ur fallens namn och flyttlistans noter; alla fall är inte lästa i sin helhet. *Utan* är prov i Node, *Med* är webbläsarprov. Alla nya filer ligger i `prov/`.

| Gammal fil | Fall | Utan | Med | Stryks | Ny fil | PR |
|---|---:|---:|---:|---:|---|---:|
| `T/access/partner-view-access.test.mjs` | 10 | 7 | 0 | 3 | `spelbolag-atkomst.test.ts` | 1 |
| `T/navigation/workspace-surface-pages.test.mjs` | 19 | 11 | 0 | 8 | `sidor.test.ts`, `spelbolag-atkomst.test.ts` | 5.0, 1 |
| `T/navigation/partner-navigation-guard.test.mjs` | 1 | 1 | 0 | 0 | `delar/prov/` | 5.0 |
| `T/operators/partner-session-actions.test.mjs` | 9 | 3 | 2 | 4 | `delar/prov/` | 5.0 |
| `T/admin/admin-pages.test.mjs` | 11 | 6 | 0 | 5 | `sidor.test.ts` | 5.0, 1 |
| `T/admin/admin-companies.test.mjs` | 9 | 4 | 0 | 5 | `chef-bolag.test.ts` | 1, 6 |
| `T/admin/palette-items.test.mjs` | 6 | 0 | 0 | 6 | – | – |
| `T/admin/admin-company-pages.test.mjs` | 25 | 13 | 0 | 12 | `chef-bolag.test.ts`, `team.test.ts`, `borttagning.test.ts` | 2, 6 |
| `T/operators/partner-team-loader.test.mjs` | 10 | 6 | 3 | 1 | `team.test.ts` | 2 |
| `T/rooms/partner-room-selection.test.mjs` | 15 | 2 | 2 | 11 | `spelval.test.ts` | 3b |
| `T/rooms/room-limit-profiles.test.mjs` | 1 | 1 | 0 | 0 | `spelval.test.ts` | 3a |
| `T/operators/partner-workspace-visual.test.mjs` | 16 | 3 | 0 | 13 | `rapport.test.ts` | 4 |
| `A/lib/economy-journal.test.mjs` | 5 | 3 | 0 | 2 | `visning/utseende/prov/belopp.test.ts` | 5.0 |
| `T/admin/admin-ny-sidor.test.mjs` | 17 | 10 | 0 | 7 | `vantar.test.ts`, `spelare.test.ts`, `skobevis.test.ts` | 4, 5, 7 |
| `T/admin/account-actions.test.mjs` | 11 | 6 | 4 | 1 | `konton.test.ts` | 5 |
| `T/admin/admin-arkiv-konto.test.mjs` | 9 | 5 | 0 | 4 | `konton.test.ts` | 5 |
| `T/operators/partner-journal-loader.test.mjs` | 3 | 3 | 0 | 0 | `journal.test.ts` | 6 |
| **Summa** | **177** | **84** | **11** | **82** | | |

Fallen som etapp 4 lämnade (`partner-permission-matrix` 200 och 214, `workspace-surfaces` 57, 70 och 103, `partner-admin-workspace` 113 och 365) tar 5.0. Rad 167 i `partner-login` väntar på bolagets data och går in i PR 1 här. 5.0 behåller alla nio fall i `partner-session-actions`; här stryks de fyra som gäller två samtidiga kakor. Den som bygger 5.0 PR 3a avgör.

## 4. Vad delen behöver av andra

### Finns i förplanerna för etapp 4

| Paket | Funktion | Används av |
|---|---|---|
| `@scout/grund-konton` | `skyddad(app, krav, gor)`, `svar`, `lasOmAktor`, `skapaMejl` | Alla rutter |
| `@scout/grund-konton` | `lasScoutkonton`, `bjudInScout`, `skickaOm`, `taBortScout`, `sattSpelarlosenord`, `kontonamn(tx, bevis, ids)`, `sokSpelare(db, aktor, { text, antal })` | Konton |
| `@scout/grund-bolag` | `minaBolag(db, aktor)`, `lasBolagen`, `skapaBolag`, `andraBolag`, `sattBolagslage` | Båda ytorna |
| `@scout/grund-bolag` | `bolagBakom(tx, aktor, slug, ratt): { bolag, bevis }` för bolaget, `kravBehorighet(tx, aktor, operatorId \| null, ratt)` för chefen (`null` är alla bolag). Beviset dör med transaktionen | Varje läsning av pengar och namn |
| `@scout/grund-bolag` | `lasTeam`, `bjudIn`, `bytMedlemsroll`, `sattMedlemslage`, `lasJournal` | Team, inställningar |
| `@scout/grund-bolag/behorighet` | `VYNS_RATT`, `bolagsrollHarRatt` | Menyn |
| `@scout/grund-publicering` | `skapaSpel` (med `adress: null`), `bytNamn`, `publiceraVersion`, `sattLage`, `tilldelaScen`, `aterkallaScen`, `lasTilldelade`, `provaBorttagning`, `taBortSpel`, `lasChefensSpel`, `lasBolagetsSpel` | Spel, bolaget |
| `@scout/grund-publicering` | `provaBolagsborttagning(tx, aktor, operatorId)`, `taBortBolagMedSpel(tx, aktor, { operatorId, namn, kvitto, requestId })` | Ta bort bolag |
| `@scout/spel-blackjack/spelbord` | `provaRegler({ sprak, forval }): Regelprov`, bara på servern | Före publicering |
| `@scout/grund-spelbord/uppslag`, `@scout/spel-blackjack/kontrakt/skoredovisning` | `lasBordForSpel(db, spelId)`, `tolkaSkoredovisning(varde)` | Kontrollera kortleken |
| `@scout/grund-planbok/rapport` | `bolagsrapport`, `chefsrapport`, `aktivaSpelare`, `spelarlista`, `antalSpelare`, `pengajournal`. Alla tar `(tx, bevis, …)` | Rapport, översikt, konton |
| `@scout/grund-planbok/konto` | `sattSpelarstatus(tx, { spelarId, status, aktorId, skal })` | Konton |
| `@scout/grund-ingress` | `lasIngress`, `signera` | Kontrollera kortleken, drift |
| `tjanster/spelserver` | `GET /halsa` (öppen) och `GET /api/shared-room/<bord>/skobevis`, med `?sko=<id>` för en sko och utan för listan (D12) | Drift, kontrollera kortleken |
| `tjanster/realtidskanal` | `GET /shared-room/halsa` (öppen, finns i stommen) | Drift |

Två regler ur etapp 4 som är lätta att missa i en rutt:
- `sattSpelarstatus` läser inte om aktören. Rutten anropar `lasOmAktor(tx, aktor)` **före** den, annars rullar `skyddad()` tillbaka och svarar 503. Efter den kan spärren och en utloggning från samma konto låsa varandra (409). Detsamma gäller `skapaSpelare` när `aktorId` är ett Scoutkonto.
- En rutt med `bjudIn`, `bjudInScout` eller `skickaOm` har `tak: 'inbjudan'` i kravet. `bjudIn` räknar också själv, fem per person och bolag i timmen. De två andra har bara ruttens tak.
- `provaBorttagning` tar lås. Förkontrollen är därför en `POST` med `slag: 'skriv'`, fast den bara läser.

### Beställningen till etapp 4 är inlagd, utom D9, D12 och D13

| Nr | Steg | Vad | Så står det nu | PR |
|---:|---:|---|---|---:|
| D1 | 5 | Bolagets egen lista, också pausade spel och utkast | `lasBolagetsSpel(tx, aktor, operatorId)` | 1 |
| D2 | 5, 4 | Byta namn på ett spel | `bytNamn(…)`, och handlingen `game.renamed` i journalen | 3b |
| D3 | 5 | Adressen bildas ur namnet | `skapaSpel` tar `adress: null` | 3a |
| D4 | 3 | Aktiva spelare och Scouts andel | `aktiva` och `varavScout` i `chefsrapport`, och `aktivaSpelare` | 4 |
| D5 | 4 | Namn och sökning | `kontonamn` öppen för ytorna, `sokSpelare` | 5 |
| D6 | 3 | Sökträffar utanför de 500, och antal | `spelarIds` i `spelarlista`, `antalSpelare` | 5, 6 |
| D7 | 4 | Skicka en inbjudan igen | `bjudIn` ger ett nytt `Brev` för en öppen inbjudan | 2 |
| D8 | 6, 7 | Skobevis per spel | `lasBordForSpel(db, spelId, nr?)` räcker, eftersom ett spel har ett bord. Svaret för en sko är `Skoredovisning` i kontraktet. Listan saknas, se D12 | 7 |
| D9 | 5 | **Ny:** `lasSpelnamn(tx: Tx, bevis: Lasbevis, gameIds): Promise<ReadonlyMap<string, string>>`, också för borttagna spel | **Finns (#1474).** Beviset avgör vilka spel som är med: Scout alla, ett bolag sina egna, en spelare de utlagda. Ett spel som beviset inte räcker till saknas i svaret, och då står *Borttaget spel* på raden. Pengarna stämmer ändå | 4 |
| D10 | 2 | Gränser och tider i hela ören, med samma fältnamn som `Granser` och `Tider` | `spelgranser(niva)` och `speltider()`. Båda ligger på `main` (30 december, läst i `spel/blackjack/kontrakt`). Ytan läser bara talen för att visa dem; `provaRegler` hämtar dem själv | 3a |
| D11 | 2 | Nivåernas namn är *Låg*, *Mellan* och *Hög* | Gjort, och inne på `main` (30 december) | 3a |
| D12 | 6, 7 | **Ny:** listan över bordets skor i svaret: `Skobevissvar = { skor: readonly { skoId; commitment; oppnad; stangd }[]; vald: Skoredovisning \| null }`. Utan `?sko=` är `vald` `null`. `tolkaSkoredovisning` prövar hela svaret | **Saknas.** Rutten kräver en skos id, och bara spelservern får läsa `play.shoes`, så ytan kan aldrig få veta vilka skor som finns. Gamla svaret hade listan. `lasSkounderlag` läser den redan. Annars stryks kontrollen av kortleken ur PR 7 | 7 |
| D13 | 6 | **Ny:** `provaRegler` går in först i steg 6, i en egen liten PR med kontraktets typer (samma beställning som B10 i förplan 5.2) | Står i steg 6 del D. **Kom för sent (30 december):** steg 6 byggs som ett steg, så hela *Nytt spel* väntar på spelbordet | 3a |

**Bolagets val av bakgrund och bord** är ingen beställning härifrån. Det är ledarens avgörande 30 december och står i etapp 4:s plan: `publish.game_versions` får två kolumner som får vara tomma, `background_id` och `table_design_id`, i databasfil `032` (steg 5 del D). Tomt betyder scenens egen. Inga nya tabeller. Dörren som publicerar prövar att bakgrunden och bordet finns i någon scen som bolaget är tilldelat och som inte är återkallad, och samma villkor för bordets form som regel 5. Ett spel som redan använder dem får behålla dem.

**Skobeviset för chef och bolag.** Ledaren avgjorde 29 december att målbilden (rad 426) gäller: bolaget får läsa skobeviset för sina egna bord, genom ytan `operator` i kanalens krav. Chefens vy byggs först. Bolagets läsning läggs i samma PR, med ett prov att ett annat bolags bord nekas. Där planen nedan säger bara chefen gäller det här stycket.

### Av andra delar i etapp 5

| Från | Vad | Behövs av PR |
|---|---|---:|
| 5.0 PR 1, 6a och 6b | `visning/utseende`: knapp, fält, märke, sektion, listrad, lägen (PR 1), nyckeltal, **tabell**, segment, flikar (PR 6a), dialog, Bekräfta, rullista, kvitto (PR 6b) | 1 (PR 1 och 6a), 2 till 6 (PR 6b) |
| 5.1 F7, `innehall/scener/lagring.ts` | **Bolaget:** `lasScenval(db, sceneIds, adress)`; en tom lista ger ett tomt svar. **Chefen:** `lasAllaScener(db, adress)`, som bolagets sidor aldrig får anropa. Båda ger `{ sceneId; version; namn; slag; stillbild; rattighet }` för senaste godkända version, aldrig person eller underlag. ***Nytt spel*:** läsningen av valen, bredvid `lasPublikScen`, som räknar upp dealers, bakgrunder och bord ur bolagets tilldelade scener, var för sig med bild. Det är samma läsning som spelets meny använder (5.2 PR 6b) | 1, 2, 3a |
| 5.1 PR 5a, `innehall/scener` | `lasScenunderlag(tx, sceneId, version, valtBord)` och `provaScen(underlag, { handlingar, tider })`, som ger `Scenprov` med `brister`. `valtBord` är bolagets bord, eller `null`. Handlingarna kommer ur `kontrakt/handlingar` | 3a |
| 5.1 PR 5a, startinnehållet | Tre låsta scener med samma docka men olika rum och filt. Filmdealern (5.1 PR 8) blir den fjärde. Till dess används fixturens två scener i proven | 3a |
| 5.1 F8 (inne) | Bordets räknade tider, före det första spelet bolaget lägger ut: 4,7 s innan ett drag och 2,5 s per kort. Spelet fryser de tiderna | 3a |
| 5.0 PR 2, 2b och 3a | `sidor.ts`, `sida.ts` med `skyddadSida`, `miljo.ts`, `proxy.ts` med CSP (PR 2). Startprogrammet och provkontona (PR 2b). Inloggning med rollval, `delar/skal.tsx`, `delar/skicka.ts`, `texter/fel/konto.ts` (PR 3a). Varje ny sida här får en rad i `sidor.ts` | 1 |
| 5.2 PR 2 | `lobbyadress(slug)`, och lobbyns kort och bild i `delar/{spelkort,spelbild}.tsx`, så att bolagets förhandsvisning är samma komponent som spelaren ser | 1, 3a |
| 5.2 PR 2b | Demokommandot: tilldelade scener, ett utlagt spel hos Provbolaget och ett hos Scout | Klickprovet |

### Så går en publicering

`app/spelbolag/publicera.ts` är den enda vägen, och ett prov kräver att båda rutterna använder den.

1. Rutten är `skyddad()` och öppnar transaktionen. `medBolag` prövar bolaget och rätten.
2. Nytt spel: `skapaSpel`. Var begäran en upprepning är allt redan gjort, eftersom stegen ligger i samma transaktion. Då svarar rutten med spelet som det står.
3. Scenen bakom den valda dealern läses med bordet som bolaget valde (`lasScenunderlag`) och prövas mot speltypens krav (`provaScen`).
4. `provaRegler({ sprak, forval })` hämtar gränser och tider själv och ger ett `Regelprov`. Sedan `publiceraVersion` med regelprovet, scenprovet och bolagets val av bakgrund och bord, där tomt betyder scenens egen. Dörren prövar att bakgrunden och bordet finns i en scen som bolaget är tilldelat och som inte är återkallad, och att bordets form passar. Webbläsaren skickar nivåns namn, aldrig ett belopp eller en tid. Ändrat namn: `bytNamn`.
5. Nytt spel: `sattLage` till öppet. Ett pausat spel förblir pausat.

Bolaget ser aldrig versioner, id:n eller filnamn. Ändras scenen följer alla spel som visar den med vid nästa runda, och ingen publicerar en gång till. Ett spel kan då gå från 3D till film, och bolaget ser det på kortets märke *3D* eller *Film*. När scenen får en ny version skriver samma transaktion en ny spelversion per spel, och bolagets val följer med. Koden för det kommer i etapp 6, tillsammans med *Lägg ut* (6.1-F3). En återkallad scen stoppar bara nya val: `publiceraVersion` nekar ett nytt val av en dealer, en bakgrund eller ett bord som bara finns i återkallade scener. Ett spel som redan använder dem får behålla dem och kan få nya versioner. Felkoden är `scen_ej_tilldelad`, också för bakgrund och bord (etapp 4:s förplan, avsnitt 2.9).

### Så tas ett bolag bort

Etapp 4 gör det i två dörrar i publiceringen. `provaBolagsborttagning` ger namnet, följden, hindren och ett kvitto. `taBortBolagMedSpel` prövar kvittot under bolagets lås, tar bort bolagets spel och sedan bolaget. Insatser som redan ligger släpps av spelbordets klocka, och en påbörjad hand spelas och betalas klart. Ytan visar följden och hindren som de står i svaret. Chefen skriver bolagets namn för att bekräfta. Scouts eget bolag har ingen knapp.

## 5. Prov

**Node kör inte `.tsx`** (mätt med 24.22.3: `ERR_UNKNOWN_FILE_EXTENSION`). All logik ligger därför i `.ts`, och `.tsx` ritar bara. Det som ritas provas i webbläsaren. Då behövs inget nytt verktyg.

### Utan webbläsare (S = ska ses falla en gång)

| Vad | Prov |
|---|---|
| Åtkomst, beslutet | **S** Varje rad i `sidor.ts` och varje `rutt.ts` mot fel yta, fel bolag, avstängt bolag, läsare och utloggad, som en ren funktion. En rutt utan `rutt.ts` bredvid sig fäller provet. |
| Främmande bolag | **S** Bolag A mot bolag B:s spel, rapport och team ger samma svar som ett okänt bolag, och svaret bär inget om B. Provet kör `medBolag` med en databas, inte bara tabellen. |
| Scenval | **S** Kan bolagets tilldelningar inte läsas visas *Kunde inte läsas* och inga val. Dealers, bakgrunder och bord kommer bara ur bolagets tilldelade scener. Bolagets kod anropar aldrig `lasAllaScener`. |
| U6 | **S** Chefens rutter kan inte publicera eller byta namn |
| Publicering | **S** Två klick med samma nyckel ger ett spel. En dealer, en bakgrund eller ett bord som bara finns i återkallade scener ger nej som nytt val, men ett spel som redan använder dem får sin nya gräns eller sitt nya språk. En bakgrund eller ett bord ur en scen som bolaget inte är tilldelat ger nej. Ett fel i sista steget lämnar varken spel, version eller journalrad. |
| Rapport | Två valutor ger två block och ingen summa. En okänd valuta i adressen ger förvalet. 30 dagar jämförs med 30 före. Hela ören: 12 345 blir 123,45. |
| Oläst | **S** Rollen `webb` förlorar läsrätten på en tabell i provdatabasen. Bara den rutan säger *Kunde inte läsas*, aldrig 0 och aldrig *Inget väntar*, och resten av översikten står kvar. Ett påhittat fel räcker inte: ett riktigt databasfel förgiftar hela sin transaktion. |
| Översikt | Chefens tal är lika med summan av `settlements` för samma period, för två bolag, två valutor och Scouts spelare hos ett annat bolag. Aktiva totalt är inte summan per bolag. |
| Borttagning | **S** Fel kvitto, fel namn, öppet spel och ändrat spel efter förkontrollen ger nej |
| Skicka | Ett försök per klick. Ett avbrutet svar ger *Kunde inte bekräftas* och kan bara försökas om med samma nyckel. |
| Texter | Varje felkod i `KontoFelKod`, `BolagsFelKod`, `FelKod` och `SpelarkontoKod` har en mening. Typkontrollen fäller en ny kod utan text. |
| Gränser | `app/chef` och `app/spelbolag` läser inte varandra. `delar` läser ingen av dem. |
| Drift | Spelservern eller kanalen svarar 503, svarar inte på 2 sekunder, eller svarar något oväntat: samma rad, *Spelet svarar inte*, och resten av översikten visas ändå |

Proven med databas går mot PostgreSQL 18 med rollen `webb`, aldrig med ägaren.

### Mot startade appar, över nätet utan webbläsare (`prov/klick`)

| Vad | PR |
|---|---:|
| Varje adress och varje rutt under `/chef`, `/spelbolag` och `/api` mot varje kontotyp, med provkontona: inloggning, 403, 404 eller svaret. Ett konto med bara vyn Utvecklare nekas på varje `/chef`-adress | Varje PR, för sina egna rader |

Node läser inte `.tsx` och hittar inte Nexts moduler, så bara det här provet visar att sidan verkligen använder beslutet.

### Med webbläsare (datorns installerade Chrome i CI, med startprogrammet från 5.0 PR 2b)

| Vad | PR |
|---|---:|
| Logga in som chef och som bolag. Menyn i 390 och 1280 punkters bredd | 1 |
| Kontrast 4,5:1 för text och 3:1 för markering, synligt fokus och tvingade färger i båda menyerna (KRAV 17 och 18) | 1 |
| Osparat val ger en fråga vid länk, bakåt och utloggning. PR 1 har inget att spara, och `osparat.ts` kommer i 5.0 PR 6b | 2, 3b |
| Bekräftelsen är låst medan den körs, och fokus går tillbaka till knappen | 2 |
| Nytt spel till lobbyn, med bara tangentbord | 3a |
| Chefen pausar: spelet försvinner ur lobbyn och bolaget saknar knapp | 6 |
| Hela klickprovet i avsnitt 1 | 7 |

### Med riktig telefon

Inget krävs för den här delen. Sidorna har varken 3D eller film. Ägaren bör ändå öppna *Nytt spel* och *Översikt* på sin telefon en gång, för läsbarhet och tangentbord. Dealern på telefon hör till bordets klient och scenytan.

## 6. Leveranser i ordning

Rader med prov, skattade. Gränsen är 1 500 rader per PR. *(Ersatt 31 december: se [protokollet](../PROTOKOLL.md), Beslut, nummer 13 från den kvällen.)*

| PR | Namn | Det man ser | Beror på | Rader (skattat) |
|---:|---|---|---|---:|
| U | Uppföljning efter ledet 5.0 PR 6a, F2 och 6b | *Nytt spel* i visningen (`/visning/nytt-spel`) byggs i ledet med en scen att välja. Uppföljningen ger den de tre raderna med bilder: dealer, bakgrund och bord, med scenen som förval. Påhittade uppgifter och ingen dörr | 5.0 PR 6b | Liten, inte skattad |
| 1 | De första riktiga sidorna | Chefen ser riktiga bolag. Bolaget ser sina spel och sin lobbyadress, utan att kunna ändra. `medBolag`, `delar/las.ts` och de nya felkoderna | 5.0 PR 3a och 6a, 5.1 F7, 5.2 PR 2, etapp 4 steg 3 och 5 | 1 000 |
| 2 | Chefen tar in ett bolag | Nytt bolag, utan val av valuta. Bolagets scener: se, ta bort och, tills studions steg 5 finns, lägg till. Bjud in. Team i båda ytorna. **Beställt av etapp 6:** *Lägg till* är en egen fil, så att 6.1-3 tar bort en fil och inget annat. Prövas av ledaren vid intaget; det som saknas tas i en liten uppföljning | 1, 5.0 PR 6b | 1 150 |
| 3a | **Bolaget lägger ut ett spel** | *Nytt spel* med tre rader med bilder (dealer, bakgrund och bord), namn, språk och gräns ifyllda, och *Publicera*. Spelet syns i lobbyn. | 1, 5.0 PR 6b, 5.1 F7 (läsningen av valen), **5.1 PR 5a**, 5.1 F8, D13 och kolumnerna för bolagets val (etapp 4 steg 5 del D). Villkoret att bara en dealer med status `ready` är ett nytt val, i `lasBolagsval` och i publiceringens dörr i samma leverans. D10 och D11 är inne | 950, skattat före de tre raderna |
| 3b | Bolaget ändrar ett spel | Ändra, byt namn, pausa och öppna. Ingen text om en uppdaterad scen, för spelen följer scenen själva | 3a | 520 |
| 4 | Ekonomin | Bolagets rapport och chefens översikt med *Väntar* | 1, 5.0 PR 6b, D9 | 1 250 |
| 5 | Konton | Spelare med sök, spärr och händelser. Personal. | 1, 5.0 PR 6b | 700 |
| 6 | Chefens kontroll | Öppna, pausa och ta bort spel. Stänga och ta bort bolag. Journal. | 2 | 700 |
| 7 | Drift och kortleken | Driftraden, *Kontrollera kortleken* per spel, och hela klickprovet i CI | 3b, 4, 6, etapp 4 steg 7 (D12), 5.2 PR 4a | 350 |

Summa omkring 6 620 rader (skattat), utan uppföljningen.

**Samtidigt:** uppföljningen går direkt efter 5.0 PR 6b och väntar inte på etapp 4. Av de åtta går först 1. Sedan 2, 4 och 5 på en gång, och 3a när 5.1 PR 5a och `provaRegler` är inne. Sedan 3b och 6, sist 7. PR 3a väntar inte på 2, eftersom demokommandot har tilldelat Provbolaget scener. Formuläret i PR 3a kan skrivas och provas mot fixturens scener före 5.1 PR 5a.

**Så krockar de inte**
- `app/chef/bolag/[bolag]/page.tsx` ändras av PR 2, 4 och 6. PR 1 lägger därför tre sektioner som egna filer (`scener.tsx`, `resultat.tsx`, `spel.tsx`), och varje PR fyller sin. PR 2 lägger *Lägg till* i en egen fil bredvid, `lagg-till.tsx`.
- Varje PR lägger sina sidor i `sidor.ts`. Menyvalen finns redan i 5.0:s skal; ett val vars sida inte är byggd säger *Kommer*. Den PR som bygger en riktig sida stryker sitt exempel under `/visning`.
- Varje sida har sin egen textfil, och varje rutt sin rad i `rutt.ts` bredvid sig. Ingen samlingsfil skrivs av två.
- `delar/` ägs av PR 1, utom `skal.tsx`, `osparat.ts`, `utloggning.tsx` och `skicka.ts` (5.0), `spelkort.tsx` och `spelbild.tsx` (5.2 PR 2), `team*` (PR 2) och `rapport*`, `dagsstaplar`, `forandring` och `valutavaxel` (PR 4).

**Blir utseendet sent** kan PR 4:s rena räkning, `spelval.ts`, `vantar.ts` och de nya filerna i `texter/fel/` skrivas och provas ändå. De behöver bara typerna ur etapp 4.

**Kan strykas utan att etappen faller:** *Kontrollera kortleken* i PR 7, spelarens senaste händelser, och *Stäng tills vidare* för ett bolag. PR 1 till 4 räcker för etappens *Klart när*.

## 7. Risker, och det som lämnas till etapp 6

S är sannolikhet och P påverkan, 1 till 5 (skattning).

| Nr | Risk | S | P | Vad planen gör |
|---:|---|---:|---:|---|
| 1 | Scenen blir sen: PR 3a väntar på `provaScen` och de låsta scenerna ur 5.1 PR 5a | 3 | 3 | Formuläret byggs mot fixturens scener. Demokommandot (5.2 PR 2b) har redan lagt ut två spel i lobbyn, så inget annat väntar |
| 2 | Mejlet är inte påslaget. Då kan ingen inbjuden välja lösenord | 3 | 3 | Alla ytor går att prova med provkontona. Mejlet går troligen genom Resend (enligt ägaren 30 december, inte läst mot tjänsten). Kontot läses före 5.0 PR 3b, och inget nytt konto behövs. Nyckel och avsändare läggs i webbens inställningar innan en riktig person bjuds in. Tills dess sägs *Inbjudan är sparad, men mejlet gick inte iväg* med *Skicka igen*. Länken visas aldrig på skärmen. |
| 3 | Ett belopp visas fel med faktor 100, eller en oläst källa ser ut som noll | 2 | 5 | En enda formaterare. Provet jämför skärmens tal med summan i databasen. |
| 4 | Ett bolag ser ett annat bolags tal. Bolaget står i adressen, inte i sessionen | 1 | 5 | Rapportens dörrar kräver ett läsbevis, och det fås bara genom att bolaget prövas (`medBolag`). Provet kör bolag A mot bolag B på varje rutt |
| 5 | Utseende, inloggning (5.0) eller scenlistan blir sena eller får andra namn | 4 | 3 | Filnamnen följer 5.0. Bara PR 1 rör inloggningen. Logiken byggs före. |
| 6 | En ny valuta gör bolaget obrukbart för Scouts spelare, och valutan går inte att byta | 1 | 3 | Fältet visas inte så länge allt är demokrediter, och ett nytt bolag får Scouts valuta. Den dag en annan valuta behövs kommer fältet tillbaka med följden utskriven: *Scouts spelare kan bara spela hos bolag med samma valuta.* |
| 7 | En handling utförs i verkligheten men svaret kommer inte fram, och någon trycker igen | 3 | 3 | Samma nyckel vid omförsök. Inget sker av sig självt. |
| 8 | Dygnet räknas i UTC, så en hand strax efter midnatt hamnar på dagen före | 4 | 1 | En rad i rapporten: *Dygnet byter klockan 01, på sommaren 02.* |
| 9 | Bolaget väljer en dealer, en bakgrund eller ett bord ur en scen med oklar rättighet i skarp drift | 2 | 4 | Märket *Demo* syns i valet, och chefen läser hela meningen i bolagets lista över scener. Spärren för skarp drift ligger i publiceringen, inte här. |

**Lämnas till etapp 6**

| Vad | Skäl |
|---|---|
| Studions steg 5: utvecklaren trycker *Lägg ut* en gång och väljer ett eller flera bolag, med Scout förvalt. Låsning och tilldelning sker av sig själva, med samma funktioner i `grund/publicering`. Chefens *Lägg till* tas då bort | Studion får inte läsa `ytor/webb`, så den får sin egen motsvarighet till `publicera.ts`. `tilldelaScen` tar flera bolag, och utvecklarens vy har rätten att tilldela (etapp 4:s `dorrar.md`) |
| En ändrad scen följer med i alla spel vid nästa runda | Samma transaktion som ger scenen en ny version skriver en ny spelversion per spel, och bolagets val följer med. Byggs med *Lägg ut*, omkring 80 rader med prov (skattat). Etapp 5 sparar inga scener, så inget kan ändras än |
| Bolaget skapar en egen dealer | Senare, inte i etapp 5 (ägarens svar 30 december). *Skapa dealer* öppnas för bolagets utvecklare, och en egen dealer är en scen som bara det bolaget är tilldelat. Kommer efter 6.8 |
| Scener med egna filmade dealrar i bolagets lista | Den neutrala filmdealern kommer redan i 5.1 PR 8, som fjärde scen. Resten kommer ur studion |
| Spel som pausats för att en person raderats | Texten *Pausat: dealern är borttagen. Välj en ny dealer.* Läget finns redan i dörren. |
| Skilda konton för chef och utvecklare | Rollerna finns i databasen men delas inte ut |

**Lämnas till etapp 7:** bokföringskontrollen (`kontrolleraBocker`) som en del av raden *Drift*, och en återställning av databasen före riktiga spelare (provad 1 januari). **Lämnas helt:** eget tema, API-nycklar, demolänkar, engelska i ytorna, export av rapporten, *Ny spelare* och längre perioder än 30 dagar.

**Director och OpenClaw får ingen plats i chefens yta.** OpenClaw är motorn för dealerns prat, och Director förmedlar mellan spelet och den. Inget i etapp 5 behöver dem. Kommer talet tillbaka blir det en egen modul i `tjanster/`, och då väljs också var den körs. En regissör utifrån får sin dörr efter etapp 6, och då avgörs om tjänsten är Sprites 2 eller OpenClaw (ledarens avgörande 30 december). Ägaren pausade båda den 29 december; bara diskarna kan kosta, 0,25 USD i månaden var (enligt driftregistret). Han gav 1 januari 2027 ledaren befogenhet att göra all radering i etapp 7, så han behöver inte frågas igen. De raderas som sista steg, och han vet att diskarna inte är lästa.

**Avvikelser från flyttlistan att godkänna:** avgörande 1, 2, 5, 6, 9, 12 och 13. 1 och 6 är samma val som i 5.0.
