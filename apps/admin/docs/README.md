# Admin: användarguide

Så här arbetar du i Scoutgaming Admin (`/admin`) i dag. Avsnitten följer menyn. Orden förklaras i
[ordlistan](../../../docs/TERMINOLOGI.md). Guiden citerar knapparna som de står i koden.

## Admin i dag

Två ord gäller överallt: en **scen** är en dealer med en bakgrund och ett bord, och ett **spelbord** är en scen hos
ett bolag, med språk och insats.

Kortaste vägen från ingenting till ett spelbart spelbord:

1. **Dealers** → **Ny dealer** öppnar Studio. Ladda upp ett foto eller skriv en beskrivning. Kedjan gör klippen och
   lägger in dealern.
2. Öppna dealern och tryck **Sätt vid bord**. Välj bolag och bakgrund. Scenen får standardbordet, och spelbordet
   blir öppet och publicerat.
3. **Bolag** → bolaget. På spelbordets kort ändrar du bakgrund, bord, nivå och språk och trycker **Spara och
   publicera**; **Pausa** eller **Öppna** spelbordet.

Byta bakgrund eller bord vid ett spelbord: spelbordets kort på bolagets sida (bara det spelbordet ändras). På en scen,
så att alla spelbord med scenen ändras: **Scener** → scenen → välj → **Spara utkast**, och publicera sedan spelbordet på
bolagets sida. Det går också från materialet: **Material** → kortet för en bakgrund eller ett bord → **Använd i scen** →
välj scen → **Spara**. Bakgrunden eller bordet sätts i scenen som på scenens sida, och inget publiceras; dialogen länkar till
bolaget där du publicerar spelbordet. Ett bord kan bara sättas i scener vars dealer bordet är uppmätt för. Scenens
bordsväljare visar standardbordet (bord A) och varje annat bord som är uppmätt för scenens dealer, till exempel Natt och
Bläck (bord A i andra färger). Ett bord hamnar på sin uppmätta plats, och ett bord du bytt bort går att välja tillbaka.

**Spara utkast** sparar scenen men ändrar inte spelet. Har scenen osparade ändringar syns en rad längst ned med
**Spara utkast**. Under **Spelbord** står borden som visar scenen; **Öppna bolaget** leder till bolagets sida där
spelbordet publiceras.

Om någon annan hunnit spara: välj **Läs senaste och behåll utkast**. Oberoende namn- och scenändringar förs ihop.
Om båda har ändrat samma del väljer du **Behåll mitt utkast** eller **Använd senast sparat** för den delen.
Bild, placering och klippval hålls ihop så att olika dealers mått inte blandas; har ni ändrat var sin av dem räknas det
ändå som samma del. **Använd valen i utkastet** sparar
ingenting; granska först och välj sedan **Spara utkast**. Scenkontrollen börjar om, så ett gammalt resultat gäller
aldrig den nya versionen. En borttagen scen återskapas inte automatiskt.

Ladda upp en ny bakgrund under **Material**. En bakgrund ska vara minst 1920 × 1080 px oavsett bredd
(16:9, 4:3-ramen eller ett panorama); en mindre bild märks *Avviker: för liten (minst 1920 × 1080)* och går inte att
välja. Måtten är det minsta, inget tak: en 4:3-bild i 3840 × 2880 (4K) laddas upp på samma sätt (högst 128 MB) och
hamnar exakt som 1920 × 1440, bara skarpare. Spelet hämtar originalfilen, så välj gärna WebP. När filen är uppladdad
säger rutan **Uppladdad** med namn och mått. En bakgrund kan inte vara en extern adress; den laddas upp en gång och
används sedan i valfritt antal scener (**Använd i scen**). Ett panorama laddas upp i 3840 × 1080 px (eller bredare i samma höjd): spelet visar det i bandets höjd, beskär
det centrerat och låter panoreringen gå över hela den extra bredden. En högre bild, som 3840 × 1440, ger inte mer plats
ovanför dealern utan skalas ned till bandets höjd och panorerar kortare. Panoreringen är en egen inställning på scenen
och slås inte på av bilden: **Scener** → scenen → **Mer** → **Finjustera bordets plats** → **Redigera gemensam miljö** → **Uppspelning och
händelser** → **Bakgrundens händelser** → **Panorering**, bocka i **Aktiverad** och tryck **Spara**. Utan den visar spelet panoramats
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
Partnerportalens **Bolagets standard** visar fliken **Dealer** scenens publicerade klippval för Scoutgamings personal,
med en länk hit.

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

## Menyn

Menyn har **Översikt** och två grupper: **Studio** (Dealers, Scener, Material), där det spelaren ser görs, och
**Admin** (Bolag, Konton, System), där bolag, konton och drift sköts. Längst ned leder länkarna till
**Partnerportalen** och **Lobbyn**; intern personal når alla tre med samma konto.

| Menyval | Adress | Sidor |
| --- | --- | --- |
| Översikt | `/admin` | Genvägarna, siffrorna, det som väntar och alla spelbord |
| Dealers | `/admin/dealers`, en dealer `/admin/dealers/{dealer}` | Dealerns flikar **Klipp**, **Röst och persona** (`/rost`), **Scener** och **Används av** (`/anvands`) |
| Scener | `/admin/scenes`, en scen `/admin/scenes/{scen}` | Scenens sida och **Bordets plats** (`/plats`) |
| Material | `/admin/material?filter=…` | Filtren Allt, Bakgrunder, Bord, Stolar, Detaljer, Lobbymedia, Används inte och Standarder |
| Bolag | `/admin/companies`, ett bolag `/admin/companies/{bolag}` | **Nytt bolag** (`/new`), **Får använda** (`/urval`), **Team** (`/team`) och **Inställningar** (`/settings`) |
| Konton | `/admin/accounts` | **Spelare** och **Personal** (`/personal`) |
| System | `/admin/system` | Drift, **AI-agenter** (`/agenter`), **Integration** (`/integration`) och **Intern lobby** (`/admin/lobby`) |

Ny dealer från foto görs i Studio (`/snabb`, se [Studios guide](../../studio/README.md)); knappen **Ny dealer** på
Dealers leder dit.

**Sök** överst i menyn, eller Ctrl+K (⌘K på Mac), öppnar sökrutan i både Admin och Partnerportalen: sidorna,
genvägarna, bolag, spelbord, dealers, scener och material, med bild där en finns. Sökningen tål å/ä/ö och ett skrivfel.
Pilarna väljer, Enter öppnar och Skift+Enter kopierar ett öppet spelbords länk i spelet. Sökrutan läser bolag, spelbord
och material först när den öppnas, med samma behörighet som sidorna. I Partnerportalen visar den bara bolagets egna
spelbord och dealers. På telefonen öppnas den med förstoringsglaset överst.

## Översikt

Överst tre genvägar: **Ny dealer** (Studio), **Nytt spelbord** (bolagets sida; med flera bolag väljer man bolaget på
kortet) och **Ladda upp bakgrund** (Material, Bakgrunder). Under dem fyra siffror (bolag, spelbord med antalet öppna,
dealers med antalet som saknar klipp, spelare) och alla spelbord som bildkort per bolag: scenens bild, namnet, spelet
och dealern, **Öppet** eller **Pausat**, och **Spela** som öppnar ett öppet spelbord i spelet. Kortet leder till
bolagets sida. Bredvid står listan
**Väntar**, viktigast först: spelbord som saknar spelinställningar (spelare kan inte sätta sig), spelbord vars
material inte stämmer, opublicerade spelbord och dealers där klipp saknas. Varje rad leder dit det åtgärdas: ett
spelbord till bolagets sida, en dealer till dealerns sida. **Inget väntar** visas bara när allt gick att läsa.

## Dealers

Listan visar varje dealer med bild, spelbord och märket **Redo för spel** eller **Klipp saknas**.

- **Ny dealer** öppnar Studio, där en dealer skapas ur ett foto eller en beskrivning.
- **Ny dealer med egna klipp** frågar bara efter namnet och öppnar sedan dealerns sida **Klipp**: tryck på ett fack
  och **Ladda upp klipp**.
- **Papperskorgen** längst ned listar dealers som lagts undan tidigare. Inget spelbord visar dem. **Ta bort** tar
  dealern och dess klipp; **Töm papperskorgen** tar alla, med samma kontroll (se [Ta bort](#ta-bort)).

En dealer har fyra flikar: **Klipp**, **Röst och persona**, **Scener** (leder till Scener) och **Används av**.
Raden under namnet säger vilka bolag som använder dealern och hur många spelbord och scener den har. Står dealern
inte vid något spelbord finns knappen **Sätt vid bord** överst.

### Klipp

Klippen står som en runda, från vänster till höger: **Vila**, **Redo** (handen går till skon före första kortet
och tillbaka efter sista), **Dela till spelare** (ett klipp per plats), **Dealerns kort** (öppet kort, dolt kort och
vändningen) och sedan tillbaka till vilan. Bredvid rundan står **Tal** (repliker under rundan) och **In och ut**
(dealern kommer in före spelet och går ut efter). Varje klipp är en punkt: **Klipp finns**, **Saknas och krävs**
eller **Frivilligt, inget klipp**. Varje steg säger **Klart**, hur många som saknas eller **Frivilligt**.

Tryck på ett klipp för att öppna facket till höger. Där finns filmen, **Föregående** och **Nästa**, och
tagningarna, högsta nummer först. Tagningarna heter som facket de matchar: *Tagning 3*, annars fackets namn
(*Plats 3*), och i vilan som i rundan (*Grundloop*, *Blinkar lugnt*). Filens namn och id står under **Tekniska
detaljer**.

- **Sätt som standard i facket** väljer vilken tagning spelet använder. En dealer med filmad givbank (Standard 2,
  till exempel Maud och Vera) har ingen standard i givfacken (Plats 1–7, Dra öppet kort, Lägg dolt kort): spelet
  väljer tagning efter var dealerns händer är, och facket säger det i stället för att visa knappen.
- **Ladda upp klipp** lägger en MP4- eller WebM-fil i facket; ett tomt fack får filen som standard direkt.
- **Ta bort** tar bort den valda tagningen efter serverns kontroll.
- För tal: **Godkänn tal**, **Underkänn** och **Ta bort bedömning** (se [Röst och persona](#röst-och-persona)).

Varje ändring sparas direkt. Spelborden får den med [Spara och publicera](#spara-och-publicera).
**Spela alla klipp** spelar rundan i ett svep över hela sidan, med texten om när varje klipp används; klipp som
krävs men saknas visas som luckor, frivilliga hoppas över.

**In och ut** har två fack, entré och utgång, för helscensklipp i 16:9 med scenen inbakad (ingen grön bakgrund,
ingen friläggning). Klippet ritas över hela spelbilden i stället för som dealer. Tomma fack spärrar varken spel
eller publicering.

**Lobbymedia** (lobbyns stillbild och korta tysta loop) görs automatiskt ur grundloopen. När grundloopen bytts gör
**Spara och publicera** om lobbybilden innan spelborden publiceras. Filerna står under Material › **Lobbymedia**.
Tills en dealer har lobbymedia visar lobbyn dealerns namn.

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


### Spara och publicera

**Spara och publicera** står överst på dealerns flikar. Knappen syns alltid. Den är aktiv när något finns att
publicera och annars gråad med orsaken: **Allt är publicerat.**, **Inget öppet spelbord använder dealern.**,
**Jämför med det publicerade…** medan sidan jämför, eller vad som först måste bli klart (till exempel en
uppladdning som pågår). Dealerns sidor sparar varje ändring direkt, så knappen har inget eget utkast. Den gör om
lobbybilden när grundloopen bytts (upp till cirka två minuter) och jämför sedan varje öppet, publicerat
blackjackbord som använder dealern med den publicerade versionen.

Rutan visar per bolag *Publicerad version 12 → 13* och per spelbord vad som ändras, hinder med sin knapp och
etiketten **Redo**, **Hinder**, **Inget att publicera** eller **Egna ändringar**. Ett spelbord med egna ändringar
publiceras från bolagets sida; rutan länkar dit. Pausade bord, roulettebord och bord utanför bolagets publicerade
version står under **Publiceras inte här**.

**Publicera N spelbord** publicerar ett bolag i taget. Ett spelbord får nya inställningar bara när det spelaren ser
vid just det bordet ändras (scenen, dealern eller valen); andra spelbord står kvar. Rösten ingår inte i den
publicerade versionen, så en ny röst ensam ger inget att publicera. Före nästa bolag läses jämförelsen om; har
raderna ändrats sedan du bekräftade publiceras inget där. Ett fel stoppar bara sitt bolag. Utloggning, en samtidig
sparning och ett svar som inte kom fram stoppar resten: läs in igen innan du försöker på nytt.

### Röst och persona

- **Persona** (**Personlighet och beteende**) styr dealerns textchatt och OpenClaws val bland godkända
  reaktionsklipp. **Ändra personlighet** öppnar språk, ton och personlighet, stil vid klippval och svarslängd (högst
  en eller två meningar, 40–220 tecken). **Regler för bordet** gäller alltid och kan inte ändras här. **Spara
  personlighet** sparar; spelborden får den när de publiceras. En dealer utan sparad personlighet visar
  **Automatisk persona · redigera för att anpassa**: neutral och vänlig ton, dealerns namn och spelbordets språk.
- **Röst**: **Röstleverantör** (ElevenLabs eller Cartesia), **Röst-id**, **Modell** och **Språk**. **Visa fler
  val** har färdiga röster och egna röstinställningar. **Slumpa kvinnoröst** och **Slumpa mansröst** väljer en av
  leverantörens röster och sparar den direkt. **Spara rösten** sparar formuläret. API-nycklar stannar på servern.
- **Tal** visar dealerns sparade röst, när rörligt tal (talbanken) byggdes och hur många av replikerna i talfacken
  som har dealerns röst; en replik vars röst inte går att läsa räknas som en annan röst. En dealer utan GPU-plats har
  **Sätt upp tal**: ett klick gör GPU-platsen, talbanken och replikerna med dealerns sparade röst (omkring 40 minuter,
  ungefär 10 kr) och slår sedan på rörligt tal. Går knappen inte att trycka står det bredvid varför: ingen sparad röst
  (eller en ändrad röst som inte sparats), en röst som replikerna inte kan använda (de kräver ElevenLabs), ingen
  publicerad vila eller inga givklipp, eller **Fyra dealers har redan GPU-plats**.
  En dealer med GPU-plats har **Bygg tal**, som frågar **Vad ska byggas?**: **Rörligt tal och repliker** (förval,
  omkring 35 minuter, ungefär 10 kr) eller **Bara repliker** (omkring 10 minuter, ungefär 4 kr, kräver rörligt tal).
  Medan det byggs visar kortet ett steg i taget (**Skapar GPU-plats …**, **Bygger talbanken …**, **Bygger repliker …**,
  **Slås på …**) och till sist **Klart – hon talar**. Faller ett steg står det vilket och varför, med en knapp för att
  försöka igen från det steget. Raden **Rörligt tal** säger **På**, **Av**, **Slås på …**, **Väntar på talbanken** eller
  **Dealern har ingen GPU-plats än**, med **Slå på** eller **Stäng av**. Har någon tryckt **Stäng av** slås det bara
  på med **Slå på**. **Ta bort GPU-plats** (liten länk, med bekräftelse, inte medan talet byggs) tar bort dealerns plats
  och stänger av rörligt tal; talbanken och replikerna finns kvar, och bekräftelsen säger om platsen raderas eller
  lämnas kvar. Har dealern en tidigare plats går hon tillbaka till den, och talet slås på igen med **Slå på**. En plats
  som lämnas kvar, eller som inte gick att radera, måste raderas för hand innan **Sätt upp tal** fungerar igen för
  dealern. Hur det fungerar bakom knapparna står i [Tal: så får en dealer tal](../../../docs/media/TAL-KALLOR.md).
- **Inspelat tal** leder till **Klipp**, steget **Tal**. Talkedjans tagningar är **Klar** direkt och blir standard
  i sitt talfack. Tryck på en replik, spela tagningen med ljud och **Underkänn** den om den inte ska spelas, eller
  välj en annan med **Sätt som standard i facket**. **Godkänn tal** finns för en tagning som väntar och kräver en
  verifierad inspelning.

Status per tagning: **Klar**, **Underkänt**, **Väntar på granskning** eller **Saknar talkvitto** (kan inte
godkännas). Bedömningen binds till filens exakta hash, text, språk och tagning; den är ingen mätning av läppsynk.
En underkänd tagning spelas inte. Tagningarna används vid spelborden först efter **Spara och publicera**.

**Prova talet** kör dealerns rörliga tal genom samma kedja som vid bordet, vid dealerns första öppna publicerade
blackjackbord: **Fråga dealern** låter OpenClaw svara med dealerns publicerade persona, **Säg exakt** säger texten
ordagrant (högst 500 tecken). Dealerns viloklipp spelas med munlagret i rutan, och raden under visar tid till text,
talstart, rutor per sekund och tappade rutor. Varje prov reserverar sitt belopp mot dealerns provbudget (beloppet
visas); en slut budget visas som **Provbudgeten för dealern är slut.** Högst tio prov per inloggning och ett prov åt
gången per dealer. **Avbryt** stoppar provet, och **Spara inspelning** laddar ner provet som webm med ljud för att
bedöma bilden. Kortet visas utan knappar när dealern saknar rörligt tal eller inget öppet spelbord.

### Används av

**Spelbord** (med bolag och **Öppet** eller **Pausat**), **Scener** med dealern, **Krävs för spel** (giv, vila och
tal, **Klart** eller **Saknas**), **Öppna klippen** och **Ta bort dealern** (se [Ta bort](#ta-bort)).

### Sätt vid bord

**Sätt vid bord** ger dealern ett spelbord i ett steg. Välj bolag och bakgrund (minst 1920 × 1080; för små
bakgrunder står i listan men går inte att välja), och vid behov spelbordets namn, bordsspråk och insatsprofil.
Scenen får standardbordet, och spelbordet skapas öppet och publicerat med bolagets urval och spelinställningar.
Stannar kedjan står scenen kvar, och ett nytt försök kör bara det som återstår. Sedan finns **Öppna bolaget** och
**Öppna i spelet**.

## Scener

En scen är en dealer med en bakgrund och ett bord; ett spelbord visar en scen. Listan har **Scener vid spelbord**,
**Utan spelbord** och **Arkiv** (dealernas sparade scener, som inget spelbord visar). Om kortens bild, **V2** och
**V3**, **Följer standarden**, **Följer standardens mått** och **Avviker:** se [Admin i dag](#admin-i-dag).

- **Ny scen** frågar efter dealer och fortsätter som **Sätt vid bord**: en scen skapas alltid vid ett spelbord.
- **Återställ alla scener till standarden** syns när någon scen avviker.
- I **Arkiv**: **Ta bort** per scen eller **Töm arkivet** (se [Ta bort](#ta-bort)).

### Scenens sida

- **Förhandsbild**: dealern, bakgrunden och bordet som spelaren ser dem på en dator.
- **Scenen**: **Namn**, **Bakgrund** och **Bord**. Borden i listan är uppmätta för dealern; bordet hamnar på sin
  uppmätta plats. Detaljer som skon har en egen lista och en plats i procent av dealerns bild. Byter du bakgrund
  följer den gamla bakgrundens rörelse och panorering inte med; sidan säger det. **Spara** överst sparar,
  **Ångra ändringar** kastar.
- **Klippval** och **Scenkontroll**: se [Admin i dag](#admin-i-dag).
- **Spelbord**: spelborden som visar scenen. De publiceras på bolagets sida.
- **Mer**: **Finjustera bordets plats** och **Ta bort** (se [Ta bort](#ta-bort)).

Spelet visar en sparad ändring först när spelbordet publicerats (**Publicera** på dess kort på bolagets sida) och
nästa runda börjar.

### Bordets plats

Här flyttar du bordet i scenens bild, och vid behov dealern och bakgrunden, för mobil och dator var för sig. Tryck
**Redigera gemensam miljö** i verktyget och **Spara** överst när du är klar. Ändringen gäller varje spelbord med
scenen, när det publiceras. En samtidig ändring stoppar sparningen: **Jämför med det senast sparade**, **Läs in
igen** eller **Behåll mina ändringar**.

- Välj **Mobil** eller **Desktop**. Dealer, bakgrund och bordets storlek placeras en gång per format; kort och
  marker per bord och format.
- **Förhandsvisa och placera** växlar bakgrund, dealer och bord i förhandsbilden utan att ändra scenens val.
- **Standardbord**: en rad säger om bordet följer dealerns filmbank. **Återställ till standarden** syns bara när
  något skiljer.
- **Hämta kort och marker från** kopierar placeringen från ett annat bord.
- **Spelknappar och chatt** anger önskad placering; spelet flyttar kontroller som annars skulle täcka kort eller
  menyer.
- **Tillåtna dealers och material**: dealers som spelborden får välja, förvald dealer, och uppladdning och
  borttagning av bakgrunder och bord.
- **Uppspelning och händelser**: klipp på bakgrund och bord, bakgrundens händelser, panorering och bakgrundsljud.

#### Kort och marker

Varje plats har tre punkter: **Plats** (där spelaren sitter), **Insats** (markerna, gul oval) och **Landning** (där
korten landar, vit ruta; D är dealerns kort). Dra en punkt i förhandsbilden eller välj **Flytta punkt**.
**Landningarna följer** och **Insatserna följer** väljer bordet, dealern eller spelbilden. **Autoskala efter
dealern** låter landning, kortstorlek och marker följa filmen. **Kortvisning** väljer **På bordet** eller
**Upplyfta**; när dealerns film lägger korten är **Upplyfta** förval. Desktop har sju platser och en dealerplats;
mobilen visar också alla sju, med mindre rutor.

#### Levande lager

Bakgrund och bord kan ha en stillbild eller en ljudlös MP4/WebM-loop som grund och korta klipp ovanpå. Ladda upp
klippet och tillåt det för samma lager; ett klipp för bordet ska ha samma pixelmått som bordets bild. Lägg till det
under bakgrunds- eller bordsklipp: **Automatiskt · tidsintervall** (**Spela var (sekunder)** och **Variation ±
(sekunder)**) eller **Spelhändelse**. **Prova klipp** spelar det utan att spara.

#### Bakgrundens händelser

Under **Bakgrundens händelser** skapar du ljuszoner på en bakgrund: namn, beskrivning, placering, effekt och
styrka. En händelse kan gå löpande, styras av ett klick eller återkomma med intervall och sannolikhet. Med **Av/på**
eller **Ett tillfälle** klickar spelaren på zonen i spelet. **Lägg till eget bakgrundsljud** tar okomprimerad WAV,
högst tio minuter och 40 MiB; ljudet är av tills spelaren slår på det.

**Skapa bakgrundsloop** (effekten **Egen rörelse · videoklipp**) visar modell, pris, längd och dagens gräns innan
något beställs. **Beställ loop** skickar zonen till Runway; det färdiga klippet blir tyst bakgrundsvideo i
biblioteket. Vid osäkert utfall visas jobbets id: kontrollera i Runway innan du beställer igen.

**Panorering** låter spelaren dra bakgrunden i sidled bakom bordet; bord, dealer och kort står still. Bocka i
**Aktiverad** och ställ in **Räckvidd på dator**, **Räckvidd i mobil** (förval 9 % och 72 % av bredden) och
**Återcentrering** i sekunder (förval 6; 0 betyder att bilden stannar där spelaren släppte den). Ett panorama
(minst 3840 × 1080) dras över hela sin extra bredd. Välj **Använd i miljöutkast**, prova i förhandsbilden och
spara.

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
om det ensamt bär Standardbordets uppmätta plats. Arkiverat material (till exempel en dealers tidigare lobbybild) märks
**Arkiverad** och kan alltid tas bort.

Filtret **Används inte** samlar det som ingen scen, inget spelbord och ingen dealers lobby använder: lösa rörelseklipp,
lobbymedia vars dealer är borttagen (märkt **Dealern finns inte**), arkiverat material, det som bara sparade scener i
Arkivet pekar på, material sparat hos en dealer och, sist under **Sparat för borttagna dealers**, det som finns kvar för
en dealer som inte finns längre (sparade scener och dealermaterial). **Ta bort allt som inte används** tar allt det i en
dialog: biblioteksfilerna först, sedan dealernas sparade material och sist det som är sparat för borttagna dealers, var
och en med sin egen kontroll. Dialogen säger hur många som tas bort och under **Kan inte tas bort än** vilka som blir
kvar och varför (till exempel ett dealermaterial som ensamt bär Standardbordets uppmätta plats).

Samma sak i flera versioner (samma fil eller samma namn, till exempel bord A i biblioteket och hos två dealers) står
samlad i en ram med antalet versioner och hur många som används i scener. **Ta bort de oanvända** tar bort
biblioteksversionerna som ingen scen eller dealer använder; minst en version blir alltid kvar.

Bakgrunder, bord och detaljer laddas upp i sina filter (PNG, JPEG, WebP, MP4 eller WebM, högst 128 MB); **Skapa med
AI** står bredvid bakgrunderna. Stolar och lobbymedia laddas inte upp här.

**Ersätt** på en bakgrund eller ett bord byter alla aktiva val till en annan fil
eller till standardens och behåller spelborden. Servern visar berörda scener,
spelbord och bolag, kontrollerar valet på nytt före bekräftelse och publicerar
ändringarna när du väljer **Ersätt**. Originalet finns kvar i biblioteket tills
du tar bort det, även om ett pågående spel har använt det.
Bordsgrafiken måste
passa samma spel och redan vara tillåten i varje berörd scen, med egen
kalibrering där sådan finns. Händelsestyrda klipp som använder originalet
tas bort från de nya valen; de ersätts inte med andra filmer. Arkiverade
dealerutkast behålls.

**Ta bort** på kortet visar serverns kontroll (se [Ta bort](#ta-bort)), och kortet följer samma regel som servern för
spelborden och lobbyn, och annars säger det vad som hindrar. Det som bara servern kan pröva (att ett öppet spelbords
spelinställningar kan byggas om, och att bolagets nya publicering godtas) säger dialogen. Material som ett publicerat spelbord
visar har ingen **Ta bort**: kortet säger **Visas på spelbordet … Ersätt den först**. Visar gör spelbordet bolagets eller
spelbordets eget val, scenens förval för bakgrund eller bord, ett händelseklipp, scenens detaljer, lobbybild och
rörelse, och i andra spel än blackjack allt scenen har. Lobbymedia som en dealer visar (också en dealer i den gamla
papperskorgen) har ingen **Ta bort** förrän dealern tas bort eller får en ny lobbybild. Ett pausat spelbord med
publicerade spelinställningar vars scen har materialet säger **Spelbordet … är pausat med publicerade
spelinställningar. Öppna eller ta bort det först.**: inställningarna får inte ändras medan spelbordet är pausat. Material
som bara är ett tillåtet val i en scen tas bort direkt: dialogen säger **Publiceras igen** med bolagen, och i samma steg
släpps materialet ur scenernas val och bolagen publiceras igen utan det. Bara bolag vars senaste publicering har
materialet publiceras igen; arkiverat material tas bort utan någon ny publicering. Inget spelbord byter utseende. Använder bara sparade
scener i Arkivet materialet säger kortet **Används i … sparade scener i Arkivet**; dialogen listar dem, och de tas bort
tillsammans med materialet (en sparad scen som ensam bär Standardbordets uppmätta plats blir i stället kvar utan
materialet). Ett eget bord tar dessutom med sig dealernas sparade material som bara bär dess uppmätta plats (**Dealernas
sparade material** i dialogen); bara Standardbordets plats skyddas.

Borttaget material vars fil ännu inte raderats står överst under **Väntar på att raderas**, med vad som håller filen
(till exempel en dealerprofil, ett pågående jobb eller en annan arbetsyta) och **Försök igen**. Filen raderas tidigast
en kvart efter **Ta bort**; Admin försöker igen när en sida öppnas och varje minut medan något väntar och en Admin-sida
är öppen. Ta bort går före: medan en Ta bort-dialog är öppen hoppar Admin över sitt försök, och ett försök som redan pågår
får bli klart innan kontrollen skickas. Kryssa i flera kort och tryck
**Ta bort valda** för en samlad dialog: det som tas bort, vad som påverkas, vad som måste ersättas först och vad som
finns kvar. Efter **Bekräfta** tas filerna bort en i taget genom samma kontroll; ändras något under tiden stannar
resten och dialogen ber dig kontrollera igen. Spelborden förblir öppna: de visar en redan tillåten
reserv för bord eller bakgrund, eller lämnar lagret tomt, tills ett nytt val
publiceras. En bakgrundsupplevelse stängs av om någon av dess bundna filer
saknas. Pågående spel hindrar inte borttagningen. Ett uttryckligt byte till en
viss ersättare kontrollerar fortfarande dess speltyp och kalibrering.
**Skapa med AI** bredvid bakgrunderna gör förslag efter din beskrivning. Dialogen visar modell och pris innan
något beställs; ett valt förslag blir en bakgrund i biblioteket.

## Bolag

Bolagslistan visar varje aktivt bolag med antalet spelbord. **Nytt bolag** frågar efter bolagsnamn och adressnamn;
standardrollerna skapas automatiskt, och nästa steg är att bocka i vad bolaget får använda. Bolag som arkiverades
tidigare står under **Arkiverade** och kan bara tas bort.

### Ett bolag

Bolagets sida visar spelborden som kort, med dealer, spel och **Öppet** eller **Pausat**. På kortet:

- **Bakgrund**, **Bord**, **Nivå** och **Språk** som de är publicerade (ett roulettebord har bara **Bakgrund** och
  **Bord**: nivå och språk finns bara för blackjack). **Ändra bakgrund, bord, nivå och språk** öppnar
  valen: bakgrunder och bord bland det bolaget får använda (Får använda), nivåer och språk med bolagets markerade. Ett
  val som inte går står kvar med orsaken i stället för att försvinna, till exempel *Inte uppmätt för Göran.* för ett
  bord som inte är uppmätt för dealerns plats, *Liten bild, under 1920 × 1080.* eller *Bolaget har inte nivån. Bocka i
  den under Får använda.* Raden längst ned säger vad som ändrats (*Ändrat: bordet från början (Bord A → Natt).*), och
  **Spara och publicera** publicerar det i ett steg för bara det spelbordet: nivå och språk först (dealerns material
  för språket prövas), sedan bakgrund och bord. Bolagets publicerade scener står kvar, och andra spelbord får inget
  nytt. Har bolaget opublicerade val i Partnerportalen stoppar kortet innan något skickas. Spelaren ser ändringen
  efter pågående runda och kan själv byta bakgrund och bord i spelet. Ett pausat spelbord visar valen men ändras först
  när det öppnats.
  - Nekar dealerns material nivån eller språket (*Inget publicerades: Vera saknar godkänt tal på engelska.*) sparas
    det publicerade tillbaka, så att inget nekat val ligger kvar och stoppar spelbordets **Publicera**. Ett val som
    sparats men aldrig publicerats (till exempel i den tidigare rutan Spelinställningar) står på kortet som *Sparat
    men inte publicerat: språket Engelska.* med **Ta bort**.
  - Gäller ett sparat val inte längre (scenen erbjuder det inte) säger kortet vad spelarna ser i stället och vad du
    gör: *Valet Natt gäller inte här: Inte uppmätt för Göran. Spelarna ser Bord A. Välj ett annat bord eller ta bort
    det gamla valet, och publicera.* Ett sådant val stoppar varje publicering av bakgrund och bord, också vid andra
    spelbord, tills det är borta; **Ta bort det gamla valet** låter spelbordet följa Bolagets standard. Ligger valet
    vid ett annat spelbord eller under Bolagets standard säger kortet var.
  - Har spelbordet egen panel och egna marker (sparade tidigare) visas de under **Panel och marker** och gäller i
    stället för Bolagets standard; **Ta bort dem** gör att spelbordet följer Bolagets standard efter publicering.
- **Publicera** gäller ändringar gjorda på annat håll (dealerns klipp, scenen): den jämför med det publicerade och
  visar vad som blir synligt för spelare. Knappen syns alltid och är gråad med orsaken (**Inget skiljer från det
  publicerade.**, **Åtgärda hindret först.**).
- **Pausa** döljer spelbordet från lobbyn; **Öppna** öppnar det för spelare igen. Ett roulettebords bakgrund och bord
  publiceras med kortet som förut i Partnerportalen (hela bolagets utkast, som bara har det spelbordets val).
- **Öppna i Partnerportalen** och **Ta bort** (bolaget publiceras igen utan spelbordet).

Spelbord som arkiverades före Ta bort står under **Arkiverade spelbord**, märkta **Arkiverat**. Ingen spelar på dem, men
de håller kvar sin scen så att scenen inte kan tas bort; de har bara **Ta bort**.

Överst finns **Nytt spelbord** och **Demolänk**:

- **Nytt spelbord**: välj spel (**Blackjack** eller **Roulette · enkel nolla**), dealer, scen, namn, bordsspråk och
  insatsprofil (under **Avancerat**). **Skapa och publicera** gör spelbordet öppet och publicerat i ett steg. Efter
  ett stopp står dealer, scen och namn fast, och ett nytt försök kör bara det som återstår.
- **Demolänk** gör en länk som låter bolaget spela ett valt spelbord med en demospelare (namn, språk, valuta och
  startsaldo). Länken visas en gång; kopiera den direkt. **Stäng demon** när bolaget har tittat klart.

Under **Bolaget**:

- **Får använda**: bocka i bolagets **Dealers**, **Bakgrunder** och **Bord** (kort med bild och en kryssruta), och
  dess **Nivåer** och **Språk**. Rubriken säger hur många som är valda. En bakgrund under 1920 × 1080 märks *Liten
  bild*, och ett bord säger *Passar alla dealers* eller *Passar N av M dealers* bland de ibockade, med samma regel som
  publiceringen; inget märke hindrar en bock. Scenerna visas inte: en ibockad dealer tar med sin scen (scenen bakom
  standarden för nya spel eller dealerns äldsta; saknas den görs en med standardbordet, som **Sätt vid bord**), och
  en dealer som ett av bolagets spelbord har kan inte bockas ur, kortet säger vilket spelbord. Under **Bolaget får
  ändra själv** väljer du vad bolagets team ändrar i Partnerportalen. **Spara och publicera** publicerar listorna,
  inget annat: bolagets publicerade scener står kvar som de är och får bara listornas bakgrunder och bord, och
  sparade men opublicerade ändringar i scenerna följer inte med. Vilka publicerade scener som står kvar räknas på
  deras publicerade dealers, inte på projektets: en publicerad scen går bara när dess dealer bockats ur och inget
  spelbord använder den. Bara en scen som är ny för bolaget (en nyss ibockad dealer som bolaget inte redan har i en
  publicerad scen) hämtas som den är sparad; servern räknar samma sak och nekar annat. Ändrar du bara vad bolaget
  får ändra själv, nivåer eller språk rörs ingen scen.
  Knappen är avstängd när inget skulle ändras; första gången står det *Gör listorna till bolagets egna. Inga
  scenändringar publiceras.* Innan du sparar säger sidan hur många öppna spelbord som får ändrade val (spelarna ser
  det efter pågående runda); ändras inget spelbord står inget. Ett pausat spelbord vars val skulle ändras stoppar
  sparningen: *Spelbordet … är pausat. Öppna det eller ta bort det, och spara sedan igen.* Efteråt står det som inte
  kan erbjudas, till exempel *Bordet Natt passar inte dealern Orbit och erbjuds inte vid Orbits spelbord.* Har någon
  annan sparat under tiden står dina bockar kvar; **Läs in igen** och spara på nytt. Har ett klipp eller material
  som bolagets publicering visar tagits bort sedan det publicerades säger sidan det: publicera spelbordet eller
  dealern igen och spara sedan. Nekas publiceringen tas en scen som sidan just gjorde bort igen.
- **Team**: medlemmar, roller och inbjudningar. En ny e-postadress får ett aktiveringsmejl; ett befintligt
  partnerkonto kopplas utan mejl. Den sista administratören kan inte stängas av.
- **Inställningar**: **Standard för nya spel** (ett publicerat blackjackbord blir standard för nya blackjackspel;
  befintliga spel behåller sina val), **Journal** (bolagets ändringar; **Hämta äldre**) och **Ta bort bolaget**.

### Publicera

Att spara ändrar bara utkastet; spelaren ser ändringen först efter publicering, från nästa runda.

| Knapp | Var | Vad den publicerar |
| --- | --- | --- |
| **Spara och publicera** | Dealerns flikar, överst | Alla öppna, publicerade blackjackbord som använder dealern ([Spara och publicera](#spara-och-publicera)) |
| **Spara och publicera** | Spelbordets kort på bolagets sida | Spelbordets bakgrund, bord, nivå och språk (roulette: bakgrund och bord), egen panel och egna marker som tas bort; bara det spelbordet, de publicerade scenerna står kvar |
| **Publicera** | Spelbordets kort på bolagets sida | Allt annat som skiljer sig från det publicerade för det spelbordet |
| **Spara och publicera** | Bolaget › Får använda | Bolagets listor och det bolaget får ändra själv; de publicerade scenerna får bara listornas bakgrunder och bord, och en nyss ibockad dealers scen kommer till |

Scener, Bordets plats och Material sparar bara. Spelborden får ändringarna när de publiceras.

## Partnerportalen

Partnerportalen (`/partner`, `/partner/{bolag}`) är bolagets yta. Bolagets personal loggar in på
`/partner/login` och ser bara sina aktiva medlemskap; intern personal når portalen med sin vanliga inloggning. Ett
bolag utan medlemmar får ingen partnerinloggning.

Menyn i bolagsvyn: **Översikt** · **Spelbord** · **Dealers** · **Spelare** · **Rapporter** · **Team** ·
**Integration** · **Hjälp och kontakt**. Ett menyval som rollen saknar behörighet för visas inte.

- **Spelbord**: bolagets öppna och pausade spelbord i en lista till vänster och det valda spelbordets kort till höger
  (på telefon listan eller kortet), samma kort som i Admin. Kortet visar förhandsvisningen, dealern med **Be om en
  dealer**, vad bolaget styr och vad Scoutgaming sköter, och fälten bolaget får ändra: **Bakgrund från början** och
  **Bord från början** bland bolagets bakgrunder och bord, **Nivå** och **Språk** bland det Scoutgaming gett, och
  dealern när bolaget får byta den (ett roulettebord har inte nivå och språk). Det Scoutgaming väljer står som en rad
  med orsaken (*Scoutgaming väljer bakgrunden.*), och ett val som inte går står kvar med orsaken. Ett gammalt val som
  scenen inte längre erbjuder, ett val som sparats men inte publicerats och spelbordets egen panel och egna marker
  visas och kan tas bort som i Admin (se [Ett bolag](#ett-bolag)). **Pausa spelbordet** och **Öppna spelbordet**
  finns när bolaget får pausa och spelbordet har publicerade spelinställningar (utan dem kan bolaget inte öppna det
  igen); ett spelbord som Scoutgaming pausat öppnas av Scoutgaming. Raden längst ned säger vad som ändrats, och
  **Publicera** publicerar det för bara det spelbordet; spelarna ser det efter pågående runda. Ett spelbords osparade
  val följer inte med till ett annat spelbord. Under listan öppnar **Bolagets standard** bolagets egna förval,
  **Spelkonsol** (bottenpanelens tema och markernas utseende för alla spelbord som inte har egna; bara utseende) och
  publiceringshistoriken, med utkast och granskning som förut. Flikarna **Spelinställningar** och **Tillgänglighet**
  säger att nivå, språk och öppet eller pausat ändras på spelbordets kort. Fliken **Dealer** visar scenens publicerade
  klippval för Scoutgamings personal. Spelbordets namn ändras av Scoutgaming.
- **Dealers**: dealerna bolaget har och vid vilka spelbord de står. **Begär annan dealer** öppnar Hjälp och kontakt.
- **Spelare**: ett tomläge tills spelare kopplats till bolaget.
- **Rapporter**: rundor, insatser, utbetalt och netto per spelbord för avslutade rundor, en valuta i taget.
- **Integration**: startadressen och bolagets egna API-nycklar, maskerade.
- **Hjälp och kontakt**: vad rollen får göra, orden och **Begär material**.

## Konton

- **Spelare**: sök på namn eller spelar-ID. **Ny spelare** skapar ett konto. Per spelare: **Spärra** och
  **Öppna**, **Byt lösenord** (med en orsak; gamla sessioner återkallas, saldo och historik behålls) och **Stäng
  för gott**, som inte går att ångra. Har spelaren en pågående runda spelas den klart först.
- **Personal**: Scoutgamings konton. Ett konto ger åtkomst till Admin, Partnerportalen och spelet. **Bjud in**
  skickar ett mejl; länken gäller 72 timmar och mottagaren väljer sitt lösenord. **Skicka inbjudan igen** och **Ta
  bort** finns per konto. Den sista administratören och ditt eget konto kan inte tas bort. Bolagens medlemmar
  bjuds in under Bolag › Team.

## System

**Spelstatus** (spelare, spelbord och dagens händelser), **Kortlekar** och **Spelintegritet**: välj ett publicerat
blackjackbord för att kontrollera auditkedjan och dess skor, och **Hämta skobeviset (JSON)** för en stängd sko.
Det är ett tekniskt integritetsbevis, inte en spelcertifiering. **Intern lobby** i sidhuvudet (`/admin/lobby`)
visar alla bolags spelbord, även pausade; `/lobby` är den publika.

- **AI-agenter**: OpenClaws roller i två flikar, och om OpenAI-nyckeln finns i driftmiljön (den visas aldrig).
  - **Roller**: välj roll. **Personlighet**, **Namn och stil**, **Vem du är** och **Minne** är texter som sparas
    var för sig. Har någon ändrat texten sedan du läste den sparas inget och ditt utkast finns kvar: **Läs in
    igen** och jämför. **Instruktioner från driften** visas men ändras i repot. **Får göra** gäller bara Hjälpen i
    dashboarden: **Inget** (förval), **Läsa** eller **Läsa och skriva** i rollens egen mapp. **Färdigheter**:
    **Lägg till färdighet**, ta bort och spara listan. Står det att Director behöver deployas om finns bara
    Modeller tills dess.
  - **Modeller**: ett modellval per roll, med reservmodeller.
  - **Öppna OpenClaws egen dashboard** för agentchatt, sessioner och allt annat.
- **Integration**: nycklar som låter ett bolags system starta spel. **Ny nyckel** kräver att du väljer bolaget.
  Nyckel och hemlighet visas bara en gång, när nyckeln skapas eller hemligheten roteras.
- **Demolänk** görs på bolagets sida.

## Roulette

Roulette skapas med **Nytt spelbord** (**Roulette · enkel nolla**) och publiceras från spelbordet. Dealerns sida
**Klipp** och **Bordets plats** visar blackjack; roulettens klipp beskrivs i
[roulettens klippkarta](../../../docs/games/roulette/KLIPPKARTA.md).

För spelaren: välj markervärde och klicka på satsningsbordet. Ångra, rensa och upprepa ändrar osända satsningar;
snurra skickar rundan. Roulette har enkel nolla, samma inloggning och demosaldo som Blackjack och ingen gemensam
nedräkning mellan spelare.

## Ta bort

Jakobs beslut 2026-11-04: borttagning är ett steg. Det finns inget Ångra. **Ta bort** öppnar en dialog som först
kör serverns kontroll och visar:

- **vad som påverkas**: spelbord (med bolag och läge), bolag, publiceringar, scener, sparade scener och klipp, och
  vilka bolag som **publiceras igen**;
- **vad som stoppar**, med en mening om var det åtgärdas. **Bekräfta** är avstängd tills kravet är löst;
- **vad som aldrig raderas**: journalen, ledgern (saldon och spelomgångar) och publiceringshistoriken;
- om **filerna raderas senare**, när inget annat längre pekar på dem. Material som väntar syns under Material ›
  **Väntar på att raderas** med orsaken och **Försök igen**.

**Bekräfta** skickar exakt den kontroll du såg. Har något ändrats sedan dess nekar servern och dialogen säger det;
välj **Kontrollera igen**. För material gör den en ny kontroll mot läget just nu, så sidan behöver inte läsas om och
nästa kort går att ta bort direkt efter ett fel; när materialet väl är borttaget säger dialogen det även om filerna inte
hann raderas, och de raderas senare. För en dealer eller ett klipp kan sidan behöva läsas om först. **Avbryt** eller Esc
ändrar ingenting. En lång lista rullar inne i dialogen; rubriken,
ett felmeddelande och knapparna står alltid kvar i fönstret.

| Vad | Var |
| --- | --- |
| Dealer | Dealern › Används av › **Ta bort dealern**; tidigare undanlagda under Dealers › **Papperskorgen**. Dealerns lobbymedia och det som är sparat för den (sparade scener och dealermaterial) följer med |
| Sparat för en borttagen dealer | Material › Används inte › **Sparat för borttagna dealers**: **Ta bort** på kortet eller **Ta bort allt som inte används** |
| Klipp | **Ta bort** på den valda tagningen i facket på dealerns sida Klipp |
| Material | **Ta bort** på kortet, eller kryssa i flera och **Ta bort valda** (se [Material](#material)) |
| Scen | Scenens sida › Mer › **Ta bort** |
| Sparad scen | Scener › Arkiv: **Ta bort** på kortet eller **Töm arkivet**. En sparad scen som ett spelbord pekar på, eller som ensam bär Standardbordets uppmätta plats, blir kvar och dialogen säger varför |
| Spelbord | **Ta bort** på spelbordets kort; bolaget publiceras igen utan spelbordet. Arkiverade spelbord under bolagets **Arkiverade spelbord** |
| Bolag | Bolaget › Inställningar › **Ta bort bolaget**. Bolaget stängs och får en sista publicering utan spelbord; historiken finns kvar, och bolaget kan inte återställas |

Det enda som inte är lätt att ta bort är det som ett **publicerat spelbord** visar: byt det först (**Ersätt** för
material, en annan dealer vid spelbordet). Det är ett skydd så att inget spelbord tappar något i tysthet. Ett material
som bara är ett val tas bort direkt, och bolaget publiceras igen utan det.

## Lobby och spelstart

I `/lobby` väljer spelaren bolag, spelbord och dealer och **Spela med …**. Spelet startar på
`/game?game=blackjack|roulette&operator=…&table=…`; `/player-login` är inloggningen. Ett bolag utan publicerat urval
visar inga öppna spelbord.

## Material och granskningsregler

- Text, ljud och bild i en tagning hör ihop. Ändrad text eller ändrade bytes ogiltigförklarar tidigare
  godkännande.
- Fri chatt visas aldrig med en gammal inspelad talfilm.
- Filnärvaro, hash, uppspelningskvitto eller ett godkänt klippval är inte godkänd läppsynk. Ljud och läppsynk
  bedöms av Jakob.
- Använd [tagningsmallen](templates/media-take.md) vid medieöverlämning.

## Äldre adresser

Gamla bokmärken leder till rätt sida: frågor som `?flik=agenter`, `?flik=integration`, `?flik=spelare` och
`?flik=personal` på System och Konton, `?view=create` på Bolag och `?filter=bordsgrafik` på Material. En dealers
gamla klippkarta (`/karta`, `?flik=…`, `?panel=…`) leder till dealerns sida, och `?flik=tal` till Röst och persona.
Andra gamla Admin-adresser skickas till sin nya sida efter samma behörighetsprövning. `/control/*` och `/lab` leder
till Admin; `/bo` är borta. Se även [utvecklarreferensen](../README.md), [lagrings- och
uppspelningskontrakt](../../../docs/media/PRESENTATION-RUNTIME.md) och [läget](../../../docs/NEXT-AGENT.md).
