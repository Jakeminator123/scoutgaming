# Admin: användarguide

Så här arbetar du i Scoutgaming Admin (`/admin`) i dag. Varje avsnitt nedan
motsvarar ett menyval och dess flikar. Orden förklaras i
[ordlistan](../../../docs/TERMINOLOGI.md). Guiden citerar knapparna som de står i koden.

## Admin i dag

Admin ligger på `/admin`. Vad som finns på varje sida står i
[planens läge](../../../docs/plans/ADMIN-NY.md#läget). Två ord gäller överallt: en **scen** är en dealer med en
bakgrund och ett bord, och ett **spelbord** är en scen hos ett bolag, med språk och insats.

Kortaste vägen från ingenting till ett spelbart spelbord:

1. **Dealers** → **Ny dealer från foto**. Ladda upp ett foto eller skriv en beskrivning. Kedjan gör klippen och
   lägger in dealern.
2. Öppna dealern och tryck **Sätt vid bord**. Välj bolag och bakgrund. Scenen får standardbordet, och spelbordet
   blir öppet och publicerat.
3. **Bolag** → bolaget. På spelbordets kort ändrar du **Spelinställningar** (bordsspråk, insatsprofil), trycker
   **Publicera** efter en ändring och **Pausa** eller **Öppna**.

Byta bakgrund eller bord på en scen: **Scener** → scenen → välj → **Spara**, och publicera sedan spelbordet på
bolagets sida. Det går också från materialet: **Material** → kortet för en bakgrund eller ett bord → **Använd i scen** →
välj scen → **Spara**. Bakgrunden eller bordet sätts i scenen som på scenens sida, och inget publiceras; dialogen länkar till
bolaget där du publicerar spelbordet. Ett bord kan bara sättas i scener vars dealer bordet är uppmätt för. Scenens
bordsväljare visar standardbordet (bord A) och varje annat bord som är uppmätt för scenens dealer, till exempel Natt och
Bläck (bord A i andra färger). Ett bord hamnar på sin uppmätta plats, och ett bord du bytt bort går att välja tillbaka.
Ladda upp en ny bakgrund under **Material**. En bakgrund ska vara minst 1920 × 1080 px oavsett bredd
(16:9, 4:3-ramen eller ett panorama); en mindre bild märks *Avviker: för liten (minst 1920 × 1080)* och går inte att
välja. Måtten är det minsta, inget tak: en 4:3-bild i 3840 × 2880 (4K) laddas upp på samma sätt (högst 128 MB) och
hamnar exakt som 1920 × 1440, bara skarpare. Spelet hämtar originalfilen, så välj gärna WebP. När filen är uppladdad
säger rutan **Uppladdad** med namn och mått. En bakgrund kan inte vara en extern adress; den laddas upp en gång och
används sedan i valfritt antal scener (**Använd i scen**). Ett panorama laddas upp i 3840 × 1080 px (eller bredare i samma höjd): spelet visar det i bandets höjd, beskär
det centrerat och låter panoreringen gå över hela den extra bredden. En högre bild, som 3840 × 1440, ger inte mer plats
ovanför dealern utan skalas ned till bandets höjd och panorerar kortare. Panoreringen är en egen inställning på scenen
och slås inte på av bilden: **Scener** → scenen → **Bordets plats** → **Redigera** → **Uppspelning och händelser** →
**Bakgrundens händelser** → **Panorering**, bocka i **Aktiverad** och tryck **Spara**. Utan den visar spelet panoramats
mitt, stilla. Panoreringen hör till den valda bakgrunden: byter du bakgrund på scenens sida försvinner den och slås på
igen på samma ställe.

Korten på **Scener** visar scenen med dealern: dealerns vila (första rutan ur grundloopen, frilagd som i spelet) på sin
plats bakom och framför bordet. En dealer utan vila syns inte på kortet. Korten visar också versionen, **V2** (gjord här,
svagt rosa kort) eller **V3** (uppmätt på dealerns sida, svagt blått kort), och om scenen följer bordsstandarden:
**Följer standarden** (grön), **Följer standardens mått** (grön: ett annat bord med bord A:s mått och plats, bara
utseendet skiljer) eller **Avviker:** med vad som avviker (orange). En bakgrund följer standarden från 1920 × 1080 och uppåt, oavsett bredd; samma regel
avgör vad spelaren kan välja. Det finns ett standardbord, bord A (djupt
brett, 2048 × 928): en scen följer standarden med det på sin uppmätta plats. **Material** säger i stället
**Standardbord** (exakt bord A) eller **Eget bord** med måtten som egen rad (se [Material](#material)).
Standarden har ingen markerbricka, bara skon som detalj. **Återställ alla scener till standarden** på Scener ger varje
scen vars bord eller bordets plats avviker standardbordet på sin plats och sparar; bakgrunden ändras inte, och spelborden får ändringen när de publiceras.
Ett bord som följer standardens mått byts inte av knappen; har det flyttats får det bara tillbaka sin uppmätta plats.

**Klippval.** Kortet **Klippval** på scenens sida säger hur spelet väljer dealerns klipp i vila, giv, visa kort och
tal: **Automatiskt** (klippen spelas när deras villkor stämmer), **Slump**, **OpenClaw skugga** (OpenClaw föreslår, men
förslagen loggas bara) eller **OpenClaw styr** (OpenClaw väljer också bland klippen som är märkta för OpenClaw). Ett val
sätter alla fyra på en gång. Har faserna olika lägen står det **Blandat**. **Mer** visar varje fas för sig, med **Av**
(grundklippet används alltid) och **Bildgranskning**. Valet gäller alla spelbord som använder scenen: tryck **Spara**,
och spelborden får det när de publiceras. En ny scen står på **OpenClaw styr** och Bildgranskning på **Av**. På
spelbordet i Partnerportalen visar fliken **Dealer** scenens publicerade klippval för Scoutgamings personal, med en länk
hit.

**Klipp på dealerns sida.** **Sätt som standard i facket** väljer vilken tagning spelet använder. En dealer med filmad
givbank (Standard 2, till exempel Maud och Vera) har ingen standard i givfacken (Plats 1–7, Dra öppet kort, Lägg dolt
kort): spelet väljer tagning efter var dealerns händer är, och facket säger det i stället för att visa knappen. Varje
ändring sparas direkt; spelborden får den med **Spara och publicera** överst.

**Scenkontroll.** Scenens sida kontrollerar scenen när du sparar, och när du trycker **Kontrollera** på kortet
**Scenkontroll**. Kontrollen ser scenen som spelet ritar den på en dator (16:9), i ett högt fönster (4:3) och på en mobil
(390 × 844): att bordets bortre reling ligger vid dealerns midja, att bakgrunden är minst 1920 × 1080 och räcker ovanför
dealern, att bordet är bord A eller följer standardens mått, på sin plats, att skon står bakom dealern och att dealern har vila, klipp för att komma in
och gå ut, replikerna och godkänt tal, och om dealerns ljus passar scenen (en tillfällig mätning). Svaret är **Inga fynd**
eller en checklista på högst 15 punkter, där högst tre är märkta **Anmärkning**. **Rätta** gör bara det som är säkert:
bord A på sin uppmätta plats och skon bakom dealern; ett bord som följer standardens mått (Natt, Bläck) byts inte, bara
dess plats återställs. Inget annat i scenen ändras. **Nytt utkast** öppnar Skapa med AI med
scenen som mall och en beskrivning ur fynden; inget skapas förrän du väljer och bekräftar i dialogen. Varje körning
hamnar i **Scenloggen** på samma kort: datum, avståndet mellan reling och midja i varje fönster, fynden och vad som gjordes.

Spelaren väljer själv **Utseende** i spelet, bakgrund och bord, bland bolagets publicerade scener som följer
standarden. Dealern hör till spelbordet. Publiceringen tar med alternativen, så spelet visar bara det som är publicerat.
Ersätts en bakgrund eller ett bord i Material får därför också de spelbord som erbjöd det som val en ny konfiguration,
med oförändrade spelinställningar; ett spelbord vars scen inte erbjöd materialet behåller sin.

Resten av guiden, från rubriken Menyn, beskriver gamla Admin, som inte längre nås. Avsnitten står kvar som underlag tills
guiden är omskriven; adresserna i dem leder vidare till Admins sidor.

## Menyn

Menyn har fem grupper (Johns regel): **Översikt**, **Innehåll** (Dealers,
Miljöer, Material), **Bolag** (Bolag och spelbord), **Konton** (Konton) och
**Scoutgaming** (System, Hjälp). Gamla adresser (`/admin/scenes?tab=material`,
`/admin/system?flik=spelare`) leder vidare till de nya sidorna.

| Menyval | Adress | Flikar |
| --- | --- | --- |
| Översikt | `/admin` | Inga; det som väntar på dig, med länk dit det åtgärdas |
| Dealers | `/admin/dealers`, en dealer `/admin/dealers/{dealer}` | Klipp · Röst och persona · Miljö · Används av · Inställningar; gamla `flik=studio` och `flik=landningar` öppnar Miljö |
| Miljöer | `/admin/scenes`, en miljö `/admin/scenes?composition=…` | Inga; listan och en miljös editor |
| Material | `/admin/material?filter=…` | Filtren Allt · Bakgrunder · Bord · Stolar · Detaljer · Lobbymedia · Standarder; gamla `filter=bordsgrafik` öppnar Bord |
| Bolag och spelbord | `/admin/companies?tab=…` | Bolag · Alla spelbord; gamla `tab=papperskorg` öppnar Bolag |
| ett bolag | `/admin/companies/{bolag}?flik=…` | Spelbord · Team · Versioner · Inställningar; gamla `flik=utseende` öppnar Spelbord, `flik=tilldelning` Versioner |
| ett spelbord | `/admin/rooms/{spelbord}?flik=…` | Materialval · Dealer · Spelinställningar · Tillgänglighet · Bolagets val · Historik |
| Konton | `/admin/accounts?flik=…` | Spelarkonton · Scoutgamings personal |
| System | `/admin/system?flik=…` | Drift · AI-agenter · Integration · Beroenden; **Intern lobby** i sidhuvudet |
| Hjälp | `/admin/guide` | Inga; menyn, vem som får ändra vad, orden, dealerflödet och var uppgifterna kommer ifrån |

En räknare vid **Dealers** visar dealers där klipp saknas, och vid **Bolag och
spelbord** spelbord som inte är spelbara. Portalraden överst leder till Admin,
Partnerportalen och Lobbyn; intern personal når alla tre med samma konto.
**Sök** överst i Admin fungerar även på mobil. **Ctrl K** (eller **⌘K**)
söker dealers, bolag, spelbord, miljöer och sidor. Registret läses på nytt varje
gång sökningen öppnas. Ett bolag öppnas på **Spelbord**, en miljö i sin editor.

## Arbetsgången

1. **Spelbordet → Materialval**: öppna spelbordet från bolagets flik Spelbord.
   Ändra materialvalet, spara och välj **Publicera**. Varje spel behåller sin egen publicering.
2. **Standard för nya spel** (Bolag › Inställningar): kontrollera ett publicerat Jakob- eller Paow-spel
   och välj **Använd som standard**. Det sparar en gemensam referens. Befintliga
   spel ändras inte. Under en uppdatering visar knappen att spelmotorn inte är klar.
3. **Nytt spel → Skapa och publicera**: blackjack återanvänder standardens
   publicerade materialval och godkända klipp. Välj namn, bordsspråk och insatsprofil.
   Om standarden saknas eller inte längre kan användas måste den väljas om;
   ingen ny miljökopia skapas automatiskt.
   Om skapandet skulle ändra bolagets befintliga spel stoppas det. Ett sådant
   byte måste hanteras separat; spelens konfigurationer och låsta fönster bevaras.
4. **Öppna i spelet**: spelbordet som spelaren ser det. **Öppna spelbordet**
   leder till spelbordets sida i Admin.

Standardvalet gäller nya blackjackspel. Roulette behåller sina egna val.
I materialbibliotekets ersättningsval kan du även välja **Använd standardmaterialvalets
bordsgrafik/bakgrund**. Kontrollera vilka miljöer och spel som berörs och bekräfta bytet.
Originalet finns kvar för låsta spel och tas bort separat. Bord behöver redan
vara tillåtna och ha egen kalibrering. Saknad eller ändrad standard, okända
spelfönster och påverkan på andra spel stoppar bytet.
Att välja en ny standard flyttar inte befintliga spel. När en miljö tas bort
och spelbord visar den, erbjuder dialogen **Byt spelborden till standarden för
nya spel** (se [Ta bort](#ta-bort)). Spelborden får standardmaterialvalet och
miljön tas bort ur katalogen; redan låsta spel behåller sina gamla materialval.
Journal, ledger och publiceringshistorik behålls. Standardens källa och påverkan
på andra spel stoppar bytet. Äldre spelmaterial som inte stöder standardbyte
stoppas redan i kontrollen, före **Bekräfta**.

### Publicera

Att spara ändrar bara utkastet; spelaren ser ändringen först efter
publicering.

| Knapp | Var | Vad den publicerar |
| --- | --- | --- |
| **Spara och publicera** | Dealerns alla flikar, överst | Gör om lobbybilden vid behov och publicerar alla öppna, publicerade blackjackbord som använder dealern, en ny version per bolag ([Spara och publicera](#spara-och-publicera)) |
| **Publicera** → **Publicera nu** | Spelbord, i publiceringsraden under flikarna (öppet, publicerat blackjackbord) | Allt som skiljer sig från det publicerade: tal, klipp, vila, placering, materialval och spelinställningar, som ny version |
| **Publicera** | Bolag › Versioner › Tilldelning | Bolagets urval av miljöer och det bolaget får ändra själv |

På öppna, publicerade blackjackbord sparar du materialvalet och
spelinställningarna på respektive flik och använder sedan **Publicera**
i publiceringsraden under flikarna. Raden visar publicerad version och,
när knappen inte kan användas, varför (till exempel osparade ändringar
eller inget att publicera). Roulette och pausade bord behåller
materialvalets egen publicering.

Riktade verktyg ligger avskilt: **Publicera igen** under Versioner › Tilldelning ›
Felsökning fryser om ett oförändrat urval. **Publicera PAOWs viloklipp**
under Tillgänglighet › Felsökning uppdaterar bara PAOWs vila.
**Publicera sparad placering** ligger i en miljö öppnad för ett bolag
(Miljöer › Lager och placering). Nytt tal används
först efter **Publicera** i spelbordet.

## Översikt

Listar det som väntar: dealers där klipp saknas, pausade och opublicerade
spelbord och bolag utan publicerad tilldelning. Den primära åtgärden är
**Nytt spelbord**; övriga genvägar: **Lägg till klipp**, **Tilldela innehåll**,
**Ny dealer** och **Skapa demo** (`/admin/demo`). Menyns räknare bygger på
det sidorna redan har läst eller sparat (`shareWorkspace` i
`client/admin/lib/connected-studio.mjs`); menyn läser inget själv.

## Dealers

Listan visar varje dealer med mätarna Giv, Tal och Vila, **Redo för spel**
eller **Klipp saknas**, och vilka bolag som använder den. **Skapa dealer**
börjar med namnet och fortsätter i samma dialog med foto, tyst video eller
beskrivning. Släpp en fil, välj den eller klistra in med Ctrl + V. Underlaget
sparas som en egen version för den bekräftade dealern. **Öppna klipp** tar dig
vidare till dealerns sida Klipp. Ett misslyckat försök behåller utkastet;
en osäker sparning kontrolleras innan en ny dealer kan skapas.

**Ta bort** i dealerns åtgärdsmeny (i listan och på dealerns sida) visar vilka
spelbord, bolag, miljöer och klipp som påverkas (se [Ta bort](#ta-bort)). Visar
ett publicerat spelbord dealern väljer du en ersättare i dialogen; en annan
dealer väljs aldrig automatiskt. Pågående spel och deras kort, saldo och utfall
ändras inte. Dealers som arkiverades före Ta bort ligger under **Papperskorgen** längst ned på
Dealers: **Ta bort** per dealer eller **Töm papperskorgen** för alla, med samma kontroll.

### Spara och publicera

**Spara och publicera** står överst på alla dealerns flikar (Klipp, Röst och
persona, Används av). Knappen syns alltid. Den är aktiv när något finns att
publicera och annars gråad med orsaken bredvid: **Allt är publicerat.**,
**Inget öppet spelbord använder dealern.**, **Jämför med det publicerade…**
medan sidan jämför, eller vad som först måste bli klart (till exempel en
uppladdning som pågår eller ett öppet formulär). Dealerns sidor sparar varje
ändring direkt, så knappen har inget eget utkast att spara; den gör om
lobbybilden när grundloopen bytts (upp till cirka två minuter) och jämför
sedan varje öppet, publicerat blackjackbord som använder dealern med den
publicerade versionen.

Rutan visar per bolag *publicerad version 12 → 13* och per spelbord vad som
ändras, hinder med sin knapp (till exempel **Mät omätta klipp**) och
etiketten **Redo**, **Hinder**, **Inget att publicera** eller **Egna
ändringar**. Ett spelbord med egna ändrade spelinställningar eller
materialval publiceras från spelbordet; rutan länkar dit. Pausade bord,
roulettebord och bord utanför bolagets publicerade version listas under
**Publiceras inte här**.

**Publicera N spelbord** publicerar ett bolag i taget: det första redo
spelbordet bygger bolagets nya version och visar *Publicerat i version 13*.
Bolagets version är en helhet, men ett spelbord får nya inställningar bara när
det som spelaren ser vid just det bordet ändras (dess miljö, dess dealer och
dess val). Andra spelbord står kvar på sina inställningar och nämns inte; de som
verkligen ändras listas under **Andra spelbord** och tar ändringen från nästa
runda. Ett pausat spelbord som publiceringen skulle ändra, eller ett vars
publicerade inställningar inte kan läsas, är ett hinder med spelbordets namn:
öppna det pausade spelbordet igen först. **Följer med** namnger varje miljö
och dealer vars sparade ändringar publiceras samtidigt, också andra dealers,
och raden *Annat i bolagets version ändras* när något utanför dem ändras. Rösten ingår inte i den publicerade
versionen, så en ny röst ensam ger inget att publicera; den hörs i inspelat tal
först när nya tagningar görs och godkänns. Före nästa bolag läses
jämförelsen om; har raderna ändrats sedan du bekräftade publiceras inget där.
Ett fel stoppar bara sitt bolag. Utloggning, en samtidig sparning och ett
svar som inte kom fram stoppar resten: läs in igen innan du försöker på nytt.

Spelbordets kort på bolagets sida har samma regel: **Publicera** syns alltid
och är gråad med orsaken (**Inget skiljer från det publicerade.**,
**Åtgärda hindret först.**) när det inte finns något att publicera.

### Miljö: dealerns versioner

Fliken **Miljö** samlar dealerns uppmätta versioner (underlag, bakgrund,
bordsgrafik och stol enligt standard V3), **Landningar** och de miljöer som
tillåter dealern. Gamla adresser med `flik=studio` och `flik=landningar` öppnar
den, och `version=<id>` (korten under **Miljöer**) öppnar den med versionen vald. Fliken visar
den senast sparade versionen, eller att dealern inte har någon; den skapar inget
utkast. **Nytt underlag** öppnar ett tomt formulär. Du börjar med ett foto, en tyst video, en beskrivning eller en kombination.
Välj en fil, dra den till underlagsrutan eller klistra in en bild där. Bilder
bevaras utan omritning eller beskärning; bildutsnittet är separat. Videon tas in
som en alternativ vilokandidat. Servern läser originalfilen och kräver att den
saknar ljudspår, även när du utgår från en sparad version. Välj MP4 med fast
bildfrekvens; en fil vars ljudspår inte kan verifieras stoppas.
Ingen version kopplas automatiskt till ett spel.

**Spara ny version** fryser beskrivning, underlag, bildutsnitt och valda material.
Formuläret räknas som osparat först när något ändrats; då visar sidhuvudet
**Osparat: ny miljöversion** och sidan går inte att lämna förrän du sparar eller
kastar utkastet. **Spara och publicera** sparar också en ändrad, giltig version
(som kandidat; den publiceras inte) och säger annars i rutan varför den inte sparas.
**Utgå från denna version** skapar ett nytt utkast; föregående version behålls.
En samtidig ändring stoppar sparningen. **Läs in senaste** uppdaterar revisionen
och versionslistan utan att kasta ditt utkast. Ett redan överfört videounderlag
återanvänds när en avbruten versionssparning provas igen.

**V3 är en kompatibilitetsstandard**, medan varje dealer- och materialversion
har sin egen identitet. Importera filens V3-manifest under avancerad metadata.
Kontrollen skiljer matchande bytes och format från okända bindningar eller
kalibrering. Ett sparat underlag, filnamn eller en V3-märkning ger inget
spel-/bildgodkännande. Se [standard och materialversioner](../../../docs/media/PRESENTATION-RUNTIME.md#v3-standard-och-materialversioner).

Bakgrunder kan skapas med det befintliga AI-flödet och väljas som underlag.
**Lägg till material** tar emot bakgrund, bord och stol som PNG, JPEG eller WebP
under 3,9 MB. Välj bilden och dess eventuella V3-manifest; originalets transparens
och bytes behålls. Varje uppladdning får en egen materialversion som väljs i
utkastet. En revisionskonflikt kan uppdateras i dialogen utan att välja om filen.

**Skapa stol med AI** ritar en stol bakom dealern efter dealerns filmade profil,
som ger storlek och vinkel. Dialogen visar serverns modell, pris per bild och
dagens gräns innan något beställs. Välj ett förslag, ge det ett namn och
**Använd**: stolen sparas som dealerns materialversion med serverns V3-manifest
och väljs i utkastet. Har utkastets bordsgrafik ett `tableId` binds stolen till
samma bord. Placeringen är **Ej verifierad** tills den granskats. Utan filmad
profil säger dialogen det i stället för att erbjuda en beställning.

Ett bords V3-manifest kan bära en uppmätt placering per filmbank (dealers med
samma Landningar, till exempel PAOW). Banken pekar ut sitt **Standardbord** med
exakt bild; placeringen för banken visas då som **Uppmätt** (*Uppmätt placering
för filmbanken PAOW (2026-11-05)*). Se [Standardbord per
filmbank](../../../docs/media/PRESENTATION-RUNTIME.md#standardbord-per-filmbank).

Bord och stol kan visas tillsammans enligt manifestens sparade placering på
scenplanet. Om deras `tableId` skiljer sig visas avvikelsen. Utan placering visas
en materialbild; ingen passning gissas. Dessa materialversioner är underlag i
studion. Spelplacering och det spelbara biblioteket hanteras fortfarande i
de äldre miljöerna under **Miljöer**. **Öppna i Lager och placering** öppnar
den första äldre miljön som tillåter dealern; med en vald version visar
editorn versionens delar överst, med V3-kontrollen per del (**Uppmätt**,
**Avvikelse** eller **Ej verifierad**) och var den äldre miljön avviker:
annan fil, inget val eller stol, som äldre miljöer saknar. Placeringen i en
äldre miljö sätts för hand och räknas alltid som avsteg från versionens
uppmätta bindning. Sparning av en miljöversion beställer inga betalda
AI-jobb. Versionerna ligger i den befintliga
Forge-journalen; en miljö som saknar den visar ett lagringsfel och tillåter inte sparning.

### Klippkarta

Fliken **Klipp** visar **Spel** (Blackjack eller Roulette), **Miljö** och länken
**Lager och placering** (miljöns editor under Miljöer). **Spelbord och publicering** låter dig välja bolag
och spelbord för sammanhang; kartan visar ändå alltid projektutkastet, och ett
valt spelbord gör inte en ändring rumsspecifik. **Spara utkast** sparar utan
att publicera; [Spara och publicera](#spara-och-publicera) överst på sidan
sparar och publicerar i ett steg.

Kartan kan zoomas, panoreras och ordnas; **Visa alla kort** och **Återställ
placering** ändrar inga kopplingar. **Förhandsvisa och redigera** öppnar
klippet i lådan, som har **Klipp**, **Körregel** och **Lägg till klipp**;
**Klippguide** förklarar handlingen och poserna.

Kategorierna är spelhandlingar (plats 1–7, dealerns öppna och dolda kort,
vändning, **Övergångar**), **Vila**, **Talade repliker** och **Dealer kommer
in / går ut**. En position utan klipp hoppas över i spelet; kortet visas ändå.

**Dealer kommer in / går ut** har två fack, entré och utgång, för
helscensklipp i 16:9 med miljön inbakad (ingen grön bakgrund, ingen friläggning,
ingen poskedja). Klippet ritas över hela spelbilden i stället för som dealerlager.
Tomma fack spärrar varken spel eller publicering, och kortet visar ett
uppladdat men obundet klipp som obundet. Första kopplingen lägger facket i
projektutkastet; sparningen kräver att spelmotorn läser v46.

**Lobbymedia** finns på grundloopens kort under **Vila**: lobbyns dealerkort
visar en stillbild och en kort tyst loop som spelmotorn härleder ur den
kopplade grundloopen (kvadratiskt utsnitt kring huvud och skuldror, grön
bakgrund ersatt med lobbyns vita duk). När en dealer får sin grundloop sparad
och saknar lobbymedia skapas de av sig själva en stund efter sparningen, även
om kartan inte är öppen; befintlig lobbymedia ersätts aldrig av sig själv.
Saknas de ändå, eller har grundloopen bytts, skapas de när kartan öppnas med
sparat utkast; **Skapa lobbymedia ur grundloopen** / **Skapa om** gör samma
sak på begäran. Ett osparat utkast väntar: spara först. Filerna blir material (**Material**,
rollen lobbymedia), äldre versioner arkiveras, och spelborden måste
publiceras om innan lobbyn visar de nya. Tills en dealer har lobbymedia visar
lobbyn dealerns namn. Sparningen kräver att spelmotorn läser v47.

#### Lägg till klipp

**Lägg till klipp** (`?flik=klipp&panel=intake`) har två vägar: **Ladda upp
filer** och **Importera mapp**.

1. Dra in filer eller en mapp på kartan, eller släpp en fil på ett kort för ett
   bestämt fack. Varje fil visas med stillbild, föreslaget fack (**Kategori ›
   Situation**), roll (**Standard** när facket saknar standard, annars
   **Variant**) och hur säkert förslaget är.
2. **Osäker · välj fack**: välj fack i listan eller dra kortet till rätt
   kategori. Kartan visar vilka fack som tar emot filen.
3. **Godkänn och spara** laddar upp klippen som tagningar i sina fack och visar
   ett kvitto per fil.
4. Välj standard eller variant, eller **Öppna facket i kartan**, och **Spara
   utkast**.

MP4 och WebM stöds, högst 128 MiB per fil. Grön bakgrund är förval;
transparent bakgrund är spärrad för import. Klipp till **Dealer kommer in /
går ut** sparas alltid opaka, oavsett valet av bakgrund i omgången, och intaget
frågar inte efter grön bakgrund för dem; filnamn med `enter`, `entre`,
`kommer-in`, `exit`, `utgang` eller `gar-ut` föreslår facket. Talklipp väntar på
granskning i talfacket. Filer med fel försöks inte om automatiskt.
Roulettefilmer laddas upp via respektive kort.

**Importera mapp** (`?flik=klipp&tool=import`) tar upp till 30 filer: välj
**Bakgrund för hela omgången** och **Sortera klippen**, granska facken och
placera klippen.

#### Namnge filerna

Intaget läser filnamnet och mappens namn. **Så namnger du filerna** visar
mönster och exempel. Mönstret är
`<dealer>_<fack>[_<poskedja>][_<språk>_<nr>]`, med `_` eller `-` som avdelare:

- Vila: `dragan_idle.mp4` är standardvilan. Den andas bara och händerna ligger
  stilla. Beteendeklipp heter `dragan_vila_<beteende>_<nr>`, till exempel
  `dragan_vila_blick_01.mp4` eller `dragan_vila_ror-handerna_01.mp4`. Intaget
  föreslår dem som **Variant**, aldrig som **Standard**, och varnar. Det gäller
  också klipp i mappen `idle-v2/`. Övergångar: `dragan_vila_till_redo.mp4`
  (**Till skon**) och `dragan_redo_till_vila.mp4` (**Från skon**).
- Utdelning: `pos1`–`pos7` är plats 1–7, `posdealer` dealerns öppna kort,
  `hole` dolt kort, `flip` vändning. Suffixet anger var händerna börjar och
  slutar: utan suffix REDO → REDO, `-i` börjar i VILA, `-v` slutar i VILA,
  `-iv` båda. Dolt kort slutar alltid i VILA och vändningen går VILA → VILA.
  Exempel: `dragan_pos3-iv.mp4`. Kevins äldre `-u` och `-iu` får samma
  poskedja som `-v` och `-iv` men är andra filmer, som den filmade utdelningen
  aldrig använder (för `hole` och `flip` är de kopior av filen utan suffix
  respektive `-i`). Ladda inte upp dem.
- Repliker: `<replik>_<språk>_<nr>`, till exempel `dragan_goodluck_sv_1.mp4`.
- Dealer kommer in / går ut: `dragan-enter-palma.mp4` och `dragan-exit-palma.mp4`
  (helscen 1920 × 1080). Dealer Factorys `dragan_scen_enter_01.mp4` tolkas likadant.
  Bind bara helscensversionen, aldrig dealerplanets gröna källklipp.
- Tysta reaktioner, till exempel `dragan_settle_win.mp4` och `dragan_turn.mp4`,
  föreslås till **Vila** som beteendeklipp. Tur och resultat styr när klipp spelas
  men är inga egna fack.

Namnet föreslår; du granskar innehåll och fack innan du sparar.

#### Vila och körregel

Grundloopen är standardvilan. Den andas bara: bröstet rör sig och händerna ligger
stilla. Ett klipp som rör händerna, kliar sig, blinkar eller blickar är ett
beteendeklipp och blir aldrig grundloop. Grundloopen är också källan till
lobbymedia och ramen för passningen, så byts den ska klippen mätas om.

Tryck på ett klipp i steget **Vila** på dealerns sida **Klipp**. Rutan till
höger visar tagningarna och, för ett beteendeklipp, **Körregel**: hur klippet
startar medan dealern väntar. Det sparade valet är förvalt, och ett val sparas
direkt.

- **Av**: spelas bara när du provar klippet.
- **Ibland**: startar av sig själv och går tillbaka till vilan, oavsett
  scenens **Klippval**. Välj **Ofta** (var 15:e sekund), **Ibland** (var
  25:e) eller **Sällan** (var 60:e); variation, paus och tak per minut följer
  med.
- **Vid spelhändelse**: startar efter vald händelse (spelarens tur, varje
  resultat, blackjack, dealern över 21, vinst, oavgjort eller förlust), när
  scenens **Klippval** står på **Automatiskt** eller **OpenClaw styr**.
  Utan vald händelse blir det spelarens tur. **Spelaren säger** tas bort,
  eftersom frasen bara gäller **OpenClaw**. Byter du till ett annat val tas
  händelsen bort, så att klippet inte längre startar vid den.
- **OpenClaw**: OpenClaw väljer klippet i chatten eller vid tur och resultat,
  när scenens **Klippval** står på **OpenClaw styr** (förvalet för nya
  scener). En matchande händelseregel går först, och utan klipp på
  **OpenClaw** spelas standard direkt utan AI-anrop. Fältet **Vad klippet
  visar** (högst 80 tecken) krävs; utan det deltar klippet inte i
  chatturvalet. **Spelaren säger** är frivilligt: skriver spelaren de orden i
  chatten spelas klippet direkt. Tryck **Spara OpenClaw** eller **Spara
  texten**.

Ett klipp i facket som inte är med i vilan än blir beteendeklipp när du väljer
en körregel. Klippkartan visar valet under klippets namn, till exempel
**Ibland · var 25:e sekund** eller **Vid spelhändelse · vinst**. Ett
beteendeklipp ska vara tyst och återgå till vila; det skapar aldrig tal och
ändrar aldrig spelresultat. Spelborden får ändringen med
[Spara och publicera](#spara-och-publicera).

#### Sammanhängande vilosekvens

En dealer med vilosekvens (Kevins urval, till exempel Dragan) spelar sina
viloklipp i ett viktat urval: knäppta händer i insatsfasen, händerna mot
bordet under spelarens beslut, och övergångar spelas färdigt före nästa pose.
För den dealern har **Körregel** också valet **I vilosekvensen**, som är
förvalt för sekvensens klipp. **Av** och **Ibland** går inte i sekvensen, och
**Vid spelhändelse** och **OpenClaw** går bara för ett klipp som börjar och
slutar i vila; då spelas det en gång och sekvensen fortsätter. Rutan säger
varför ett val inte går. Ett klipp som inte är med i sekvensen kan inte få en
körregel här, och urvalet i sekvensen ändras inte i Admin.

#### Övergångar och delat bord

**Övergångar** har **Till skon** (VILA → REDO, före första givningen) och
**Från skon** (REDO → VILA, efter sista). Välj en annan film i facket och
**Lägg till som variant** för att behålla standardklippet. **Koppla för delat
bord** i givklippets panel kopplar de filmer som behövs med dealerns valda
skoklipp; **Koppla hela givbanken** behåller sitt tidigare urval. Ingen knapp
godkänner film eller tal. **Spara och publicera** sparar och publicerar i ett steg.

### Röst och persona

Talkedjan byggs om, likadant för alla dealers; verktygen fungerar som i dag.

**Inspelat tal** från talkedjan behöver inget klick: varje ny tagning är
**Klar** direkt och blir standard i sitt talfack (ett tomt fack, ett fack med
den tysta gesten eller med en äldre tagning på samma språk). Du ser och byter
tagningarna på fliken **Klipp**, i steget **Tal**:

1. Tryck på en replik. Rutan till höger visar facket med tagningarna,
   högsta tagningsnumret först (svenska före engelska vid samma nummer).
   Tagningarna heter som facket de matchar: *Tagning 3*, annars fackets namn
   (*Plats 3*), och i vilan som i klippkartan (*Grundloop*, *Blinkar lugnt*).
   Filens namn och hash står under **Tekniska detaljer**.
2. Välj en tagning och spela den med ljud. **Underkänn** stoppar den;
   **Ta bort bedömning** och **Godkänn tal** finns för en tagning som väntar.
3. **Sätt som standard i facket** gör en annan tagning till den som spelas.
   Det sparas direkt.
4. Välj **Spara och publicera** överst; först då används tagningarna vid
   spelborden.

Samma ruta finns för alla fack: **Ladda upp klipp** lägger en fil i facket
(grön bakgrund är förval; ett tomt fack får filen som standard direkt) och
**Ta bort** tar bort den valda tagningen efter serverns kontroll.

Status per tagning: **Klar** (godkänd, automatiskt eller av dig),
**Underkänt**, **Väntar på granskning** eller **Saknar talkvitto** (kan inte
godkännas). **Godkänn tal** kräver en verifierad inspelning. Bedömningen binds
till filens exakta hash, text, språk och tagning; den är ingen mätning av
läppsynk. En underkänd tagning spelas inte.

**Röst** är ett formulär: **Röstleverantör** (förval ElevenLabs), **Röst-id**,
**Modell** (förval `eleven_multilingual_v2`) och **Språk**. **Visa fler val**
har färdiga röster och egna röstinställningar. **Slumpa kvinnoröst** och
**Slumpa mansröst** väljer en av ElevenLabs egna röster och sparar den
direkt. Ett fel säger vilket fält som saknas eller är fel.

**Genererat tal · AI-röst** och **Realtidstal** kräver en verifierad
röstprofil; dealers utan en sådan har **Förbered röstprofil för
realtidstal**. Att spara en röstprofil gör inget betalt prov och godkänner
ingen läppsynk.

**Referenstyp** under realtidstal: **Stillbild** (en ruta ur dealerns egen
video, stillbildsvägen) eller **Rörlig** (dealerns bank, `motion-video`).
En rörlig referens kan alltid sparas som förberedelse; bankbygget tar den
valda positionen som vilaruta och kräver steg om 125 ms (hel ruta i 24 fps).
**Begär AI-tal** går att slå på för en rörlig referens bara när miljöns
driftprofil för dealern har en bankhash (`CROUPIER_STUDIO_MOVING_DRIFT_PROFILES`
på Vercel); servern vägrar annars sparningen (`studio_speech_bank_missing`),
utom för en redan begärd profil med samma referens (rösten får bytas).
Referensen ska vara ett av bankens klipp. Referenstypen kan inte
bytas medan AI-tal är begärt. Paows körning:
[PAOW-BANK-KORNING](../../../docs/media/PAOW-BANK-KORNING.md).

**Personlighet och beteende** styr dealerns textchatt och OpenClaws val
bland godkända reaktionsklipp. **Ändra personlighet** öppnar språk, ton och
personlighet, stil vid klippval och svarslängd (högst en eller två meningar,
40–220 tecken). **Regler för bordet** står under formuläret och gäller alltid;
de kan inte ändras här. **Spara personlighet** sparar i projektutkastet med
revisionskontroll. Publicera spelbordet för att använda den. En dealer utan
sparad eller inbyggd personlighet visar **Automatisk persona · redigera för att
anpassa**: neutral och vänlig ton, dealerns namn som rollnamn, högst två
meningar och 130 tecken och spelbordets språk (**Spelbordets språk**; utan
spelbord engelska). En sparad personlighet gäller före den automatiska.

Under talpanelen finns:

- **Taldrift**: talets GPU-läge. Välj Av, Sparläge eller Varm och en
  GPU-profil; servern avgör vilka val som går. **Använd läge** sparar
  önskemålet. **Stoppa drift** begär Av; först en färsk observation bekräftar
  stoppet. Vid ändrad revision: **Uppdatera status** och **Läs in sparat val**
  innan du gör om valet.
- **Svarsbibliotek**: dealerns sparade AI-svar med exakt text, ljud och video.
  Biblioteket startar ingen generering och publicerar inga klipp.
- **Dialogtest** (`?flik=tal&verktyg=dialog`): chatta med dealerns sparade
  AI-inställningar, inte med inspelade tagningar.

**Prova Dragans publicerade chatt och tal**: välj Sparläge under Taldrift när
servern tillåter tal och kontrollera att spelbordets miljö har **Automatik
/ OpenClaw** satt till **Aktiv** för Tal. Öppna lobbyn och välj bolag,
spelbord och Dragan. Ställ en kort textfråga och kontrollera röst, ljud,
munrörelser och återgång till vila. Avsluta med **Stoppa drift** och vänta på
bekräftat Av.

### Miljö › Landningar

Visar hur dealerns givklipp är kopplade och miljöerna som tillåter
dealern. Bordsgrafiken ritas efter dealern, inte
tvärtom; lagrens storlek och läge ändras under Miljöer.

En egen dealer kan importera **filmed_profile.json** från dealerfabriken här.
Ladda upp klippen till rätt dealer och mät deras speltid först. Spara eller
ångra osparade ändringar i klippkartan, välj filen och klicka **Importera profil**.
Fel visas med berörd tagning och nästa åtgärd. Gå sedan till Klippkarta,
**Koppla för delat bord** och spara. Granska kortkontakt och tal före publicering.
Importen publicerar inget spelbord och godkänner inget tal.

### Används av

Spelbord, bolag och miljöer som använder dealern, och **Alla kopplingar**
(samma läsning som System › Beroenden).

### Inställningar

- **Redo för spel**: checklistan (giv, vila, tal, minst en miljö). Den visar
  läget.
- Dealerns klipp och kategorier: **Set & kategorier** och **Klipp**, med
  **Ta bort** per klipp. Hela dealern tas bort med **Ta bort** i dealerns meny
  (se [Ta bort](#ta-bort)).
- **Tekniska detaljer**: dealer-id, lagringsmapp och miljöer.

## Miljöer

En miljöversion är en sparad V3-uppsättning för en dealer: underlag, bakgrund,
bordsgrafik och stol (standard V3). Sidan visar först **Miljöer (V3,
uppmätta)**, ett kort per sparad version, byggt som de äldre
miljöernas kort: bild (versionens bakgrund och bordsgrafik, bordet på sin
uppmätta placering), namnet utan titelns hash, chippen **Kandidat** och
**Kontroll:** med V3-kontrollens sämsta del (**Uppmätt**, **Avvikelse** eller
**Ej verifierad**), dealern och en rad med versionsnummer och hash. Ingen
version är bunden till ett spelbord ännu, så kortet visar inget **Används
av**. Kortet öppnar dealerns flik **Miljö** med versionen vald. **Ny miljö**
frågar efter dealer och öppnar dealerns Miljö, där **Nytt underlag** börjar
versionen.

Under **Äldre miljöer (V2, fritt placerade)** ligger de fritt placerade
miljöerna. En äldre
miljö placerar bakgrund, dealer och bordsgrafik för hand för dator och mobil
och säger vilka dealers och vilket material den tillåter. Spelborden binds
till äldre miljöer tills de flyttats till uppmätta, och flera spelbord kan dela
samma miljö. Filerna laddas upp under **Material**; miljön väljer vad den
tillåter.

En äldre miljö öppnas i en egen
vy med tre delar: **Lager och placering**, **Lobbybild** och **Används av**,
sist **Ta bort miljön**. Lager och placering är den enda editorn för miljön;
klippkartans gamla lagerpanel är borttagen och länkar hit.
**Alla miljöer** leder tillbaka. Gamla bokmärken (`tab=miljoer`, `tab=mallar`,
`tab=material`, `tab=bakgrunder` och så vidare) öppnar rätt sida.
Öppnas miljön från ett spelbord (portalen, **Beroenden**, bolagets
spelbordslista) står spelbordet överst, och **Lager och placering** kan
publicera den sparade placeringen för det bolaget; använder spelbordet en annan
miljö länkar rutan dit. Medan en fil laddas upp i miljön går det inte att lämna
sidan. Miljöerna läses bara på sidan **Miljöer**.

### Äldre miljöer

Korten visar varje äldre miljö med dealers och spelbord som använder den. Välj ett
kort för att öppna miljön. **Ny äldre miljö** frågar efter namn och dealer och
skapar miljön i utkastet; det tekniska id:t skapas automatiskt. Kortet visar
lobbybilden, annars bakgrunden och bordsgrafiken på sin placering för dator.

- **Lobbybild – visas i lobbyn och Admin, aldrig i spelet**: välj en av
  miljöns bilder eller **Ingen lobbybild**. **Exportera lobbybild** ritar den
  sparade miljön för dator (1920 × 1080: bakgrund, bordsgrafik och dealern på
  sin placering) och sparar den som nytt material, "<Miljö> · lobbybild v2".
  Spara utkastet först. Den nya bilden väljs i utkastet. Miljöns äldre
  exporterade bilder som ingen miljö visar läggs undan i registret (de
  räknas inte som bakgrund eller bordsgrafik); den bild miljön visar ligger kvar. Lobbyn visar lobbybilden, annars den publicerade bakgrunden, annars en
  designillustration. Insatsprofilen väljer ingen bild.
- **Lager och placering**: **Spel** (Blackjack eller Roulette) väljer vad
  som förhandsvisas och placeras. **Redigera gemensam miljö** låser upp
  miljön. Längst ned visar **Förhandsvisning av den sparade miljön**
  dealerns vila i miljön.
- **Används av**: spelborden som använder miljön, med länk till spelbordet.
  Publicering sker i spelbordet. Ett öppet blackjackbord utan publicerade
  spelinställningar står som **Förbereds** med varningen "Saknar
  spelinställningar – spelare kan inte sätta sig" och en länk till
  **Spelinställningar**.
- **Ta bort miljön**: **Ta bort** med serverns kontroll (se [Ta bort](#ta-bort)).
  Spara eller kasta utkastet först; dialogen visar vilka spelbord, bolag och
  tilldelningar som påverkas eller stoppar.
- **Dealers i den gemensamma miljön** och **Förvald dealer**: här tillåter du
  dealern i miljön, steg 7 i arbetsgången.
- Panelen följer arbetsordningen: **Redigera gemensam miljö**, format,
  **Förhandsvisa och placera**, spelbilden och sedan tre hopfällda rubriker.
  Ändringarna sparas med **Spara utkast** överst på sidan.
- **Förhandsvisa och placera** växlar mellan tillåtet material utan att ändra
  förval eller spelbord.
- **Standardbord**: när dealerns filmbank (till exempel PAOW) har ett
  Standardbord visar en tyst rad läget, till exempel **Standard från
  filmbanken PAOW (uppmätt 2026-11-05)**, **Standardbordet är inte uppladdat
  än** eller **Standardbordet saknar uppmätt placering för den här
  filmbanken**. En ny miljö utan förvald bordsgrafik och utan egen placering
  får bankens Standardbord i utkastet när du väljer **Redigera gemensam
  miljö**, även om ett alternativ visas i förhandsvisningen: Standardbordet som
  förval, så att spelbordets Materialval visar det, bordets och dealerns
  placering i båda formaten och kort och marker för bordet. En miljö med
  förvald bordsgrafik eller egen placering rörs inte. **Återställ till
  standarden** (sekundär) sätter standarden för bordsgrafiken i vyn igen och
  visas bara när något skiljer; placeringen gäller all bordsgrafik i miljön. Spara med **Spara utkast** som vanligt; placeringen
  kan ändras efteråt. Bordets kontaktrad följer med, så att dealerns kropp står
  bakom relingen och händerna ligger på filten.
- Välj **Mobil** eller **Desktop**. Kortpunkter, marker, kortstorlek,
  kortvisning och spridning sparas per bordsgrafik och format. Dealer,
  bakgrund och bordsgrafikens storlek placeras en gång per format.
- **Flytta och skala alla lager tillsammans** flyttar dealer, bakgrund och bordsgrafik med
  bibehållet avstånd. **Storlek och placering** justerar ett lager i taget;
  bordsbredden är 10–400 procent av scenbredden.
- Raden under spelbilden säger vad som hindrar: redigeringen är inte påslagen,
  en uppladdning eller sparning pågår, lagret saknar tillåtet material (lägg
  till det under **Tillåtna dealers och material**) eller lagret ligger utanför
  bilden (då nämns fältet under **Exakta värden** som ska ändras).
- **Spelknappar och chatt** anger önskad placering; spelet flyttar kontroller
  som annars skulle täcka kort eller menyer.
- **Tillåtna dealers och material** (fällt under spelbilden): dealers som
  spelborden får välja, förvald dealer samt uppladdning och papperskorg för
  bakgrunder och bordsgrafik.
- **Uppspelning och händelser** (fällt under spelbilden): klipp på bakgrund
  och bordsgrafik, bakgrundens händelser och bakgrundsljud.
- **Klippval** (hur spelet väljer dealerns klipp per fas) ställs inte in här
  utan på scenens sida; verktyget länkar dit. **OpenClaw styr** gör allt
  **Automatiskt** gör: ett klipp eller alternativ med bara regelval spelas när
  dess villkor matchar, och OpenClaw väljer bland dem som är markerade OpenClaw.

#### Kort och marker

- Läget **Kort och marker** visar tre lager per plats: **Plats** (där
  spelaren sätter sig; står där insatsen ligger och flyttas med **Insats**),
  **Insats** (där markerna läggs, gul oval) och **Landning** (där korten
  landar, vit ruta; D är dealerns kort). De sparas per bordsgrafik och format
  och ritas ovanpå bordsgrafiken i spelvyn.
- **Autoskala efter dealern** låter kortens landning, storlek och marker följa
  filmen. Utan den används de sparade kortpunkterna.
- Grupperna **Landning** och **Insats**: **Landningarna följer** och
  **Insatserna följer** väljer **Bordsgrafiken**, **Dealern** eller **Ligg
  still i spelbilden**. Bytet bevarar placeringen. **Insatserna följer
  landningarna** lägger markerna under korten.
- Dra en punkt i förhandsvisningen eller välj **Flytta punkt** (till exempel
  **Plats 3 · landning** eller **Plats 3 · insats**). **Återställ sparade
  landningar/insatser** gäller bara vald grupp i aktuellt format. Desktop har sju
  platser och en dealerplats; mobilen visar också alla sju, med mindre rutor.
- **Kortvisning** väljer **På bordet** eller **Upplyfta**. När dealerns film
  lägger korten är förvalet **Upplyfta**: kortet har samma form som kortet i
  filmen.
- **Hämta kort och marker från** kopierar båda formatens placering från en
  annan tillåten bordsgrafik och ersätter den valda bordsgrafikens.

#### Levande lager

Bakgrund och bordsgrafik kan ha en stillbild eller ljudlös MP4/WebM-loop som
grund och korta klipp ovanpå.

1. Välj grundbild eller videoloop och se till att lagret är aktivt.
2. Ladda upp det korta klippet och markera det som tillåtet för samma lager.
   Ett klipp för bordsgrafiken ska ha samma pixelmått som dess basbild.
3. Lägg till klippet under **Bakgrundsklipp** respektive bordsklipp. Förvalet
   **Automatiskt · tidsintervall** styrs av **Spela var (sekunder)** och
   **Variation ± (sekunder)**; alternativet är **Spelhändelse**. **Prova
   klipp** spelar det utan att spara.

Bordsklipp spelas bara över standardbordsgrafiken; kort och insatser följer
basbilden.

#### Bakgrundens händelser

Under **Bakgrundens händelser** skapar du ljuszoner på en tillåten bakgrundsbild.
Namnge zonen, beskriv händelsen och välj placering, effekt och styrka. Händelsen
kan gå löpande, styras av ett klick eller återkomma med intervall, tidsvariation
och sannolikhet. Dagsljus har ett eget tidsförlopp. Med **Av/på** eller **Ett
tillfälle** klickar spelaren direkt på zonen i spelet; zonens namn är knappens
namn för skärmläsare.

En exporterad animationsprofil kan importeras tillsammans med **Bakgrundens
V3-metadata** och de rörelse- eller ljudfiler som saknas. Alla filer måste
matcha exakt; zonerna kan inte flyttas till en annan bildversion. Rörelseklipp
ska vara tysta MP4. **Lägg till eget bakgrundsljud** tar okomprimerad WAV,
högst tio minuter och 40 MiB. Ljudet är av tills spelaren aktiverar det.

Effekten **Egen rörelse · videoklipp** har **Skapa bakgrundsloop**. Dialogen
visar serverns modell, pris, längd och dagens gräns innan något beställs, och
om modellen sluter loopen med samma första och sista bildruta. **Beställ loop**
skickar bara zonen till Runway; när klippet är klart registreras det som tyst
bakgrundsvideo i biblioteket och fylls i effektens klipp. Välj sedan **Använd i
miljöutkast**. Avstängd loop, saknad modell (`missing_model`), saknad nyckel och
nådd dagsgräns visas som läge i dialogen, utan beställning. Vid osäkert utfall
visas jobbets id; jobbet kan synas i Runway-portalen, så beställ inte igen innan
du kontrollerat där. Stänger du dialogen medan klippet skapas fortsätter jobbet,
och klippet hämtas när du öppnar **Skapa bakgrundsloop** på samma zon igen (inte
efter att sidan laddats om).

Avsnittet **Panorering** låter spelaren dra bakgrunden i sidled bakom bordet;
bord, dealer och kort står still. Bocka i **Aktiverad**, ställ in **Räckvidd på
dator** och **Räckvidd i mobil** (hur långt bilden flyttas åt varje håll, i
procent av bredden; förval 9 % och 72 %) och **Återcentrering** i sekunder
(förval 6, väntetiden efter piltangenterna; 0 betyder att bilden stannar där
spelaren släppte den). Släpper spelaren bilden fjädrar den tillbaka direkt.
Bilden förstoras 1,2 gånger så att den räcker till panoreringen; förhandsvisningen
och lobbybilden visar mitten. Ett panorama (bakgrund bredare än 16:9, minst
3840 × 1080) dras dessutom över hela sin extra bredd; bordet och dealern följer
bara räckvidden. Panoreringen kräver att spelservern läser den
(kapabilitet v49) innan miljön kan sparas.

Välj **Använd i miljöutkast**, prova reglagen i förhandsvisningen och spara
sedan miljöutkastet. Den publicerade miljöversionen låser både profil och filer.
Paus och dold flik fryser bakgrunden utan att köa missade händelser.
Ett byte av grundbild behåller inte den tidigare bildens zoner. Återställning
av borttagna filer aktiverar inte ljudet igen.

#### Spara och publicera placering

**Spara utkast** och **Kasta ändringar** står överst i miljön och gäller hela
utkastet. Spelborden får ändringen när de publiceras: öppna spelbordet under
**Används av** och välj **Publicera**.

## Material

Material (`/admin/material`) är ett galleri över allt material: bakgrunder (bild, film och panorama), bord, stolar,
detaljer (skon), dealernas lobbymedia och, under **Standarder**, bordsstandarden, scenramen och filmbankerna med de
dealers som bygger på dem. **Allt** är förvalet; filtren räknar sina kort.

Överst står standarden: **Standardbordet** (bord A), **Scenramen** (1920 × 1440) och **Filmbank för nya dealers**
(Standard 2). **Vad betyder det?** förklarar orden och länkar till ordlistan, och **Avviker från standarden** listar
för små bakgrunder, bord med fel mått, scener med eget bord och dealers som inte bygger på Standard 2.

Varje kort har en stor miniatyr, namnet (utan versionsnummer) och en tyst rad: vad det är, måtten och hur det gjordes
(**Uppladdad**, **Målad på bord A**, **Renderad i 3D**, **Gjord med AI**, **Gjord ur dealerns film** eller **Ur gamla
Dealer Studio**), och sedan var det används (scener och spelbord, eller dealern vars lobby visar det). Ett bord är
**Standardbord** eller **Eget bord**; ett eget bord får raden **Rätt mått 2048 × 928** eller **Fel mått**. En bakgrund
mindre än 1920 × 1080 märks **För liten**. Samma fil på flera ställen märks **Dubblett**. Material som är sparat hos en
dealer (från gamla Dealer Studio) säger **Sparad hos …** och om bordet är **Mätt** eller har ett **Förslag** för en
filmbank. Det har också **Ta bort**: dealerns sparade scener som använder det följer med, och materialet stannar bara
om det ensamt bär bordets uppmätta plats. Arkiverat material (till exempel en dealers tidigare lobbybild) märks
**Arkiverad** och kan alltid tas bort.

Filtret **Används inte** samlar det som ingen scen, inget spelbord och ingen dealers lobby använder: lösa rörelseklipp,
lobbymedia vars dealer är borttagen, arkiverat material och det som bara sparade scener i Arkivet pekar på. **Ta bort
allt som inte används** tar biblioteksfilerna i listan i en dialog.

Samma sak i flera versioner (samma fil eller samma namn, till exempel bord A i biblioteket och hos två dealers) står
samlad i en ram med antalet versioner och hur många som används i scener. **Ta bort de oanvända** tar bort
biblioteksversionerna som ingen scen eller dealer använder; minst en version blir alltid kvar.

Bakgrunder, bord och detaljer laddas upp i sina filter (PNG, JPEG, WebP, MP4 eller WebM, högst 128 MB); **Skapa med
AI** står bredvid bakgrunderna. Stolar och lobbymedia laddas inte upp här.

**Ersätt** på en bakgrund eller ett bord byter alla aktiva val till en annan fil
eller till standardens och behåller spelborden. Servern visar berörda miljöer,
spelbord och bolag, kontrollerar valet på nytt före bekräftelse och publicerar
ändringarna när du väljer **Ersätt**. Originalet finns kvar i biblioteket tills
du tar bort det, även om ett pågående spel har använt det.
Bordsgrafiken måste
passa samma spel och redan vara tillåten i varje berörd miljö, med egen
kalibrering där sådan finns. Händelsestyrda klipp som använder originalet
tas bort från de nya valen; de ersätts inte med andra filmer. Arkiverade
dealerutkast behålls.

**Ta bort** på kortet visar serverns kontroll (se [Ta bort](#ta-bort)). Material som en publicerad scen använder, och
lobbymedia som en dealer visar, har ingen **Ta bort**: kortet säger **Ersätt den först**, och servern stoppar
borttagningen så länge ett publicerat spelbord visar materialet. Använder bara sparade scener i Arkivet materialet säger
kortet **Används i … sparade scener i Arkivet**; dialogen listar dem, och de tas bort tillsammans med materialet (en
sparad scen som ensam bär bordets uppmätta plats blir i stället kvar utan materialet). Kryssa i flera kort och tryck
**Ta bort valda** för en samlad dialog: det som tas bort, vad som påverkas, vad som måste ersättas först och vad som
finns kvar. Efter **Bekräfta** tas filerna bort en i taget genom samma kontroll; ändras något under tiden stannar
resten och dialogen ber dig kontrollera igen. Spelborden förblir öppna: de visar en redan tillåten
reserv för bord eller bakgrund, eller lämnar lagret tomt, tills ett nytt val
publiceras. En bakgrundsupplevelse stängs av om någon av dess bundna filer
saknas. Pågående spel hindrar inte borttagningen. Ett uttryckligt byte till en
viss ersättare kontrollerar fortfarande dess speltyp och kalibrering.

#### Bord och bakgrund med AI

**Skapa med AI** i Bordsgrafik ritar bordet åt en vald dealer och miljö.
Spelbordets **Materialval** har länken **Skapa bord och bakgrund med AI för
spelbordet**, som öppnar samma dialog för det spelbordet.

- **Stil**: **Mörk lyx** (svart filt, rosenträ, guldkant) och **Aggressiv
  neon** (svart filt, magenta och cyan ljuslinje) först, sedan **Klassiskt
  casino** (grön filt, mahogny, guldrand) och de tre tidigare **Mörk studio**,
  **Varm lounge** och **Ljus studio**. **Fri** följer bara beskrivningen och
  inspirationsbilden; bildens dominerande färg blir bordets färg, mörkad
  tills boxarnas vita streck har kontrasten 3:1 mot filten.
- **Bredd**: bocken **Anpassa bordets bredd efter dealerns räckvidd** (på som
  standard) ritar bordet så att boxarna fyller 75 % av bordet. Bordsbredd %
  följer med till miljön för både dator och mobil; för PAOW blir det
  37,7 % på dator (tidigare 31,6 %) och 119 % på mobil (tidigare 100 %).
  Boxarna ritas exakt ur dealerns filmade profil, så korten landar i dem.
- **Använd**: välj ett förslag och **Använd**. Med bocken **Använd i miljön
  *miljö* och i spelbordet *spelbord*** (när dialogen öppnats från ett
  spelbord) tillåts materialet i miljön, blir standard, får sin
  bordsbredd och spelbordet publiceras, allt i en transaktion. Utan spelbord
  sparas miljön som utkast, och du publicerar själv. Utan bocken hamnar
  förslaget bara i biblioteket. Detta stoppar **Använd** (felet
  `studio_release_invalid` med skälet inom parentes); inget skrivs och
  materialet ligger kvar i biblioteket:
  - spelbordet har andra sparade men opublicerade ändringar, även ett
    utkast till spelinställningarna (`studio_release_other_changes`; utkastet
    står kvar), eller saknar publicerade spelinställningar
    (`studio_room_game_config_missing`);
  - spelbordet använder en annan miljö (`ai_adopt_other_template`), eller
    miljön eller materialet finns inte (`ai_adopt_template_missing`,
    `ai_adopt_material_missing`);
  - bolaget eller spelbordet har ett eget val som döljer miljöns standard
    (`ai_adopt_room_choice`); välj då materialet under Materialval;
  - en ny bredd skulle nå ett annat öppet spelbord hos bolaget på samma
    miljö som visar ett annat bord, t.ex. Privé
    (`ai_adopt_other_room_table`): bredden gäller hela miljön;
  - bordsgrafiken passar inte miljöns dealers eller placering
    (`ai_adopt_table_misfit`), eller ett äldre AI-bord i miljön skulle bli
    felpassat av den nya bredden (`ai_adopt_template_table_misfit`): ta bort
    det ur miljön eller rita om det;
  - samma material är redan live, så inget skiljer sig
    (`studio_release_unchanged`).
- **Tema**: **Skapa bordsgrafik + bakgrund** skapar bordsgrafik
  och bakgrund parallellt med samma beskrivning, stil och inspirationsbild;
  välj ett av varje och **Använd** lägger in båda. Lobbybilden hoppas över
  och dialogen säger det: scenexporten och rollen illustration finns inte
  ännu.

## Bolag och spelbord

- **Bolag**: alla bolag med status, tilldelningens version och antal
  spelbord; ett bolag som arkiverades före Ta bort är märkt **arkiverat**.
  **Nytt bolag** skapar bolaget och bjuder in dess första administratör;
  nästa steg är **Till bolagets tilldelning**.
- **Alla spelbord**: alla bolags spelbord, filtrerbara per bolag. **Nytt
  spelbord** förväljer dealer (bara en med hela klippbanken), miljö, namn,
  språk och insatsprofil; allt går att ändra under Avancerat. **Skapa och
  publicera** låser eller kopierar miljön, mäter omätta klipp och skapar
  spelbordet öppet med tilldelning och spelinställningar i en publicering.
  Stannar kedjan visas en mening och en knapp; ett nytt försök använder samma
  miljö. Bakgrund och bordsgrafik väljer du efteråt under Materialval.
  Spelbord som arkiverades före Ta bort listas under **Arkiverade spelbord**
  och kan bara tas bort.

### Ett bolag

Bolaget öppnas på **Spelbord**. Gamla Tilldelning-länkar öppnar **Versioner**; gamla `?flik=utseende`-länkar öppnar Spelbord (materialvalet ändras på spelbordet). Övriga gamla flikadresser leder vidare:
`?flik=spelare` och `?flik=integration` till Spelbord, `?flik=journal` till
Inställningar. Spelare och ekonomi per bolag kommer tillbaka när spelarna
hör till ett bolag; tills dess finns de under Konton › Spelarkonton, och
API-nycklarna under System › Integration.

- **Spelbord**: bolagets spelbord, **Nytt spelbord**, startadress per
  spelbord och bolagets arkiverade spelbord (bara **Ta bort**). Materialval, dealer, spelinställningar
  och publicering ändras på varje spelbord.
- **Versioner › Tilldelning**: en form med en knapp. Kryssa i de miljöer bolaget får
  använda; dealers, bakgrunder och bordsgrafik följer med via miljöerna.
  Markeringarna ersätter urvalet, så behåll alla miljöer bolaget fortsatt
  ska ha. Under **Tilldelat bolaget** väljer du vad bolaget får ändra själv i
  Partnerportalen: dealer, bordsgrafik och bakgrund (bara där miljön
  tillåter det; annars *Låst i miljön*), bordsspråk, insatsprofil och
  paus, och vilka insatsprofiler och språk bolaget väljer bland. Ett upplåst
  språk eller en upplåst insatsprofil kräver minst ett alternativ.
  **Publicera** sparar urvalet och det bolaget får ändra tillsammans, som en
  ny version och en publiceringsrad i journalen. Båda ändras eller inget.
  Tilldelningen kontrolleras mot de valda miljöerna. Partnerportalen läser
  resultatet direkt. Vid versionskonflikt eller osäkert nätutfall: läs in
  bolaget före ett nytt försök. Dina val finns kvar när publiceringen nekas.
  Under formuläret listar **Publicerade versioner** bolagets publiceringar ur
  journalen.
- **Team**: medlemmar, roller och inbjudningar. Ett fält
  tar ny e-post eller ett befintligt partnerkontos användarnamn; en ny adress
  får en aktiveringslänk. **Vad får rollerna göra?** visar rollernas
  rättigheter. Administratören utses bara av Admin, och den sista
  administratören kan inte stängas av.
- **Inställningar**: namn, status, **Ta bort bolaget**, **Standard för nya spel** (välj ett
  publicerat blackjackbord och **Använd som standard**; befintliga spel flyttas
  inte) och **Journal**: bolagets ändringar
  med tid, aktör, åtgärd och version; **Hämta äldre ändringar** visar nästa
  sida. Namnet ändras inte från Admin i dag.

Knapparna **Skapa demo** och **Öppna Partnerportalen** ligger i rubriken.

### Ett spelbord

Rubriken visar spel, dealer, miljö, publicerad version och om ett utkast
väntar. **Öppna i spelet** startar spelbordet.

- **Materialval** (adressen `flik=utseende` behålls): välj bakgrund, dealer och bordsgrafik inom miljön och
  **Spara utkast**. På öppna blackjackbord öppnar **Publicera** under
  flikarna jämförelsen med det publicerade och berörda spelbord; **Publicera nu**
  publicerar det sparade läget. **Hämta senaste version**
  bevarar din redigering tills du väljer hur den ska läsas in. **Kasta
  bolagets utkast** tar bort bolagets utkast; publicerade spelbord ändras
  inte. I versionshistoriken återställer **Återställ till utkast** en äldre
  version som nytt utkast. Materialvalet kräver att tilldelningen är publicerad.
  När utkastet bara byter detta spelbords bakgrund, bordsgrafik eller dealer visas
  **Publicera materialval** här. Granska bytet och välj **Publicera nu**.
  Valen måste redan vara tillåtna i den publicerade miljön och spelbordet
  måste ha publicerade spelinställningar. Bara detta spelbord får nya
  inställningar; andra spelbord och sparade miljöändringar behålls, och ett
  pausat spelbord hindrar därför inte bytet. En ny dealer publiceras här bara
  när spelbordets spelinställningar bygger på inspelat material och dealerns
  klipp och godkända tal redan finns i den publicerade versionen. Annars, eller
  när det inte går att avgöra, står det att dealern publiceras med spelbordets
  fullständiga publicering under flikarna. Den används också när utkastet
  ändrar bolagets standard eller ett annat spelbord.
- **Spelkonsol** (under Materialval): **Panel** väljer bottenpanelens tema och
  **Marker** markernas utseende, fem av varje. Under **Bolagets standard**
  gäller valet alla bolagets spelbord, oavsett miljö; ett spelbord kan välja
  eget, och att välja bolagets värde igen tar bort det egna valet. Valet är
  bara utseende: regler, insatsgränser och valörer ändras inte. Det sparas i
  utkastet och syns i spelet efter publicering, från nästa runda. Det
  publiceras alltid med den fullständiga publiceringen, aldrig med
  **Publicera materialval**.
- **Dealer**: dealers i spelbordets miljö, med länk till dealerns sida.
  Dealern väljs under Materialval.
- **Spelinställningar**: **Bordsspråk** och **Insatsprofil**. **Spara
  spelinställningar** och sedan **Publicera** under flikarna. Gäller
  öppna, publicerade Blackjack-spelbord.
- **Tillgänglighet**: **Pausa spelbordet** gäller direkt; ett pausat
  spelbord syns inte i lobbyn och pågående rundor spelas klart. **Öppna
  spelbordet** öppnar det för spelare.
- **Bolagets val**: vad bolaget får ändra på spelbordet (dealer, bordsgrafik,
  bakgrund, materialval). Bordsspråk och insatsprofil är låsta. Valen gäller per
  miljö i dag.
- **Historik**: bolagets journal; raderna för spelbordet nämner dess namn.

## Partnerportalen

Partnerportalen (`/partner`, `/partner/{bolag}`) är bolagets yta. Bolagets
personal loggar in på `/partner/login` och ser bara sina aktiva medlemskap;
intern personal når portalen med sin vanliga inloggning. `/partner` listar
bolagen kontot når, i samma skal som bolagsvyn. Ett bolag utan medlemmar får
ingen partnerinloggning.

Menyn i bolagsvyn: **Översikt** · **Spelbord** · **Dealers** · **Spelare** ·
**Rapporter** · **Team** · **Integration** · **Hjälp och kontakt**. Ett menyval
som rollen saknar behörighet för visas inte, och servern svarar med ett
403-kort på dess adress.

- **Spelbord**: spelbordets flikar **Materialval** (bakgrund, bordsgrafik och
  [Spelkonsol](#ett-spelbord)),
  **Dealer**, **Spelinställningar**, **Tillgänglighet** och **Historik**. Bolaget
  väljer bland det tilldelningen tillåter, sparar ett utkast, granskar och
  publicerar; ändringar kräver rätt roll och version. Placeringen följer miljön.
- **Dealers**: de dealers Scoutgaming har tilldelat bolaget och vid vilka
  spelbord de står, med bild när ett öppet spelbord har en publicerad bild.
  Dealern byts under Spelbord › Dealer; **Begär annan dealer** öppnar Hjälp och
  kontakt med den förfrågan vald. Kräver rätten att se dealers, miljöer och
  materialval.
- **Spelare**: ett tomläge tills spelare kopplats till bolaget.
- **Rapporter**: rundor, insatser, utbetalt och netto per spelbord för
  avslutade rundor, en valuta i taget, eller *Inte anslutet* när siffrorna
  saknas.
- **Integration**: startadressen och bolagets egna API-nycklar, maskerade.
- **Hjälp och kontakt**: vad rollen får göra, orden och **Begär material**, som
  öppnar ett e-postutkast till Scoutgaming.

## Konton

Konton (`/admin/accounts`) har två flikar. Gamla adresser
`/admin/system?flik=spelare` och `?flik=personal` leder hit.

- **Spelarkonton**: alla spelare oavsett bolag, för support. Skapa och hantera
  spelare; en aktiv eller blockerad spelare med eget lösenord kan få **Nytt
  lösenord** med en **Orsak**. Gamla sessioner återkallas, saldo och historik
  behålls; stängda konton har inget lösenordsbyte. Under spelarna visar
  **Ekonomisk översikt** kontorörelser från hämtade journalposter (inte GGR
  eller revshare) och betalningsjournalen; **Visa detaljer** visar spelar-id,
  händelsetyp och tid i UTC.
- **Scoutgamings personal**: interna konton och roller. **Bjud in
  adminpersonal** skickar en engångslänk som gäller 72 timmar;
  återställningslänkar gäller två timmar. Ett skickat mejl bevisar inte att
  kontot är aktiverat. Inbjudan skapar ingen personal hos ett bolag; det görs
  under Bolag › Team.

## System

- **Drift**: spelmotor, kortlek och spelintegritet. Talets drift finns under
  Dealers › Röst och persona.
- **AI-agenter**: OpenClaws fyra roller (**Hjälpen i dashboarden**, **Samtal om
  klippträdet**, **Klippval**, **Dealerns tal**) i två flikar, och om
  OpenAI-nyckeln finns i driftmiljön (den visas aldrig).
  - **Roller**: välj roll. **Personlighet**, **Namn och stil**, **Vem du är**
    (vem som skriver till rollen och vad du vill) och **Minne** är texter på
    högst 20 000 tecken som sparas var för sig; en tom text skapas när du
    sparar. Har någon ändrat texten sedan du läste den sparas inget och ditt
    utkast finns kvar: **Läs in igen** och jämför. **Instruktioner från
    driften** visas men skrivs vid varje start och ändras i repot. **Får göra**
    gäller bara Hjälpen i dashboarden: **Inget** (förval), **Läsa** (filer och
    minne i rollens egen mapp) eller **Läsa och skriva**. De andra rollerna är
    produktroller och kan inte ändras här. **Färdigheter** är namn på OpenClaws
    tillägg; lägg till, ta bort och spara listan (inte för Dealerns tal).
    Visar sidan att Director behöver deployas om finns bara Modeller tills dess.
    Står det att rollerna eller en text inte kunde läsas just nu fungerar
    Modeller ändå; **Läs in igen** om en stund. Osparade texter, val och
    färdigheter finns kvar när du byter roll.
  - **Modeller**: ett modellval per roll.
  - **Öppna OpenClaws egen dashboard** för agentchatt, sessioner och allt annat.
- **Integration**: API-nycklar och testsession. **Ny partnernyckel** kräver
  att du väljer bolaget som nyckeln gäller.
- **Beroenden**: bolag, dealers, bordsgrafik, bakgrunder och miljöer med
  användning. **Ändra miljöns kopplingar** öppnar miljön; **Ändra bara
  spelbordets val** öppnar ett publicerat spelbords egna val.
- **Intern lobby** (länk i sidhuvudet, ingen flik): `/admin/lobby` visar alla
  bolags spelbord, även pausade; `/lobby` är den publika.

## Roulette

I Admin: öppna dealerns Klippkarta och välj **Spel → Roulette**. Korten visar
vila, insatser, hjulstart, utfall och resultat. Bara befintliga videofack kan
laddas upp, via respektive kort. **Bakgrund och bordsgrafik · bild/video** väljer
separata lager; bordsgrafik filtreras efter speltyp. Roulette använder Desktop
16:9 även på mobil och har ingen inbäddad provstart. Se
[roulettens klippkarta](../../../docs/games/roulette/KLIPPKARTA.md).

För spelaren: välj markervärde och klicka på satsningsbordet. Ångra, rensa
och upprepa ändrar osända satsningar; snurra skickar rundan. Roulette har enkel
nolla, samma inloggning och demosaldo som Blackjack och ingen gemensam
nedräkning mellan spelare.

## Ta bort

Jakobs beslut 2026-11-04: borttagning är ett steg för dealer, material, miljö,
bolag, spelbord och klipp. Det finns ingen papperskorg och inget Ångra.
**Ta bort** öppnar en dialog som först kör serverns kontroll och visar:

- **vad som påverkas**: spelbord (med bolag och läge), bolag, publicerade
  versioner, miljöer och klipp;
- **vad som stoppar**, med en mening om var det åtgärdas. Visar ett publicerat
  spelbord en dealer väljer du en ersättare i dialogen; visar ett spelbord en
  miljö kan du byta spelborden till standarden för nya spel. **Bekräfta** är
  avstängd tills kravet är löst;
- **vad som aldrig raderas**: journalen, ledgern (saldon och spelomgångar) och
  publiceringshistoriken;
- om **filerna raderas senare**, när inget annat längre pekar på dem.

**Bekräfta** skickar exakt den kontroll du såg. Har något ändrats sedan dess
nekar servern och dialogen säger det i klartext; välj **Kontrollera igen**.
Du skriver aldrig in något id. **Avbryt** eller Esc ändrar ingenting.

- **Dealer**: **Ta bort** i dealerlistans meny eller på dealerns sida.
- **Klipp**: **Ta bort** per klipp under Dealers › Inställningar och på det
  valda klippet i klippkartan.
- **Material**: **Ta bort** i materialkortets meny; **Ersätt …** är ett eget
  val som behåller originalet.
- **Miljö**: **Ta bort miljön** längst ned i miljöns vy.
- **Bolag**: **Ta bort bolaget** under bolagets Inställningar. Bolaget stängs
  och får en sista version utan spelbord; bolagsraden, versionerna, spelarna
  och nycklarna finns kvar som historik, och ett borttaget bolag kan inte
  återställas.
- **Spelbord**: **Ta bort** i spelbordets meny. Bolaget får en ny version
  utan spelbordet.

- **Sparad scen** (Scener › Arkiv): **Ta bort** på kortet, eller **Töm arkivet** för alla dealers sparade scener på en
  gång. En sparad scen som ett spelbord eller projektet pekar på, eller som ensam bär bordets uppmätta plats, blir kvar
  och dialogen säger varför. Material och filmer ligger kvar.

Det som arkiverades före Ta bort (dealers, material, bolag och spelbord) listas
där det hör hemma, märkt arkiverat, och kan bara tas bort: arkiverat material under
Material › **Används inte**, dealers under Dealers › **Papperskorgen** (**Töm papperskorgen**).

Det enda som inte är lätt att ta bort är det som ett **publicerat spelbord** visar: byt det först (**Ersätt** för
material, en ersättare för en dealer). Det är ett skydd så att inget spelbord tappar något i tysthet.

## Lobby och spelstart

I `/lobby` väljer spelaren bolag, spelbord och dealer och **Spela med …**.
Spelet startar på `/game?game=blackjack|roulette&operator=…&table=…`;
`/player-login` är inloggningen. Ett bolag utan publicerad tilldelning visar
inga öppna spelbord.

## Material och granskningsregler

- Text, ljud och bild i en tagning hör ihop. Ändrad text eller ändrade bytes
  ogiltigförklarar tidigare godkännande.
- Fri chatt visas aldrig med en gammal inspelad talfilm.
- Filnärvaro, hash, uppspelningskvitto eller ett godkänt klippval är inte
  godkänd läppsynk. Ljud och läppsynk bedöms av Jakob.
- Använd [tagningsmallen](templates/media-take.md) vid medieöverlämning.

## Äldre adresser och mer

Gamla bokmärken leder till rätt menyval och flik med bolag, spelbord, dealer
och fragment bevarade (`dealerId` blir `dealer`, `lane` blir `composition`):

| Äldre adress | Leder till |
| --- | --- |
| `/admin/clips`, `/admin/dealer-studio`, `/admin/events` | Dealers › Klipp (med vald dealer) |
| `/admin/media-review`, `/admin/replies`, `/admin/dealer-agent`, `/admin/drift?tab=speech` | Dealers › Röst och persona |
| `/admin/assets`, `/admin/material-library`, `/admin/scenes?tab=material` | Material |
| `/admin/compositions`, `/admin/scenes?tab=miljoer` | Miljöer |
| `/admin/system?flik=spelare`, `/admin/players`, `/admin/ekonomi` | Konton › Spelarkonton |
| `/admin/rooms` | Bolag och spelbord › Alla spelbord, eller spelbordet |
| `/admin/drift` | System › Drift |
| `/admin/ai/models`, `/admin/openclaw?tab=models` | System › AI-agenter |
| `/admin/admin/accounts`, `/admin/system?flik=personal` | Konton › Scoutgamings personal |
| `/admin/admin/api` | System › Integration |
| `/admin/structure` | System › Beroenden |

`/control/*`, `/lab`, `/labb` och `/admin-app` leder till motsvarande sida i
Admin. `/bo`, `/v2`, `/demo` och `/casino.html` är borta. Se även
[utvecklarreferensen](../README.md), [lagrings- och
uppspelningskontrakt](../../../docs/media/PRESENTATION-RUNTIME.md) och
[läget](../../../docs/NEXT-AGENT.md).
