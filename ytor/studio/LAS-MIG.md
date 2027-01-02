# Studion

Sidorna där Scout gör en dealer och sätter ihop scener: en första sida och fem steg i två avdelningar, *Skapa dealer* och *Studion*. Steg 3, *Rörelser*, steg 4, *Grå studio*, och steg 5, *Lägg ut*, är byggda, på steg 1 personerna, deras samtycke, *Ta emot en docka* och *Ny filmdealer*, och på steg 2 rörelseprovet, de tre bockarna och *Godkänn dealern*. Resten säger än bara vad det ska göra och när det byggs. Hur det ska bli går att klicka igenom i förhandsvisningen i [webben](../webb/LAS-MIG.md). Den leverans som bygger ett steg byter ut stegets sida här och stryker det i förhandsvisningen.

Studion är ett eget projekt under `/studio` på webbens adress. Då finns varken webbens databasadress eller spelserverns hemlighet i dess process, och `granser.json` fäller en import av plånboken och ingressen.

| Fil | Innehåll |
|---|---|
| `steg.ts` | Stegen, avdelningarna och `studioadress()`. Enda stället som skriver `/studio`. Ren kod |
| `sidor.ts` | Enda listan över sidorna. Alla kräver Scout och vyn `utvecklare`. Raden säger också vilka frågor sidan läser ur adressen, om den ritar i 3D och om den visar scenernas bilder ur det publika lagret |
| `sida.ts` | `skyddadSida`. Varje sida går genom den. Frågor som inte står i raden tas bort före prövningen, så att en länk som ett program har lagt något till i ändå går att öppna |
| `miljo.ts` | De två inställningarna som krävs, och kopplingen till konton och databas. `app()` är sidornas och kastar utan dem. `ruttapp()` är rutternas: den kastar aldrig, och nekar allt utan `PUBLIK_ADRESS` |
| `varden.ts` | Webbens adress. `publikaHuvuden` sätter den som värd för sidorna i `sida.ts`. Ren kod |
| `proxy.ts` | Körs före varje sida och rutt: tvättar huvuden, sätter säkerhetsregeln och sidans adress. Bara en sida med `tredimension` får det som 3D behöver. En sida med `bilder` får bara hämta bilder från `FILVARD`. En rutt får en regel som inte tillåter något. Med molnets lager får sidorna i `SIDOR` också skicka filer till leverantörens adress |
| `tagningsplanen.ts`, `filmpris.ts` | Tagningsplanen och dess pris. Se *Tagningsplanen* |
| `tagningen.ts`, `tagningsrutter.ts`, `app/api/tagningar/` | En uppladdad tagning: det som sidan läser på servern, kontraktet med webbläsaren och de fyra rutterna. Se *Ladda upp en tagning* |
| `valen.ts`, `utbud.ts`, `dealerslag.ts`, `filer.ts` | Steg 4: valen i adressen, det som går att välja och var filerna ligger |
| `scenadress.ts`, `scenrutter.ts`, `app/api/scener/` | Den sparade scenen: dess plats i adressen, kontraktet med webbläsaren och de sju rutterna. Se *Spara scenen* och *Steg 5, Lägg ut* |
| `lagg-ut/` | Det som Lägg ut gör på servern, och scenens bild. Se *Steg 5, Lägg ut* |
| `egna-klipp.ts`, `spelplan.ts` | Egna filmklipp i steg 4: vad varje fil är, och korten i varje ruta. Utan React |
| `personrutter.ts`, `app/api/personer/` | Personerna: kontraktet med webbläsaren och de fyra rutterna. Se *Steg 1, Input* |
| `dealerrutter.ts`, `app/api/dealrar/` | En ny dealer, dess läge och raderingen: kontraktet med webbläsaren och de tre rutterna. Se *Steg 1, Input* och *Dina dealrar* |
| `dockrutter.ts`, `app/api/dockor/`, `app/api/dealrar/[id]/person/` | En färdig docka, granskningen av den, och en dealer som får sin person: kontraktet med webbläsaren och de tre rutterna. Se *Ta emot en docka* och *Steg 2, Docka* |
| `gor-klara.ts`, `app/api/dealrar/[id]/gor-klara/` | Köar jobbet som gör dockans rörelser klara, i anroparens transaktion, och rutten som gör det. Bara för servern. Kontraktet står i `dockrutter.ts`. Se *Rörelserna* under *Steg 2, Docka* |
| `jobbrutter.ts`, `app/api/jobb/` | Jobben i kön: kontraktet med webbläsaren och de två rutterna. Se *Visa ett jobb* |
| `filrutter.ts`, `grind.ts`, `lager.ts`, `app/api/` | Filerna: kontraktet med webbläsaren, grinden för filer med en person, fillagret och rutterna. Se *Ladda upp en fil* |
| `lagerval.ts` | Läser miljön och väljer fillager: det lokala, molnets eller inget. Ren kod, så att `proxy.ts` och `lager.ts` gör samma val. Se *Lagret* |
| `klippvalsrutter.ts`, `app/api/klippval/`, `app/api/klipp/` | Klippvalen: kontraktet med webbläsaren, rutten och granskningen av ett filmklipp. Se *Klippvalen* |
| `bestallningsrutter.ts`, `bestall-klipp.ts`, `app/api/bestallningar/` | Beställ ett klipp från kartan: kontraktet med webbläsaren, det som servern räknar och sparar, och de två rutterna. `bestall-klipp.ts` är bara för servern. Se *Beställ ett klipp* |
| `provrundsrutter.ts`, `app/api/provrunda/` | Provrundan: kontraktet med webbläsaren och rutten. Se *Spela en hel hand* |
| `delar/skal.tsx`, `delar/meny.ts` | Sidhuvudet med menyn på varje sida. Se *Första sidan och menyn* |
| `senaste.ts` | Vilka scener som står under *Senaste arbetet*. Ren kod |
| `delar/utkastbild.tsx` | Scenens bild, ritad ur valen. På första sidan, i *Dina scener*, i krocken och i steg 5 tills 3D-scenen syns. Med `bild` ligger bilden från *Lägg ut* över |
| `delar/posta.ts` | `posta` och `hamta`: en fråga till studions egna rutter, med egen klocka. Säger om svaret tappades, och bär bara serverns kod |
| `delar/jobbrad.tsx`, `delar/jobblage.ts`, `texter/jobb.ts` | Raden som visar ett jobb medan det pågår. `jobblage.ts` frågar servern, utan React. Se *Visa ett jobb* |
| `delar/filmottagning.tsx`, `delar/uppladdning.ts`, `texter/uppladdning.ts` | Skärmen där man laddar upp: välj, dra, frågan om en verklig person, förlopp och avbryt. `uppladdning.ts` gör stegen, utan React |
| `delar/dockbeskedet.tsx`, `texter/dockbesked.ts` | Svaret om en docka, lika på steg 1 och 2. `dockbesked.ts` är det enda stället med en mening per brist |
| `app/`, `delar/`, `texter/` | Sidorna, det som flera sidor ritar, och alla ord |
| `vercel.json` | Projektets eget bygge. Rotens `vercel.json` gäller webben och realtidskanalen |

## Lägg till en sida

1. Lägg en rad i `SIDOR`. Ett nytt steg läggs i `STEG` och får sin rad av sig självt.
2. Skriv orden i `texter/`. Studion får säga ankare, stadium, överlapp och tagning. Resten av ordlistan gäller också här.
3. Skriv `app/<adress>/page.tsx`. En mapp inom parentes syns inte i adressen:

```tsx
export default skyddadSida('/1-input', ({ aktor, data }) => …, (tx, aktor) => las(tx, aktor));
```

- Det tredje argumentet läser sidans uppgifter, i samma läsning som prövar behörigheten. Säg deras typ: `skyddadSida<Mina>(…)`.
- Vanliga länkar inom studion skrivs med `studioadress('/2-docka')`, och länkar till webben som de är: `/chef`. Next lägger själv till `/studio` i `Link` och `redirect()`.
- `layout`, `error`, `not-found` och `forbidden` importerar aldrig `sida.ts`, `miljo.ts` eller `grund`.

## Första sidan och menyn

`/studio` har ett stort kort per avdelning, som leder till avdelningens första steg, och under dem *Senaste arbetet*.

- **Senaste arbetet** är de tre översta ur `lasScenposter` som inte är undanlagda. Dörren har den senast sparade först, och sidan sorterar inte om. Kortet säger *Sparad i dag*, *i går* eller datumet, efter dagen i Sverige: `studio.senaste.sparad`. Kortet och länken räknas av samma `scenkort` som i *Dina scener*, och *Fortsätt* är samma länk som *Öppna*. Utan scener står en mening där.
- **Scenerna läses i sidans tredje argument,** alltså i samma läsning som prövar rätten.
- **Tagningsplanen** nås med en knapp i kortet *Studion*. Den ligger ovanpå kortets länk.
- **Menyn** står i sidhuvudet på varje sida, med fyra rader: *Skapa dealer*, *Studion*, *Dina scener* och *Dina dealrar*. Märket till vänster går till första sidan. Under menyn står bara den egna avdelningens steg, och på första sidan inga.
- **`menyFor` räknar menyn ur det som sidan ger `Skal` som `aktuellt`:** stegets nummer, `'scener'` för *Dina scener* eller `'dealrar'` för *Dina dealrar*. *Tagningsplan* säger steg 3, så där är *Studion* markerad.
- **Länkarna i menyn bär inga val.** Steg 4 minns valen och scenen i fliken.

## Steg 1, Input

Ett kort per person i ett enda läge, *Ny person*, texten som personen läser, och listan *Ny dealer*. Läget räknas av `lasPersoner` i [personer](../../innehall/personer/LAS-MIG.md), aldrig här.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/personer`, med `{ id, namn }` | `innehall.skriva` | En ny person. Webbläsaren gör id:t, och samma fråga igen ger samma person. Svaret bär bara id:t |
| `POST /api/personer/[id]/samtycke`, med `{ textversion }` | `innehall.skriva` | Personens ja till att bygga och visa, utan bevis. Är texten på skärmen en annan än serverns blir svaret `inaktuell`, och inget sparas |
| `GET /api/personer/[id]/foljd` | `person.radera` | Det som rutan visar före en radering: antalen, kvittot och spelens namn, också andra bolags. Läser bara |
| `POST /api/personer/[id]/radera`, med `{ namn, kvitto }` | `person.radera` | Börjar raderingen. Går inte att ångra. Samma fråga igen ger samma jobb |
| `POST /api/dealrar`, med `{ id, namn, slag: 'film' }` | `innehall.skriva` | En ny filmdealer utan klipp och utan person. Webbläsaren gör id:t, och samma fråga igen ger samma dealer. Svaret bär bara id:t. Är id:t en dockas blir svaret `inaktuell`, och heter en person i listan så blir det `personens_namn` |
| `POST /api/dockor`, med `Dockfraga` | `innehall.skriva` | En färdig docka som redan är uppladdad: dealern, dess person, jobbet `ta-emot-docka`, och en `tvatta-bild` per bild. Svaret bär bara id:n. Samma fråga igen ger samma dealer och samma jobb. Ett nytt jobb görs bara när det förra inte gick, när dess svar aldrig kom fram, eller när det svarade `handstorlek` och frågan bär en storlek. En fil av fel slag, med en annan person eller hos en annan dealer ger samma `saknas` som ett okänt id |
| `POST /api/dealrar/[id]/person`, med `{ person }` | `innehall.skriva` | Knyter en dealer utan person till en person som är klar, och märker filerna. En inlämnad fil som nekades läggs i personens underlag, så att raderingen når den. En docka som ingen fil är inlämnad till, som prövas just nu, som väntar på en handstorlek eller vars kontroll inte gick, ger `inaktuell`. Det gör också en filmdealer med en film som läses just nu eller vars läsning gick fel av något annat än filmen. Samma fråga igen ändrar inget |

| Fil i `app/(skapa-dealer)/1-input/` | Innehåll |
|---|---|
| `personer.tsx`, `personkort.tsx` | Listan med *Ny person*, och kortet med *Läs texten* och *Samtycket är lämnat* |
| `personlage.ts` | Vad kortet visar i varje läge: ordet, färgen, knapparna och varför *Ta emot* är låst. Också personens beteckning, och de som går att välja till en docka |
| `bevis.tsx` | *Lämna beviset*, i läget *Bevis saknas*: filen som visar att personen har sagt ja |
| `knyt.tsx` | *Knyt en dealer*, i läget *Klar*: en dealer som finns men saknar person |
| `personforsok.ts` | Försöket att spara, utan React: ett id per namn, samma id när svaret tappas, en fråga i taget |
| `radera.tsx` | Knapparna *Ta tillbaka samtycket* och *Radera allt om personen*, rutan, och förloppet på kortet |
| `raderingen.ts` | Raderna i rutan och i förloppet, jämförelsen av namnet och de två frågorna, utan React |
| `ny-dealer.tsx` | `SATTEN`: sätten att få en ny dealer |
| `filmdealer.tsx` | *Ny filmdealer*: rutan med namnet, och *Visa i Grå studio* när den är sparad |
| `ta-emot.tsx` | *Ta emot en docka*: rutan med namnet, filen, svaret, personen och bilderna |
| `dockforsok.ts` | Kontrollen i fliken, meningarna och frågan till servern, utan React |
| `dealerforsok.ts` | Försöken att spara en filmdealer och att knyta en dealer, utan React. Samma regler som `personforsok.ts` |

- **Ett nytt sätt i *Ny dealer*:** skriv en egen fil bredvid, med `'use client'` och en komponent som tar `personer`, och byt `null` mot den på din rad i `SATTEN`. Kommentaren före raden säger vilken leverans den hör till. Då försvinner *Kommer*, och rutan står under raden. Ändra inget annat på sidan. Orden står i `nyDealer` i `texter/personer.ts`.
- **Rutan får alla personer,** också de som inte är klara att använda. Servern prövar samtycket igen.
- **Namnet står bara i databasen och på sidan.** Fältet har inget `name`, knappen är låst tills sidans kod är igång, och inget fel, ingen adress och ingen logg bär det.
- **Så länge texten är ett utkast** säger sidan det, och ett ja sparas utan att räknas. Det styrs av `SAMTYCKESTEXT.version`, så raderna försvinner av sig själva när texten är godkänd.
- **Ett kort som raderas eller är raderat har inga knappar,** utom *Försök igen* när raderingen inte gick.

### Ny filmdealer

- **Namnet syns för spelarna,** och fältet säger det. Det står i databasen och på studions sidor, aldrig i ett svar, ett fel eller en adress.
- **Ingen fråga om en verklig person här.** Den ställs när filmen laddas upp. Raderingen av en person når bara personens egna dealrar. Därför säger texten vid fältet att en verklig persons namn inte ska stå här, och servern nekar samma namn som en person i listan har. En person som läggs till efter dealern stoppas inte: rätta det med *Knyt en dealer* på personens kort.
- **Två dealrar får heta lika.** Varje sparad dealer har sitt eget id, och det är id:t som står i länken till steg 4.
- **Att byta namn på och ta bort en dealer** kommer senare i bygget.

### Ta emot en docka

- **Filen prövas i fliken** så snart den är vald, med `provaDockfil` ur [dockor](../../innehall/dockor/LAS-MIG.md). Koden hämtas först då. En fil som inte går att använda får sin mening, och ingen knapp att skicka den med. Andra brister syns men stoppar inte. Jobbet `ta-emot-docka` prövar filen igen, och dess svar är det som gäller.
- ***Ja* är förvalt** på frågan om en verklig person syns. Är ingen person klar, eller är grinden stängd, säger rutan varför det inte går. Med *Ja* går det att lägga till högst tre bilder av personen.
- **Ordningen:** dockans fil, bilderna och sist `POST /api/dockor`. Två tryck ger en fråga, och ett omförsök behåller dealerns id och filerna som redan är uppe.
- **En fil tas emot till en dealer.** Två frågor om samma fil men var sin dealer står i kö på filens lås, och den andra får `saknas`. Det som avgör vems filen är läses först under låset, i `app/api/dockor/filer.ts`.
- **Låsen tas i ordningen** person, dealer, dockans fil (`taFillas`), filernas rader och konto. Varför filens lås går före raden står i [personer](../../innehall/personer/LAS-MIG.md#låsen).
- **Efter serverns ja** laddas `/2-docka?dealer=<id>&fil=<id>` som en hel sida, för steg 2 har en egen säkerhetsregel. Adressen bär bara id:n.
- **En ny brist** är en kod i `Dockbrist` och en mening i `texter/dockbesked.ts`. Typkontrollen fäller den som saknas.

### Beviset och en dealer som får sin person

- **Beviset** går genom samma uppladdning, med slaget `bevis`. Slutanropet bär versionen av texten som personen sa ja till, och sparar filen och samtycket på en gång. Har texten ändrats blir svaret `inaktuell`.
- **Så länge texten är ett utkast** räknas inget ja. Kortet säger det och står kvar på *Samtycke saknas*, så beviset går inte att lämna förrän texten är godkänd.
- ***Knyt en dealer*** visar dealrarna ur `lasDealrarUtanPerson`. Servern prövar samtycket igen. Det går inte att ångra i studion.

### Radera en person

- **Båda knapparna öppnar samma ruta,** för att ta tillbaka samtycket är en radering. Den säger det överst. *Ta tillbaka samtycket* finns när ett ja är lämnat. Ett ja till ett utkast syns inte i läget, så då finns knappen också på *Samtycke saknas*.
- **Två personer får heta lika.** Därför står *Beteckning*, slutet av personens id, under namnet på kortet och alltid i rutan. I valet av person till en docka står den efter namnet när någon annan i listan heter likadant.
- **Rutan öppnas när följden är läst,** och säger varje tal, också noll. Alla spel byter namn, så det finns inget att kryssa i. Saknas något i svaret visas bara ett fel, och inget går att radera.
- **Kvittot skickas tillbaka oläst.** Svarar servern `andrad_plan` läses rutan om, namnet töms och rutan säger varför.
- **Två tryck ger en fråga.** Ett tappat svar ger samma fråga en gång till av sig själv. Tappas den också säger rutan att ingen vet, och ett nytt tryck är fortfarande samma fråga. Detsamma gäller när omförsöket får ett nej som inte avgör saken, till exempel att kontot är utloggat. Kortet säger då *Oklart* tills listan är omläst. `raderad` är klart, inte ett fel.
- **Förloppet hör till personen.** `page.tsx` läser det senaste jobbet för den som raderas, så det finns kvar efter en omladdning. *Försök igen* öppnar rutan, för namnet krävs igen.
- **Ett nytt slag att vänta in** är ett tal i jobbets framsteg, en rad i `KVAR` i `raderingen.ts` och en mening i `radera.kvar` i `texter/personer.ts`.

## Visa ett jobb

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `GET /api/jobb/[id]` | `innehall.lasa` | Läget, framsteget och felkoden. Aldrig jobbets mål, person eller konto |
| `POST /api/jobb/[id]/avbryt`, med `{}` | `innehall.skriva` | Ber jobbet sluta. En radering, och ett köp som är skickat, svarar `gar_inte` |

```tsx
<Jobbrad jobb={jobb} rubrik="Raderingen" rader={(framsteg) => […]} igen={() => …} onKlar={() => router.refresh()} />
```

- **`Jobbrad` vet inget om vad jobbet gör.** Sidan skickar med rubriken och raderna. Lägg aldrig in något om ett visst jobb där.
- **Raderna ritas bara när jobbet har ett framsteg.** Innan dess säger `Jobbrad` själv att det börjar strax, och efter en minut i kön att det väntar på sin tur. Kön tömmer framsteget varje gång jobbet hämtas, så raden behåller det senaste.
- **Sidan läser jobbet först,** med `jobbuppgift()` i `delar/jobblage.ts`. Sedan frågar raden själv var tredje sekund, glesare när svaret uteblir, och slutar när jobbet är slut, när servern säger nej eller när sidan stängs.
- **`avbryt` och `igen` ritas bara när de skickas med,** och när de gör något. `avbryt` är ett löfte som är klart när rutten har svarat.
- **`onKlar` ropas en gång,** när jobbet blir klart medan raden syns.
- **Tre fält till är valfria:**

| Fält | Gör |
|---|---|
| `mataren` | Gör framsteget till `{ klara, alla, rad }`, och då ritas en mätare med talet bredvid i stället för raderna. Båda ligger utanför det som läses upp. Skärmläsaren får en mening när en, två och tre fjärdedelar är passerade. `null`: framsteget säger det inte |
| `onSlut` | Ropas en gång när jobbet slutar medan raden syns, också när det misslyckades eller avbröts |
| `felord` | Sidans egna ord för en felkod, när de i `texter/jobb.ts` är för allmänna |

## Steg 2, Docka

Listan över dockorna, och den valda: stilla bakom det grå bordet medan den kontrolleras, och sedan i rörelseprovet, där man sätter tre bockar och godkänner. Under står hur kontrollen gick, och handstorleken när händerna inte kändes igen. Sist står kortet *Rörelserna*. Att prova fler miner och jämföra med den förra dockan kommer senare i etapp 6.

`?dealer=<id>&fil=<id>`

| Fil i `app/(skapa-dealer)/2-docka/` | Innehåll |
|---|---|
| `page.tsx` | Läser dockorna, granskningen, bildernas jobb och kontrollen av filen i adressen. Ett id som inte finns, och en fil som inte är dockans, ger samma rad |
| `dockan.tsx` | Scenen, kontrollen, bilden som är kvar och valet av handstorlek |
| `docksvaret.ts` | Jobbets sista framsteg som meningar, och hur det gick med bilderna. Ren kod |
| `stilla.ts` | Ställningen utan rörelse: dockans egen hållning, på dealerns plats. Ren kod |
| `rorelserna.tsx`, `rorelselaget.ts` | Kortet *Rörelserna*. `rorelselaget.ts` säger vad som står och ställer frågan till rutten, utan React. Se *Rörelserna* nedan |
| `granska.tsx`, `granskaforsok.ts`, `lagesmarke.tsx` | Läget, bockarna, *Godkänn dealern*, *Godkänn inte* och frågan till servern |
| `rorelseprovet.tsx`, `provscen.ts`, `narbilder.ts` | De tre närbilderna och *Spela igen*, hämtningen och spelningen, och var kamerorna står |

- **Dockan syns direkt,** ur filen som laddades upp, medan jobbet prövar den. När den har en version visas den lätta filen. En nekad fil visas aldrig.
- **Handstorleken** skickas som samma fråga en gång till, med `handprofil`. Servern gör då ett nytt jobb, och adressen är densamma.
- **Ett klart jobb utan svar** får en egen mening och *Försök igen*. Servern gör då om kontrollen.
- **Bilderna av personen** görs efter dockan, så en kan pågå eller ha gått fel när dockan är klar. Den står som ett eget jobb, under kontrollen eller ensam när adressen saknar `fil`. En bild som inte går att använda får en rad så länge dockan finns.
- **En bild som görs om** skickas som samma fråga en gång till, och den kräver dockans fil. Utan `fil` i adressen läser sidan den ur databasen: helst den senaste vars kontroll har svarat, så att servern bara gör om bilden. Finns ingen inlämnad fil kvar saknas knappen.
- **Kontrollen läses bara när adressen har `fil`.** Länken i listan har den så länge dockan saknar version, så att den som väntar på en handstorlek går att hitta tillbaka till.
- **Klickprovet läser** `data-docka` (`laddar`, `klar` eller `fel`) och `data-kontroll` (`pagar` eller `slut`). Det sista finns bara när adressen har `fil`.
- **Vad sidan ritar** prövas utan webbläsare i `2-docka/prov/sidan.test.ts`. `oppnaSida` i `prov/rita.ts` kör en `page.tsx` i Node med en påhittad databas och ger texten som servern skickar. Den går att använda för andra sidor, och tar ett annat konto som tredje argument: se `bibliotek/dealrar/prov/sidan.test.ts`.

### Rörelserna

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/dealrar/[id]/gor-klara`, med `{}` | `innehall.skriva` | Köar rörelserna för dockans senaste version: alla, utom dem som dealern har raderat. Två tryck ger samma jobb. En docka med en person kräver grinden och personens ja |

| Läge | Kortet säger | Knapp |
|---|---|---|
| Inget jobb än | Hur många som är klara | *Gör klara rörelserna*, eller *Gör om* när inget saknas |
| Väntar eller pågår | *Rörelserna görs klara*, mätaren och *12 av 74* | *Avbryt* |
| Det sista gick bra | *Alla 74 rörelser är klara.*, eller hur många som saknas, och hur många som inte gick att göra om | *Gör om* |
| Avbrutet eller misslyckat, och några saknas | Hur många som är klara, och varför det inte gick | *Försök igen* |
| *Gör om* avbrutet, och inget saknas | *Alla 74 rörelser är klara.*, som före trycket | *Gör om* |
| *Gör om* misslyckat, och inget saknas | *Alla 74 rörelser är klara. Det gick inte att göra om alla.*, och varför | *Försök igen* |
| Underkänd, eller utan den tunga filen | Hur många som är klara, och att de inte går att göra om | Ingen |
| Listan är inte inlagd | Att rörelserna inte går att göra klara här än | Ingen |

- **Utan version finns inget kort.**
- **Alla tal kommer från servern.** *Alla är klara* läses ur de sparade raderna och sägs bara när inget saknas, aldrig för att jobbet heter klart. När jobbet slutar, och när servern har svarat på ett tryck, läses sidan om.
- **En raderad rörelse görs aldrig igen.** Dess fil kommer inte tillbaka, så jobbet hade stannat på den. Har dealern raderat någon av listans rörelser skickar `gor-klara.ts` de andras id:n, annars en tom lista. Är alla raderade, eller är de andra fler än `FLEST_VALDA`, blir svaret `inaktuell` och inget köas. På kortet räknas en raderad rörelse som klar, medan mätaren bara räknar dem som jobbet gör.
- **En rörelse som inte gick att göra om** har sin gamla rad kvar och räknas som klar. Bara jobbets `gickInte` säger det. Den gröna bocken står när inget saknas och inget gick fel.
- **Rutan som läses upp** finns hela tiden, tom medan jobbet går. Dölj den aldrig med `hidden`, för då läses inte slutet upp.
- **Efter ett tappat svar läses sidan inte om,** för utan nät hade den försvunnit innan felet gick att läsa. Trycker någon igen blir det samma jobb.
- **Alla tre knapparna ställer samma fråga.** Jobbet räknar bara ut det som saknas eller har ändrats, och *Gör om* säger det.
- **Försvinner knappen som har fokus** tar kortet fokus, så att den som använder tangentbord är kvar.
- **Orden** står i `texter/rorelserna.ts`, och `2-docka/prov/rorelserna.test.ts` ritar varje läge. Klickprovet söker på samma ord.

### Rörelseprovet och Godkänn dealern

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/dockor/[id]/granska`, med `Granskafraga` | `innehall.skriva` | En bock, *Godkänn dealern* eller *Godkänn inte* för dockans senaste version. Samma fråga igen skriver inget. En äldre version, en bock för andra filer än provets, en saknad bock och en docka utan prov ger `inaktuell`. För en docka med en person krävs grinden och personens ja, utom för *Godkänn inte*. Ett nytt godkännande ger en rad i journalen och köar jobbet som gör rörelserna klara. Svaret bär bara dealerns id och versionen |

| Läge | Det som syns |
|---|---|
| Ingen version än | Den stilla dockan, att provet kommer, och jobbets rad |
| En version utan prov | Den stilla dockan, varför den inte går att godkänna, jobbets rad och *Godkänn inte* |
| Väntar, med noll till tre bockar | Provet på hela bredden, en bock under varje närbild, *Godkänn dealern* och *Godkänn inte* |
| Godkänd | Provet, bockarna som rader, dagen och länken till steg 3 |
| Inte godkänd | Provet, dagen och länken till steg 1 |

- **Allt kommer ur `lasGranskning`.** Ett tryck ändrar aldrig något på skärmen. Efter varje svar, också ett nej, läser sidan om sig, och bocken visas först då. Två tryck ger en fråga.
- **Kom inget svar fram läses sidan inte om.** Utan nät byter `router.refresh()` annars hela sidan mot webbläsarens felsida. Provet står kvar, raden säger att det är oklart om det sparades, och samma tryck går att göra igen.
- **Listan säger läget** för varje dockas senaste version med samma märke som står ovanför provet, `lagesmarke.tsx`.
- **Bockarna hör till en version.** Kommer en ny, till exempel genom en annan flik, är de tomma igen, och *Godkänn inte* som stod öppen stängs.
- **En bock gäller filerna som skärmen visade.** Den bär deras id:n, och rutten jämför dem med `lasGranskning` efter `sattBock`, i samma transaktion. Har en rörelse i provet gjorts om emellan blir svaret `inaktuell`, inget sparas och sidan visar det nya provet med tomma bockar. Ett godkännande behöver dem inte: bockar för andra filer räknas aldrig.
- **En bock är låst tills dockan har synts i provet.** En fil som saknas eller hänger kan alltså aldrig leda till en bock. Den går inte att ta bort.
- **Saknas provet** läses kontrollerna ur databasen, och utan `fil` i adressen visas den senaste. Säger den som gav versionen att ögonen eller munnen inte rör sig står `dockbesked['ogon-mun']`, en enda gång, och dockan går aldrig att godkänna, inte heller när rörelserna är gjorda. En docka som togs emot innan provet fanns säger bara att det saknas.
- ***Godkänn dealern* köar samma jobb som *Gör klara rörelserna*,** i samma transaktion. Görs de redan, eller går de inte att göra, gäller godkännandet ändå. Ett omförsök av godkännandet köar inget.
- ***Godkänn inte* frågar en gång till,** för det går inte att ångra.
- **En godkänd docka går inte att välja i steg 4 än,** inte heller när alla rörelser är klara: `utbud.ts` läser inte dockorna. Texten `upplastRad` säger det, och ändras när steget gör det.
- **Inget konto når webbläsaren.** `page.tsx` tar bort dem, och `sidan.test.ts` prövar det.
- **Klickprovet läser** `data-granskning` (`vantar`, `godkand` eller `underkand`), och `data-docka` och `data-prov` (`vilar`, `spelar` eller `klar`) på provets yta.

## Steg 3, Rörelser

Kartan över klippen: rundan stadium för stadium, rutorna i det valda stadiet och klippkortet för rutan man väljer. Det valda klippet går att spela med dockan, för sig eller med klippet före och efter. En filmdealers klipp spelas som film framför bordet, ett i taget. En rörelse går att justera och titta på, och inget av det sparas. Kartan är en dealers: överst väljer man Scouts docka, en egen docka eller en filmdealer, och kortets klipp får *Förval*, *Variant* eller *Välj bort*, se *Klippvalen*. För en docka går ett klipp att beställa från kortet, se *Beställ ett klipp*. På varje kort, också på ett hål, skriver man hur dealern ska göra. Utan inlagd dealer visas listan som alla delar, utan val och utan fält.

| Fil i `app/(studion)/3-rorelser/` | Innehåll |
|---|---|
| `karta.ts` | Reglerna, som ren kod: rutorna, läget, skälet till ett hål, summorna, rutnätet och den läsbara raden |
| `underlag.ts` | Kartan ur standard-1, dealrarna att välja bland, och en dealers klipp med valen (`lasDealerkarta`). För en egen docka också filen till varje färdig rörelse, och jobbet till den som inte är det. `flyttmal` räknar var varje klipp får ligga. Bara servern, och bara `page.tsx` i steg 3 och 4 läser den |
| `tangenter.ts` | Vart en piltangent går i rutnätet |
| `kartan.tsx` | Håller valen (stadium, hand, filter, ruta) och sätter ihop delarna |
| `rundan.tsx`, `filtren.tsx` | Summan och en knapp per stadium. *Det som krävs* eller *Allt*, nivån, och *Bara det som saknas* |
| `rutnat.tsx`, `rutrad.tsx`, `ruta.tsx` | Tabellen plats gånger kort eller hand, rutorna utanför den, och själva rutan |
| `utan-ruta.tsx` | Filmerna som ingen har tolkat, hopfällda |
| `grannar.ts` | Rundans ordning, och klippet före och efter en väg. Ren kod |
| `leden.ts` | Filens namn, korten som ligger och läggs, och var en följd delas. Ren kod |
| `spelruta.tsx`, `dockscen.ts` | *Spela* och *Spela med grannarna*. `dockscen.ts` hämtar 3D-koden, bordet, dockan och rörelserna, utan React |
| `filmruta.tsx`, `filmscen.ts` | *Spela* för en filmdealer. `filmscen.ts` hämtar 3D-koden, bordet, filmen och kortets spår, och säger vad som fattas, utan React |
| `granska-klipp.tsx` | *Godkänn*, *Underkänn* och *Gör om* på ett klipp, och de två under *Mer* för ett godkänt filmklipp |
| `hogerruta.ts` | Regeln för klippkortet, som ren kod: läget, knappen som är fylld, det bredvid och det under *Mer* |
| `hogerruta.tsx` | Klippkortet. Bara ordningen: `namnet`, `halet`, `vagarna`, `klippen`, `direktiv`, `tagningen` och `dra` har var sin fil |
| `flytt.ts`, `dra.tsx` | Flytten av ett klipp till ett annat kort. `flytt.ts` är ren kod: beskedet för en ruta, begäran som flytten ger och dragets lägen. `dra.tsx` har handtaget på klippets rad, raden som följer med medan man drar, och listan *Flytta till …* |
| `direktiv.tsx`, `texter/direktiv.ts` | *Direktiv*: fälten på kortet, och fälten på ett klipp som är variant. Det som är skrivet men inte sparat ligger i `delar/klippforsok.ts` |
| `halets-kort.ts` | Vilket kort ett hål är. Körs på servern av `underlag.ts` |
| `bestall.tsx`, `bestallning.ts`, `texter/bestall.ts` | Rutan *Beställ ett klipp*, och raden för ett klipp som inte är färdigt. `bestallning.ts` frågar servern och håller nyckeln, utan React. Se *Beställ ett klipp* |
| `direktivkort.ts` | Vilka kort som får fält i rutan: det som visas, och det som är skrivet på rutans andra kort |
| `justera.tsx`, `justerlinje.tsx`, `texter/justera.ts` | Läget *Justera*: knappen, valet *Hand* eller *Blick*, handtagen på bilden och raden med det som blev. Tidslinjen och knapparna under den |
| `justering.ts` | Reglerna för läget, som ren kod: vilka klipp som får det, dragen, *Ångra* och när ett drag stoppas |
| `justerscen.ts` | Dockan i läget, utan React: hämtar spåret och figuren, räknar om, mäter och spelar |

- **Det som krävs kommer ur kontraktet,** `HANDLINGAR` i `spel/blackjack`, aldrig ur listan. Annars syns inget hål.
- **En ruta finns** när den har minst ett förval inom vald nivå. Annars är den ett hål: *saknas*, eller *bortvald* när klippen är bortvalda.
- **En delning från en annan hand än den närmast före** har en egen ruta, `dela.p2.h3.f1`, bredvid rutnätet under *Allt*. Den krävs aldrig. Rutan går att skriva direktiv på och flytta klipp till, men inte att beställa till: en beställning kan inte säga källhanden än.
- **Bara `summera` räknar.** Summan är alltid summan av rutorna. *Bara det som saknas* döljer rutor men ändrar ingen summa, och ett stadium utan krav säger *Krävs inte*.
- **Rutnätet är ett enda stopp för Tab:** rutan man stod på senast, annars den valda, annars den första. Pilarna, Home och End flyttar, och Enter väljer.
- **Under 1 024 px** ligger klippkortet under kartan. Fokus går dit vid ett val, och *Till kartan* går tillbaka till rutan. Tabellen rullar i sin egen ram.
- **Klickprovet läser** `data-ruta`, `data-lage`, `data-stadium`, `data-finns`, `data-av`, `data-summan` och `data-vald`.
- **Rundans ordning är inte rutnätets.** Dealern ger kort 1 till varje plats och sig själv, sedan kort 2. Markerna går före insamlingen, som i spelet, och rundan slutar när korten är insamlade. `ORDNINGEN` i `grannar.ts` har en rad per handling, och en ny handling utan rad fälls av typkontrollen.
- **Grannen** är närmaste klipp som finns i urvalet, så hål hoppas över. Har förvalet ingen rörelse att visa men en variant på en annan väg har det, spelas den vägen, så att kartan och grannarna svarar lika (`attSpela`). Har ingen väg en rörelse hoppas rutan över. Grannen spelas på vägen som möter det valda, annars på sin första. Har dealern klipp på rutan gäller bara hennes vägar, så en ruta som hon har valt bort hoppas över fast listan har fler. *Dra kort* och vägen hem är bara grannar till ett klipp som börjar eller slutar mitt i samma kort. En delning från en annan hand än den närmast före är aldrig en granne: den är ett alternativ till den vanliga, och har själv den vanligas grannar.
- **Filens namn** räknas ur rutan och vägen: `ge-kort.p2.h1.k3.A2.3-A2.3`. Ett klipp som är flyttat till ett annat kort behåller sin egen fil och sitt spår, medan korten på bordet följer det nya målet. `klippfil` i `leden.ts` svarar för alla: *Spela*, grannarna, *Justera* och *Korten* i steg 4. Avtryck och nycklar når aldrig sidan.
- **Möts två klipp inte** delas följden i `delaDarDeInteMots`, med samma regel som dockspelaren, som annars kastar.
- **Korten är sidans.** Valörerna är påhittade och lika varje gång, ur `spelplan.ts`, och dealerns andra kort är dolt tills det vänds.
- **Inget 3D hämtas före första trycket,** och ett fel stannar i rutan. Kartan läser aldrig om det gick att spela. En rörelse får ta 15 sekunder och 3D-koden 30, sedan säger rutan vad som inte gick.
- **Bilden och raden hör till klippet man tryckte på.** Väljer man något annat döljs de, men ytan är kvar i sidan, så att scenen inte byggs om.
- **Justera finns bara på ett klipp som är en rörelse.** En film får en mening i stället, och ett hål eller ett bortvalt klipp får inget. Läget står i stället för resten av klippkortet, så att bara en 3D-scen finns. En annan ruta stänger det, men inte ett filter.
- **Inget i läget sparas.** Dragen finns i webbläsarens minne tills man trycker på *Klar*. Läget hämtar bara filer: `<filens namn>.spar` och `figur.glb`, på samma ställe som dockans andra filer. Bara rörelserna i `DOCKSPAR` går att öppna. På de andra säger knappen *Kommer*.
- **Skärmen visar det som blev,** i ord under bilden, aldrig bara det som begärdes: *Handen flyttades 10,1 av 14,7 cm*. *Armen når inte längre* står bara när armen är sträckt. Tar filten eller något annat emot står *Något tar emot*.
- **Ett låst handtag säger varför,** med en knapp till närmaste tid där det är fritt. Ett klipp under omkring en halv sekund är låst hela vägen, och då säger läget att det är för kort.
- **Under 768 px** finns bara *Spela*, *Jämför med förut* och *Klar*. Det styrs i klasserna, inte i koden.
- **Klickprovet av läget läser** `data-justera`, som är lägets slag, och `data-handtag`: `R`, `L` eller `blick`.
- **En ny knapp i klippkortet** får sin plats i `hogerruta.ts`, med ett prov: högst en är fylld. Har kortet ett nytt klipp är det *Godkänn*, annars *Spela*. Ett hål har *Beställ* när dealern är en docka, och annars ingen. *Gör klar* finns när ett klipp inte är färdigt för dockan: fylld bara när inget går att spela, och aldrig före *Godkänn*. Direktivet står sist bredvid, också på ett hål, men inte i *Justera*. Dockan har en *Spela* för hela kortet. För en filmdealer har varje klipp sin egen, före *Godkänn*, så att man ser just det klippet innan man säger ja. Under *Mer* ligger *Justera*, *Tagningen*, *Underkänn* och *Gör om* för ett filmklipp som redan är godkänt, *Andra vägar*, *Mer om filen*, och sist *Flytta till …*. Regeln säger också vilket av dockans klipp *Spela* gäller: det nya som har en egen fil, annars kortets första. Har kortet flera klipp står namnet på dockans knapp, och på en films knapp för den som lyssnar.
- **En films fel syns alltid.** Den spelas färdig från början till slut, annars säger rutan varför: filmen saknas, går inte att visa, kom inte fram eller stannade. Kortet på bordet kommer ur rutan på kartan, aldrig ur filmen. Filmens ruta är 16:9 så att hela filmen syns, och dockans är 4:3.
- **Ett ogranskat klipp syns bara här.** Filmens väg läses av `lasDealernsKartfilmer`, som bara `page.tsx` i steg 3 ropar på. Steg 4 läser samma karta utan den, och en scen och en spelare får bara godkända klipp.
- **Gör om** finns på ett filmklipp som är gjort ur en tagning, och leder till strecken på tagningens sida, `#strecken`. En mening under klippen säger vad man gör där. Inget händer med klippet: nya streck ger nya klipp, och det gamla ligger kvar.
- **Kartan lovar bara det som spelas.** Har filmdealern inga klipp i steg 4 säger kortet att klippen inte går att spela i Grå studio än, läget heter *Förval* utan *spelas*, och knappen *Öppna Grå studio* finns inte. `page.tsx` läser svaret ur `lasFilmdealrarnasKlipp`, samma läsning som steg 4 använder. Klipp ur en tagning når steg 4 först genom en godkänd version av filmdealern.
- **Klickprovet av filmen läser** `data-scen`, `data-spelning`, `data-filmfel` och `data-varv`.
- **Vägarna heter som i steg 4,** med `vagtext`, aldrig som en kod. Dealerns egna vägar står överst, och bara när det finns något att välja. De hon inte har klipp till ligger under *Mer*.
- **Direktivet hör till kortet, inte till klippet.** Ett hål har inget klipp, så servern ger rutan ett fast kort: första raden som tagningsplanen räknar med, annars listans. Därför står samma text i *Tagningsplanen*. Ankarna kommer alltid från servern.
- **Det skrivna försvinner aldrig från rutan.** Fyller ett klipp hålet och börjar på ett annat ställe står texten under, som *Skrivet på rutan*. Har listan ingen rad alls för en handling säger inget var handen börjar, så där finns inget fält, och rutan säger att det inte går än. Med dagens lista har varje ruta ett kort, också *Försäkring* och *Marker*.
- **Ingen Spara-knapp.** En text sparas när fältet lämnas eller försvinner, ett val direkt, och *Ångra* tar tillbaka det senaste. Det styr inget som spelas förrän nästa *Lägg ut*, och det står i rutan.
- **Hur ofta och det under *Fler val* finns bara på en variant.** Tom text och stämning är kortets. Utan eget värde är *Hur ofta* *Ibland*. Blir varianten förval tas dess egen text, stämning och *Får styras* bort, för annars vinner de osynligt över kortets. Blir den variant igen i samma flik kommer fälten tillbaka.
- **Stämningarna** är spelets, ur `kontrakt/onskan`, och deras ord står bara i `texter/stamningar.ts`. En sparad stämning som spelet inte har visas som den är.
- **En ny del i klippkortet** är en egen fil och en rad i `hogerruta.tsx`. Orden står i `texter/kartan.ts`.
- **Ett klipp flyttas till ett annat kort** på två sätt som skickar samma begäran, `flytt` i *Klippvalen*: dra det i handtaget på klippets rad, eller välj kortet i *Flytta till …* under *Mer*. Ett tryck på handtaget, eller Enter, öppnar listan och flyttar fokus dit, varje gång, också för klippet som redan är valt. Stängs *Mer* för hand stängs listan, och kartan slutar lysa. Regeln står i `flyttlistan` och `merOppnas` i `hogerruta.ts`. Bara ett klipp som går att välja har handtag.
- **Var klippet passar räknar servern,** i `flyttmal`, med `passar` och `kortkravet` ur [rörelsescheman](../../innehall/rorelsescheman/LAS-MIG.md). Sidan har ingen egen regel. Kortet är rutans handling och mål med klippets egna ankare. Regeln kräver samma mål, så en dockas rörelse passar bara på en ruta med samma plats, hand och kort och en annan handling, och ett filmklipp bara på sin egen ruta. Då säger listan det i ord. `flyttmal` prövar därför bara rutorna med klippets mål, och provet i `prov/flytt.test.ts` jämför det med regeln för varje par.
- **Korten som passar lyser,** och de andra dämpas, medan klippet är lyft eller listan är öppen. Raden som följer med längst ned säger hur många som passar, och läses upp. Kort som passar men inte syns på kartan just nu, för att ett filter, nivån, handen eller stadiet döljer dem, står i raden och går att släppa på där. Listan har dem alltid, med *Syns inte på kartan nu*.
- **Ett släpp där klippet inte passar ändrar inget,** och raden under klippet säger varför, med kortets namn. Ett släpp utanför kartan och Escape gör ingenting, och inget skickas. `skapaDrag` svarar en enda gång per lyft.
- **Har kortet redan ett förval blir klippet variant,** annars förval. Det står före trycket, i raden och i listan. Förvalet som skärmen visade följer med som `visatForval`, så ett nyare förval skrivs aldrig över.
- **Efter flytten** följer kartan klippet till sitt nya kort, också till ett annat stadium, en annan hand och ut ur *Det som krävs*. Raden säger att klippet ligger där nu, fokus står på klippet, och *Ångra* lägger tillbaka allt i en begäran eller inget.
- **Handtaget fångar pekaren** med webbläsarens egna pekhändelser. Bara handtaget tar emot draget, så sidan går att rulla med fingret på resten av raden. Nära överkanten, och strax ovanför raden som följer med, rullar sidan.
- **I en hel hand spelas ett flyttat klipp bara där handen står på klippets början.** Listan och raden som följer med säger det (`spelasNar`). Se *Spela en hel hand* längre ned.
- **Klickprovet av flytten läser** `data-handtag` på klippets rad, `data-passar` på rutan (`ja` eller `nej`), `data-lyftrad`, `data-slapp` och `data-flyttmal`, som båda är rutans id.
- **En egen docka** väljs överst som de andra. `page.tsx` läser dem för sig med `lasDockor`: `lasKartdealrar` är också steg 4:s, och där går en egen docka inte att välja än. Hon har samma lista som Scouts docka, med sina egna rörelser över. Varje klipp spelas ur filen som är gjord för hennes senaste version, genom `/api/fil/[id]`, och hon står i sin egen vila. Utan docka eller utan färdiga rörelser säger sidan det, med en länk till steg 2. *Justera* finns inte för henne.

## Beställ ett klipp

På ett hål i kartan står *Beställ*, och på ett klipp som inte är färdigt för dockan står *Gör klar*. Båda öppnar samma ruta, `bestall.tsx`, ifylld med dealern, kortet och kortets direktiv. Rutan frågar servern vad som går att göra just nu och visar bara de sätten. De andra står under *Går inte här* med sitt skäl. Ger inget något säger rutan att rörelsen saknas.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/bestallningar/plan`, med `Planfraga` | `innehall.skriva` | Svarar med sätten som ger något för kortet hos dealern, och de andra med sitt skäl. Skriver inget |
| `POST /api/bestallningar`, med `Bestallfraga` | `innehall.skriva` | Beställer klippet med ett av planens sätt. Två tryck med samma `nyckel` ger en beställning och ett jobb |

| Svar | När |
|---|---|
| 200 `Plansvar` | Planen. `gors` är sant medan ett annat klipp görs för dockan |
| 200 `bestalld`, med `nummer` och `jobb.id` | Beställningen finns, och jobbet gör rörelsen färdig. Samma nyckel igen ger samma svar medan jobbet pågår |
| 200 `klar` | Rörelsen var redan färdig. Inget köades |
| 409 `pagar_redan`, `avbryts` | Ett annat jobb gör rörelser för dockans version. Inget av beställningen är sparat, så samma ruta går att skicka igen efteråt |
| 409 `inaktuell` | Det som rutan visade gäller inte längre: en annan version av dockan, en annan källa, eller så har kortet redan en rörelse. Också för en nyckel vars jobb är slut utan att rörelsen blev färdig: en beställning får aldrig ett andra jobb |
| 409 `annan_bestallning` | Nyckeln hör till en annan beställning, eller ett annat konto |
| 404 `saknas` | Dealern finns inte, är ingen docka, är tagen ur bruk, kortet finns inte i spelet, eller så ligger rörelsen inte på kortet hos henne. Alltid samma svar |
| 403 `nekad`, 409 `samtycke_saknas`, `person_raderas` | Dockan visar en person, och grinden är stängd eller personens ja saknas |
| 503 `lagring` | Filen gick inte att spara |
| 422 `ogiltigt`, 400 `felformad` | Ett fält har fel form, saknas eller är okänt |

- **Sätten** är `gor-klar` och `rakna-fram`, och kommer ur `vagarna` i [rörelserna](../../innehall/rorelser/LAS-MIG.md). **Ett nytt sätt** är en rad i `Bestallsatt` i `bestallningsrutter.ts`, en i `SATTEN` i `bestall-klipp.ts` och `bestallning.ts`, och ord i `texter/bestall.ts`. Typkontrollen fäller ordet som saknas. Rutan ritar listan som den är.
- **Servern litar aldrig på skärmens plan.** Den läser kortets läge igen under låsen: personens först, sedan dealerns, som när alla rörelser görs klara i steg 2. Grinden och personens ja prövas där.
- **En rörelse som räknas fram** sparas i tre steg. Först filens rad, med personens märke, i en egen kort transaktion. Sedan filen i det privata lagret, utanför varje transaktion. Sist beställningen, rörelsen och jobbet tillsammans. Ett avbrott mellan stegen går att köra om med samma nyckel. Blir en annan flik först får den andra `pagar_redan`, och av den finns bara filens rad kvar.
- **Nyckeln** skapas vid första trycket och ligger i flikens minne tills servern har svarat ja eller nej, också om svaret tappas eller sidan laddas om. Där står bara nyckeln, sättet och id:n. Får en nyckel som fliken mindes svaret `inaktuell` skickas samma tryck en gång till med en ny: beställningen kan ha gått fram och sedan inte gått att göra.
- **Kortet ska finnas i spelet.** `lasKortlage` prövar det med `tasEmot` i `underlag.ts`, samma regel som valen och direktiven. Ett klipp som är tillbakadraget eller raderat hos dealern räknas inte som kortets rörelse: kortet är då ett hål igen.
- **Direktivet skickas aldrig av skärmen.** Servern läser det ur kortet och sparar det bara som beställningens notering, högst 500 tecken. Receptet och jobbet bär id:n, tal och koder. Receptet har rörelsens id, så kartan hittar jobbet till ett klipp. Rutan visar det som står på kortet just nu, det som skrivs före det sparade, och det som just skrevs sparas klart innan beställningen skickas. Går texten inte att spara beställs inget.
- **Ett jobb för hela listan** gör aldrig dealerns egna klipp. Kartan visar det bara vid listans rörelser, och ett eget klipp behåller jobbet från sin senaste beställning.
- **Ett hål utan rörelse startar aldrig något,** inte heller när rutten anropas direkt. Scouts docka får aldrig nya rörelser: hennes ligger som färdiga filer, och rutan säger det i ord utan att fråga servern.
- **Köpt film** står i rutan som *Kommer senare*, utan pris och utan knapp. Ingen kod här når en leverantör.
- **Ett klipp som inte är färdigt** bär `ofardig` i `Klipprad`, med jobbet som gör det. Raden visar förloppet, *Avbryt* och *Försök igen* med `Jobbrad`. Ett eget klipp går då varken att granska, välja eller flytta, och `PUT /api/klippval` nekar det för en egen docka. När jobbet är klart står klippet som nytt.
- **Rutan går med bara tangentbordet.** Den lämnar tillbaka fokus till knappen som öppnade den. Är knappen borta när sidan har lästs om får kortet fokus.
- **Klickprovet läser** `data-bestall-knapp`, `data-bestall` (rutans läge), `data-skal`, `data-stangd`, `data-ofardig` och `data-gor-klar`.

## Tagningsplanen

`/3-rorelser/tagningsplan` säger vilka tagningar en filmdealer behöver, vad dealern gör i dem med kortens direktiv, hur många sekunder det blir och vad det skulle kosta. Länken dit står i kortet *Studion* på första sidan.

**Inget går att köpa här.** Sidan har ingen knapp, inget fält och ingen rutt, och når varken köpen eller en leverantör. `prov/tagningsplansidan.test.ts` fäller den annars.

| Fil | Innehåll |
|---|---|
| `tagningsplanen.ts` | `lasUnderlaget` läser dealrarna, klippen och direktiven. `planenFor` räknar hela svaret, utan databas |
| `filmpris.ts` | Priset per sekund film, och dagen då det lästes |
| `app/(studion)/3-rorelser/tagningsplan/page.tsx` | Ritar svaret på servern. Räknar inget |
| `texter/tagningsplan.ts` | Orden. Vad dealern gör heter detsamma som i steg 4 |

- **Dealern väljs med en länk,** `?dealer=<id>`. Utan den visas *En ny dealer*, där inget är filmat.
- **Alla direktiv syns.** En rörelse som ligger inne i en annan filmas inte för sig. Har den ett direktiv står den under *Ingår i andra rörelser*.
- **Två rader heter aldrig lika.** Början och slutet av en rörelse skiljs av `del`. Gör två rader i planen samma sak på var sin väg, som de två vilorna och vägen till skon från var och en, bär raden `mellan`, och vägen står efter namnet med `vagtext`. Vilka rader som hamnar i samma tagning ändras med listan, så namnet får aldrig hänga på det.
- **Två lägen utan tagningar:** *Alla tagningar är filmade* när korten som räknas fram är kvar, och *Allt är klart* först när de också finns.
- **Ett okänt pris heter *Okänt*,** aldrig 0. Går en uppgift inte att planera är hela summan okänd.
- **Räkningen** står i [filmklipp](../../innehall/filmklipp/LAS-MIG.md): vad som behövs, hur det läggs i tagningar och priset.
- **Bilder och omtagningar är inte med i priset,** och sidan säger det.

## Ladda upp en tagning

`/3-rorelser/tagning` tar emot en film till en filmdealer och visar den: längd, takt, storlek, filmen och en remsa med bilder ur den. På remsan står ett streck där filmen delas, och strecken går att flytta. Under remsan görs varje del till ett eget klipp, och under *Mer* raderas tagningen. Länken till sidan står överst i steg 3.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/tagningar`, med `Tagningsfraga` | `innehall.skriva` | Köar jobbet `las-tagning` för en film som redan är uppe. Svarar med `jobb`, eller `tagning` när filmen redan är läst. Samma fråga igen ger samma svar |
| `PUT /api/tagningar/[id]/snitt`, med `Snittfraga` | `innehall.skriva` | Sparar strecken som en ny version, eller lägger ut dem ur följden när tagningen saknar snitt. Samma fråga igen ger samma svar. Hann någon före blir det 409 `inaktuell` |
| `POST /api/tagningar/[id]/klipp`, med `Klippfraga` | `innehall.skriva` | Köar jobbet `kapa-tagning` för strecken som står på skärmen, och svarar med `jobb`. Är allt redan gjort svarar den `klart` och köar inget. Samma fråga igen ger samma jobb. 409 `inaktuell` när någon har sparat nya streck, 409 `pagar_redan` när klippen görs ur äldre, och 422 `ogiltig_data` när filmen inte går att göra klipp av |
| `POST /api/tagningar/[id]/radera`, med `{ dealer }` | `innehall.skriva` | Tar bort tagningen. 409 `anvands` bär klippen som är gjorda ur den. Samma fråga igen ger samma svar |

| Fil i `app/(studion)/3-rorelser/tagning/` | Innehåll |
|---|---|
| `page.tsx` | Väljer på servern vad som visas: dealern, förloppet, tagningen eller uppladdningen |
| `ladda-upp.tsx`, `inlasning.ts` | Frågorna och uppladdningen. `inlasning.ts` prövar filmen före uppladdningen och frågar rutten, utan React |
| `foljden-val.tsx`, `foljden.ts` | Vad dealern gör, i ordning. `foljden.ts` räknar vad som går att välja, utan React |
| `forloppet.tsx` | Jobbet medan filmen läses, *Försök igen* när läsningen inte gick, och vad filmen ska uppfylla när den inte duger |
| `oppnad.tsx` | Tagningen: uppgifterna, filmen, remsan, hur filmen är delad och *Mer* |
| `snitt.tsx` | Remsan med strecken: välj, flytta, spara och ångra. Utan snitt: följden och *Lägg ut strecken*. Remsan rullar i sin egen ram, också med piltangenterna |
| `klippen.tsx`, `klippsvar.ts` | *Gör klippen*, förloppet och en rad per del. `klippsvar.ts` är frågan till servern och vad ett nej betyder, utan React. Se *Gör klippen* |
| `stegknapp.tsx` | Knappen som väntar utan att tappa fokus, för strecken och klippen |
| `rutorna.ts` | Bilden för en ruta och hoppet vid ett streck, utan React |
| `skarv.tsx` | *Spela skarven*: en sekund före strecket och en efter, med två filmer i varandra |
| `radera.tsx` | *Mer* med *Radera tagningen*, frågan, och klippen som hindrar den |
| `strecksvar.ts` | De två frågorna till servern och vad ett nej betyder, utan React |
| `fokus.tsx` | Fokus efter ett sidbyte, och raden om att tagningen är raderad |

- **Adressen bär allt:** `?dealer=<id>`, och `jobb` eller `tagning`. Sidan går att ladda om medan filmen läses. Bara id:n, aldrig ett namn.
- **En film som inte blev läst står kvar hos dealern,** också utan `jobb` i adressen: avbruten, eller fel av något annat än filmen. *Försök igen* läser samma fil med samma svar. En ny uppladdning är en annan fil, och så länge en film är oläst går dealern inte att knyta till en person. Gäller en dealer utan person.
- **En dealer som är en verklig person** får ett besked i stället för uppladdningen när grinden är stängd eller personens ja saknas.
- **Följden är frivillig.** Utan den, eller när rörelserna inte går ihop, sparas tagningen utan snitt och sidan säger det.
- **Två filmer i följden heter aldrig lika.** *Marker* och *Försäkring* säger riktningen: *Betalar ut* till platsen eller *Tar in* från den. Orden står i `texter/film.ts`, och ett eget klipp i steg 4, som inte säger någon riktning, heter som förut.
- **Webbläsarens prov är en hjälp.** Jobbet i [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md) prövar filmen igen, och är det som gäller.

### Flytta strecken

- **Filmen ändras aldrig.** Det som sparas är en ny lista med tider, och den gamla finns kvar. Reglerna för hur långt ett streck får gå står i [filmklipp](../../innehall/filmklipp/LAS-MIG.md#så-flyttas-ett-streck).
- **Räkna alltid med `strecken()` ur de sparade kanterna,** aldrig ur det som står på skärmen. Annars växer en avrundning för varje steg. Flytten är osparad tills *Spara strecken*, och raden ovanför knappen säger det. Lämnas sidan innan dess frågar webbläsaren först.
- **Strecket flyttas en ruta eller en sekund i taget.** Ett steg som är längre än strecket får gå stannar vid gränsen.
- **Följden går inte att ändra när strecken är utlagda,** och det står vid knappen. Blev den fel raderas tagningen och filmen laddas upp igen.
- **Hoppet säger hur olika rutan före och rutan efter strecket är.** Grönt betyder att bilderna är lika, inte att strecket står rätt: det avgör ögat, med *Spela skarven*. Det första och det sista strecket har inget hopp, för där börjar och slutar filmen.
- **De två bilderna i ett hopp har alltid samma källa.** Är båda sparade som stillbilder används de, annars läses båda ur filmen. Blandas de mäter talet komprimeringen.
- **Går en ruta inte att läsa säkert står det *Inte mätt*,** aldrig ett gissat tal. Webbläsaren säger vid vilken tid bilden hör hemma, och `rutorna.ts` prövar det mot filmens första, sista och mittersta ruta. En film med ojämn takt, eller ett rutantal som är fel med en, blir därför *Inte mätt*. Strecken går att flytta ändå.
- **Kommer filmen inte fram är det ett tillfälligt fel.** Hämtningen görs om en gång av sig själv, och sedan vid nästa flytt eller nästa tryck på *Spela skarven*. Ett nytt tryck avbryter det förra men aldrig mätningen av filmen. Bara en film som är framme och ändå inte går att mäta får sitt nej för gott.
- **Remsan visar jämnt fördelade bilder,** och rutorna intill ett streck på själva strecket. Det valda strecket rullas fram av sig självt, och bara remsan rullar.
- **Knappar som inte går att använda just nu har `aria-disabled`,** inte `disabled`. Annars tappar knappen fokus mitt i en rad tryck.

### Gör klippen

- **Klippen görs ur de sparade strecken.** Är något streck osparat är knappen låst och en mening säger *Spara strecken först*. Frågan bär versionen som står på skärmen, så att ingen gör klipp ur streck som någon annan har flyttat.
- **En film som inte går att göra klipp av har ingen knapp,** bara en mening om varför: den är inte filmad mot grönt, har fel form, visar riktiga kort eller saknar streck. Regeln är `kaphinder` i [filmklipp](../../innehall/filmklipp/LAS-MIG.md), och jobbet prövar den igen. Kraven står också vid uppladdningen, och svaret att kort syns säger direkt att filmen inte går att göra klipp av.
- **Sidan och rutten räknar lika,** med `lasKapning` i `tagningen.ts`. Klart är det bara när det senaste jobbet för samma streck lyckades med räknesättet som gäller nu, alla klipp som det räknade finns kvar och ingen del går att få bättre: ingen väntar på rörelsen till sitt kort, och inget klipp saknar sin fil. Annars går det att trycka en gång till. Efter ett jobb som misslyckades står aldrig att klippen är klara.
- **Ett tryck syns alltid.** Blev inget nytt gjort står det *Inget nytt blev gjort den här gången.* När alla klipp är gjorda finns ingen knapp: då står det att de är gjorda, och att man flyttar ett streck och sparar för att göra nya.
- **En del utan klipp säger varför.** Skälen kommer ur jobbets sista framsteg, och orden står i `texter/tagning.ts`. Ett nytt skäl utan ord är ett typfel.
- **Allt utom svaret på ett tryck kommer från servern,** så det står kvar efter en omladdning och syns också i en annan flik. När jobbet slutar läses sidan om. Räknaren, som *1 av 4*, kommer med dealerworkerns livstecken var 30:e sekund. Går arbetet fortare syns bara *Klippen görs*. Därför säger en mening från början att filmen läses först och att klippen räknas sedan.
- **Ingen mening lovar att klippet syns hos spelarna.** Ett nytt klipp väntar på ett ja på kartan, och *Visa på kartan* leder dit. En mening säger att rutan ser tom ut tills ett klipp är godkänt och valt.

### Radera en tagning

- **Filmen, dockans film, bilderna ur den och strecken försvinner,** och det går inte att ångra.
- **Den går inte att radera så länge ett klipp är gjort ur den,** också ett som är tillbakadraget. Då finns inget ja att trycka på, och rutan säger vilka klipp det är. Kom klippet till efter att sidan ritades säger servern nej, och rutan byts mot samma lista.
- **Ett tappat svar frågas om en gång.** Tappas det också säger sidan att ingen vet, och ett nytt tryck är ofarligt.
- **Klickprovet läser** `data-remsan`, `data-ruta`, `data-snitt`, `data-hopp` (`gront`, `gult` eller `rott`) och `data-skarv`.

## Steg 4, Grå studio

Bordet i 3D med vald bakgrund, bord, sko och slask. Dealern är dockan, som delar en hel hand eller det kort man trycker på, eller egna filmklipp. Valen står i adressen, så en skickad länk ger samma scen. Överst får scenen ett namn och sparas, se *Spara scenen*.

`?dealer=docka&bakgrund=venedig&bord=vinrod&sko=klar&slask=klar`

- **Bara id:n och korta koder**, aldrig ett namn. En egen färg är `farg-` och sex tecken: `farg-1a7f4b`. `dealer` är `docka`, `film` eller en filmdealers id.
- **Ett värde som inte går att använda** ger förvalet, det första i listan, och samma rad vad felet än är. Ett rum utan bild räknas dit, och en filmdealer som inte går att välja längre.
- **`utbud.ts` läses bara av servern.** Listan över rummen bär källa, licens och filnamn. En fil i webbläsaren tar bara typerna därifrån, och `prov/utbud.test.ts` fäller den annars.
- **Stegens egna länkar bär inga val.** Fliken minns de senaste, i `minnet.ts`, och de gäller bara när adressen inte har något val.
- **Ett nytt val** är en ny fråga i `sidor.ts`, `Scenval` och `VALEN` i `valen.ts` och en lista i `utbud.ts`.

Varje plats på sidan är en egen fil i `app/(studion)/4-gra-studio/`, så att två leveranser inte skriver i samma:

| Fil | Plats |
|---|---|
| `gra-studio.tsx` | Håller valen, skriver adressen och sätter ihop platserna. På en smal skärm följer scenen med överst, med *Spela en hel hand* direkt under, och det andra i dess spalt står efter valen |
| `minnet.ts`, `scenminnet.ts` | De senaste valen i fliken, och vilken sparad scen de hör till |
| `spara.tsx`, `krock.tsx` | Raden överst: namnet, *Spara*, *Ångra* och *Dina scener*. Krocken visas under den |
| `sparforsok.ts`, `utkast.ts` | Försöket att spara, och regeln för krocken. Utan React |
| `delarna.ts` | Scenens delar ur valen, och scenen som den öppnas. Steg 5 använder samma. Utan React |
| `scen.tsx` | Scenen. 3D-koden hämtas först när sidan visas, och scenen stängs när sidan lämnas. *Dator*, *Telefon* och *Enkel* startar om den och följer inte med i länken |
| `valj.tsx`, `lagg-till.tsx` | Dealer, bakgrund och bord, under *Fler val* sko och slask, och under *Lägg till* en egen färg. En egen bild kommer med sin uppladdning i etapp 6 |
| `kopiera.tsx`, `kopiera.ts` | *Kopiera länken*. Saknas urklippet eller säger det nej visas länken i ett fält. Det prövas i `kopiera.ts`, utan webbläsare |
| `prova-film.tsx` | Rutan för egna filmklipp, under valet *Film*. Stängs den släpps filmerna och bordet töms |
| `korten.tsx`, `vagval.tsx` | *Korten*, under *Visa mer*: hand 1 eller 2, rutnätet, rutans vägar som knappar, och raden om vad som hände. Dealerns egna vägar står först och listans andra under *Andra vägar*. En väg där allt är bortvalt syns men går inte att trycka på: regeln är `vagknappar` i `kortval.ts` |
| `tackning.tsx` | *Det som saknas*, under *Visa mer* |
| `kortval.ts`, `saknas.ts` | Ren kod: rutorna som går att trycka på med vägarnas namn, och det som saknas i grupper |
| `dockan.ts`, `dockhallaren.ts` | Dockan vid bordet som redan visas. En docka för hela sidan, för korten och för handen, med läget och varvet |
| `spela.tsx` | *Spela en hel hand* med raden om läget, och *Handen* under *Visa mer*: vilken hand, *Stega*, *Halv fart* och *Ljud* |
| `rundan.tsx` | *Rundan*, under *Visa mer*: vad dealern gjorde led för led, ledets klipp med de tre valen, och hur det gick på varje plats. De sex nyaste leden visas, och raden man läser är kvar när nyare kommer |
| `ledklipp.ts` | Ren kod: dealerns klipp på ledets kort, och vilka rörelser handen går utan, räknat för varje kort och fil (`bortvalda`, `handensBort`) |
| `handen.ts`, `ljud.ts` | Handen utan React: hämtar ett steg i taget, väljer, spelar och vaktar. Och ljudet av ett kort |
| `filmhanden.ts` | Det som handen behöver av en filmdealer, utan React: raderna att välja ur, filmen och kortets spår, och dealern i scenen |
| `handrader.ts`, `handtyper.ts` | Raderna som valet av rörelser läser, räknade på servern. `dealernsHandrader` lägger ett flyttat klipp på kortet där det ligger nu. Och typerna som delarna har gemensamt |
| `prova-docka.tsx`, `prova-bord.tsx` | Rutorna för en egen docka, under valet *Docka*, och ett eget bord, under *Bord*: vad beskedet säger. Läget kommer utifrån |
| `filruta.tsx` | Det som rutorna har gemensamt: knapparna, fokus och ytan som läses upp |
| `egen-fil.ts` | En egen fil utan React: storleken, tiden, avbrott, ett nytt val och en ny scen |
| `filprovet.ts`, `arbetaren.ts`, `bordsarbetaren.ts` | Provet i en webbarbetare, en för dockan och en för bordet. Den första filen startar dem, håller tiden och stoppar dem |
| `egen-docka.ts`, `eget-bord.ts` | Hur dockan och bordet ställs i scenen, och svaret |
| `takt.ts` | Bilder per sekund som scenen ritar, mätt medan något rör sig. På *Enkel* ritar scenen högst 30, och `GLESAST` här ska vara samma tal som i `visning/scen3d/index.ts` |

Under *Dealer* väljer man *Docka* eller *Film*. Dockan kommer fram vid första trycket på *Spela en hel hand* eller ett kort, och raden där säger om något som en runda kräver saknas. Ett nytt slag är en rad i `dealerslag.ts` och ett namn i `texter/gra-studio.ts`. Under *Film* står listan *Filmdealer* när minst en är skapad i steg 1. Den läses med `lasFilmdealrar` i [dockor](../../innehall/dockor/LAS-MIG.md), den nyaste först, och valet utan dealer ligger överst. Har dealern klipp delar hon en hel hand med dem. `scen.tsx` ger scenen till sidan genom `vidScen` när den är klar, och null när den stängs. På ytan som ritar säger `data-scen` om scenen är `laddar`, `klar` eller `fel`, och `data-bakgrund` vilken bakgrund som syns just nu. Klickprovet läser dem.

### Prova egen docka

Utvecklaren väljer en 3D-fil på sin dator och ser dockan vid bordet med ett av fem besked. Filen läses bara i fliken: ingen rutt, inget lager och ingen databas.

| Besked | När | Vid bordet |
|---|---|---|
| *Klar att dela kort* | Samma ja som i steg 2 | Delar den valda handen direkt. Passar rörelserna inte står dockan stilla, och raden säger att de görs klara i steg 2 |
| *Handprofil saknas* | Händerna känns inte igen | Står stilla, också när filen har egna rörelser |
| *Kan röra sig, men inte dela kort* | Något saknas, men filen har egna rörelser | Spelar dem |
| *Kan bara stå här* | Något saknas, och filen har inga rörelser | Står stilla |
| *Filen går inte att öppna* | Trasig, över 96 MB, för långsam eller med en annan adress i sig | Den förra dealern står kvar |

- **Beskedet** kommer ur `provaEgenDocka` i [dockor](../../innehall/dockor/LAS-MIG.md), som bygger på serverns egen kontroll. Samma fil får därför samma svar här som av kontrollen i steg 2. Två nej kommer först när dealerworkern gör dockan färdig. Orden står i `egenDocka` i `texter/gra-studio.ts`.
- **Filen räknas bara i arbetaren,** aldrig på sidan. Delar dockan ber arbetaren om vilan och prövar rörelserna mot den. Allt ryms i samma 20 sekunder, och *Avbryt* eller ett nytt val stänger arbetaren mitt i räkningen.
- **Kan den egna dockan inte dela** är *Spela en hel hand* och *Korten* avstängda, med en mening om varför.
- **Inget sparas.** Filen står inte i adressen, i flikens minne eller i en sparad scen. *Film*, *Ta bort* och en lämnad sida släpper den. En ny nivå ställer fram samma docka igen, utan att börja handen.
- **Filnamnet** kan bära ett personnamn. Det visas bara i rutan, aldrig i ett fel, en adress eller konsolen.
- **Klickprovet läser** `data-egen` (beskedet, tomt utan svar), `data-framme` (`egen` eller `vanlig`) och `data-laser`. De skrivs i samma rendering.
- **Varje besked** ritas utan webbläsare i `4-gra-studio/prov/prova-docka.test.ts`, med `rita` ur `prov/rita.ts`.

### Prova eget bord

Under *Bord* väljer utvecklaren en 3D-fil för bordet och ser korten delas på det. Samma regler som för dockan: filen läses bara i fliken, högst 96 MB, inget sparas, och det förra bordet står kvar tills det nya är framme.

| Besked | När | I scenen |
|---|---|---|
| *Korten ligger rätt på bordet* | Ytan finns under alla kort, ringar, skon och slasken, på höjden 0 | Bordet ligger som i filen |
| *Korten hamnar fel på bordet* | Fel storlek, ställe eller höjd, för litet eller ojämnt. Varje skäl har måttet ur filen | Bordet visas ändå, flyttat så att det syns |
| *Filen går inte att öppna* | Som för dockan | Det förra bordet står kvar |

- **Filen prövas och mäts bara i arbetaren,** `bordsarbetaren.ts`, aldrig på sidan. `provaEgenDocka` säger om den går att öppna, och bara dess nej används: det som en docka saknar betyder inget för ett bord. Sedan mäter `matBord` ur [scenen](../../visning/scen3d/LAS-MIG.md#det-egna-bordet). Allt ryms i samma 20 sekunder, och *Avbryt* eller ett nytt val stänger arbetaren mitt i mätningen.
- **Korten ligger alltid på samma platser,** och handen räknas av servern som förut. Det är bordet som flyttas i bilden, aldrig korten.
- **Inget sparas.** Filen står inte i adressen, i flikens minne eller i en sparad scen. *Ta bort bordet* och en lämnad sida släpper den. En ny nivå ställer fram samma bord igen, utan att mäta om det.
- **Skälen** kommer ur `provaBordsmatt` i [bordet](../../innehall/bord/LAS-MIG.md), och orden står i `egetBord` och `bordsbristen` i `texter/gra-studio.ts`.
- **Klickprovet läser** `data-eget-bord` (beskedet, tomt utan svar), `data-bordet` (`eget` eller `vanligt`) och `data-laser`.
- **En egen sko eller slask** går inte att prova än.

### Klicka ett kort

Rutnätet är kartans från steg 3, med samma tangenter. Bara läsning: ingen rutt, och inget sparas.

- **Ett tryck blir en rörelse så här:** `forvaldVag` väljer den hela given, från skon till skon, annars rutans första väg. `leden.ts` i steg 3 tar filen på klippet som vägen visar och räknar ut korten, och `dockscen.ts` hämtar och spelar den. `dockan.ts` ger den scenen som redan är öppen, så det finns bara en spelare.
- **Vägarna** står som knappar under rutnätet: *Hel giv*, *Överlapp* (från handbyte till handbyte), och för de andra var handen börjar och slutar. Ankarnas ord står i `texter/gra-studio.ts`, och ett nytt ankare behöver en rad där.
- **Inget hämtas före trycket.** Kommer en rörelse inte läggs kortet ändå, och raden säger vilken, med vägens namn när rutan har flera. Dockan tas bort vid *Film*, en ny nivå och en lämnad sida.
- **Alla fyra händerna** går att välja, och rutnätet visar en i taget. Delningen som skapar handen står under *Övrigt*, så hand 1 har ingen. Den tar kortet från handen närmast före, och delningarna från en annan hand står bredvid med den handen i namnet.
- **Det som saknas** räknas ur kartans underlag: målen i kontraktet som listan inte har ett förval för. Där står därför också en ruta vars alla klipp är bortvalda. En grupp är alltid hel, varje plats gånger varje kort, och det som en runda kräver står först. Listan säger namn, aldrig en andel. Den gäller dockan: under *Film* står i stället att det som saknas bland filmklippen inte visas än.
- **Underlaget läses bara av `page.tsx`,** på servern. Till webbläsaren går rutorna ur `kortrutor`, utan tagningar, och grupperna.
- **Klickprovet läser** `data-spelning` (läget: `tom`, `hamtar`, `spelar`, `klar` eller `fel`), `data-spelade` (filnamnen i följden) och `data-varv`, som räknas upp när följden är klar. De skrivs i samma rendering.

### Spela en hel hand

Dealern delar en av spelets tolv färdiga provhänder till slutet: dockan, eller en filmdealer med egna klipp. Dockan är densamma som i *Klicka ett kort*, i samma scen, och det senaste trycket gäller.

- **Servern avgör allt.** `POST /studio/api/provrunda` tar `{ hand, steg }` och ger läget och presentationen som en spelare hade sett dem. Sidan hämtar ett steg i taget, så det dolda kortet finns inte i webbläsaren före vändningen. Utfallet under *Rundan* är serverns, per plats och utan belopp.
- **Inga pengar.** Rutten räknar i minnet med `provhand` ur [blackjack](../../spel/blackjack/LAS-MIG.md) och sparar inget. `granser.json` stänger planboken för studion.
- **Valet av rörelser är spelets,** `valjRorelser` i blackjacks klient. Raderna räknas av `handrader.ts` på servern, och provhändernas namn går från `page.tsx` som egenskaper: `spelbord` når aldrig webbläsaren.
- **Bilden avgör aldrig något.** En rörelse som saknas eller hänger, en docka som inte kommer och en stillastående bild ger samma kort på samma plats. Kortet glider då själv eller läggs direkt, och raden under *Rundan* säger vilket.
- **Stega** stannar efter varje steg från servern. *Nästa steg* hämtar nästa, hoppar till slutet av det som spelas, och börjar handen när ingen spelas. På en hand som är slut gör den inget, men behåller fokus. *Halv fart* gäller från nästa steg.
- **Stega, Halv fart och Ljud** gäller bara i fliken. De sparas inte och följer inte med i länken.
- **Valen under Rundan är kartans,** med samma `Klippval`, och sparas på dealern. Ett nytt klipp godkänns på kartan, dit en länk går. Är dealern inte inlagd finns inga val, och en mening säger varför.
- **Ett flyttat klipp spelas på kortet där det ligger nu,** med sin egen fil, men bara när dealerns hand står där klippet börjar. Klippet behåller sina egna ankare, och handen väljer som förut en rörelse som börjar där den förra slutade. *Till skon* lagt på *Från skon* spelas därför inte: där står handen redan vid skon, och kortet det kom ifrån går utan rörelse. *Från skon* lagt på *Titta på sitt kort* spelas. Regeln `passar` prövar inte det, så skärmen säger det i ord, i listan och i raden som följer med medan man drar (`spelasNar`). Meningen står där hela draget, och raden om släppet står över korten: raden växer uppåt, så det som byter höjd under korten flyttar dem under pekaren. `dealernsHandrader` räknar dockans rader ur kartan i varje svar, och ger samma lista som förut när inget är flyttat, så att handen och scenen inte börjar om. En annan dealers rader, och handen utan inlagd dealer, är listans som förut. Ett flyttat klipp ändrar aldrig ett kort, ett utfall eller ett saldo: bara vilken rörelse som visas.
- **Dockan läser raderna när hon skapas** (`dockhallaren.ts`). En flytt som görs medan steg 4 är öppet gäller därför först när sidan öppnas igen. Valen, också *Välj bort*, gäller från nästa hand.
- **Ett bortvalt klipp räknas för sitt kort.** Filen går bort ur handen bara när inget kort spelar den: ligger samma fil som förval på ett annat kort spelas den där.
  - **Ett val gäller nästa hand.** `gra-studio.tsx` behåller filmerna och raderna som sidan öppnades med, så att omläsningen efter ett val aldrig river handen eller stänger raden. Bara valen byts.
  - **En bortvald rörelse** spelas inte av dockan, och kortet läggs ändå. Har dealern ingen annan rörelse till kortet tar handen inte heller någon av listans andra vägar dit. Ett eget klipp utan fil ersätter inte listans: den spelas tills den själv väljs bort, och raden säger det.
  - **Med en filmdealer** ändrar valen inte handen här. Den delas ur dealerns senast godkända version.
- **Ljudet** är av från start och räknas fram i webbläsaren. Det finns ingen ljudfil.
- **Med en filmdealer** är handen densamma: samma steg från servern, samma val av rörelser och samma kort. Bara `filmhanden.ts` skiljer.
  - **Klippen** är de i dealerns senaste godkända version. `page.tsx` läser dem med `lasFilmdealrarnasKlipp` ur [filmklipp](../../innehall/filmklipp/LAS-MIG.md). De går till webbläsaren bara när `FILMFILER` eller `FILVARD` finns.
  - **Filmen och kortets spår** hämtas när handen behöver dem, med samma 4 s som dockans rörelser. Kommer de inte, eller hör spåret till en annan film, läggs kortet ändå och *Rundan* säger vilket. Varje fil hämtas en gång och släpps när dealern byts, nivån ändras eller sidan lämnas.
  - **Farten** går inte att ändra: *Halv fart* gäller bara dockan.
  - **Utan klipp, eller utan vald dealer,** går knappen inte att trycka på, och en mening säger varför. Har någon filmdealer i listan klipp säger den att man ska välja en.
  - **Har bara en del av korten film** säger raden under *Filmdealer* vilka, räknat ur klippen, och en rad under knappen medan handen spelas att de andra läggs ändå.
- **Klickprovet läser** `data-hand` (läget: `tom`, `hamtar`, `spelar`, `vantar`, `klar` eller `stannade`), `data-steg` (stegen som ligger färdiga) och `data-kort` (korten på bordet). De skrivs i samma rendering.

### Egna filmklipp

Filmerna väljs från datorn och stannar i fliken: ingen uppladdning och ingen rutt.

| Fråga | Svar |
|---|---|
| Vad klippet är | I den här ordningen: uppgiftsfilen med samma namn (`klipp.mp4` och `klipp.json`, se [formatet](../../innehall/filmklipp/LAS-MIG.md)), listan över kända filmer, och kortet i filnamnet (`P4H1C1`, `P4C1`, `DC2`). Annars *Okänt klipp*, som inte lägger något kort |
| Vad som är genomskinligt | Läses alltid ur filmens första bild: en mask under bilden, eller grön bakgrund. Säger uppgiftsfilen något annat nekas filmen |
| Var filmen ligger | Uppgiftsfilen eller listan. Annars hela bilden när proportionerna är kamerans, eller full höjd i mitten, och då säger raden att platsen är gissad |
| Vilka som spelas i följd | Bara klipp som möts, enligt `iFoljd` i `innehall/filmklipp`. Resten spelas för sig, och korten ligger kvar till nästa |
| Gränser | `GRANSER` i `egna-klipp.ts`: 24 klipp, 60 MB per film och 300 MB tillsammans. Texten läser samma tal |

- **Korten är sidans, aldrig filmens.** `planera` räknar alla kort innan filmen startar. Saknas filmen, hänger den eller avbryts den, så ligger korten ändå där planen säger. Valörerna är påhittade och står i `spelplan.ts`.
- **Kortet läggs i släpprutan,** annars i klippets sista ruta. Dealerns andra kort är dolt tills det vänds.
- **Insamlade kort försvinner i klippets sista ruta.** Deras väg till slasken kommer senare.
- **Ett filnamn kan bära ett personnamn.** Det visas bara i raden, aldrig i adressen, i konsolen eller i ett fel. Ett fel är en kod i `Klippfel`, med sina ord i `texter/film.ts`.
- **Minnet:** ett utbyte, *Ta bort*, *Docka* och en stängd sida släpper filmen. Filen hålls bara av `egna-klipp.ts` och, medan den visas, av scenen.

## Spara scenen

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/scener`, med `{ id, namn, utkast }` | `innehall.skriva` | En ny scen. Webbläsaren gör id:t, och samma fråga igen ger samma scen |
| `PUT /api/scener/[scen]`, med `{ namn, utkast, revision }` | `innehall.skriva` | Sparar ändringen, om `revision` är den senaste sparningen |
| `GET /api/scener/[scen]/sparad` | `innehall.lasa` | Det sparade. Steg 4 hämtar det när adressen pekar på en scen |
| `POST /api/scener/[scen]/lage`, med `{ undanlagd }` | `innehall.skriva` | *Lägg undan* och *Ta tillbaka*. Revisionen ändras inte |

- **Svaret** bär scenen som den är sparad, utom `lage`, som svarar med läget. Ett nej bär bara en kod. Undantaget är 409 `krock`, som också bär det sparade, så att skärmen kan visa båda.
- **Nej:** 409 `krock` och `personens_namn`, 404 `saknas`, och 422 `ogiltigt` för en kropp med fel form och för en dealer som inte går att välja. Reglerna står i [scener](../../innehall/scener/LAS-MIG.md).
- **Scenen i adressen** är `scen=<id>.<revision>`, efter valen. Revisionen är sparningen som valen bygger på, så att en omladdad gammal flik får krocken och inte skriver över det nya. Val utan `scen` är en ny scen. Namnet står aldrig i adressen.
- **`scen` läses bara i webbläsaren** och står därför inte i sidans rad i `sidor.ts`.
- **Samma innehåll är aldrig en krock.** Då skrivs inget, och revisionen står still.
- **Bara utkastet ändras här.** Det som är låst eller utlagt rörs inte. Ett nytt namn på en låst scen syns bara i studion tills scenen läggs ut. Det gör steg 5.

### Dina scener

`/bibliotek/scener` har ett kort per scen, den senast sparade först: bild, namn, läge, *Öppna* och *Lägg undan*. De undanlagda ligger under. Länken dit står i menyn på varje sida, och i steg 4.

| Fil i `app/(studion)/bibliotek/scener/` | Innehåll |
|---|---|
| `page.tsx` | Läser scenerna och ritar korten på servern |
| `scenkort.ts` | Läget på kortet, vad som saknas, bilden från *Lägg ut*, valen som den ritade bilden görs ur, och länkarna. Ren kod |
| `lagg-undan.tsx`, `lagesbyte.ts` | *Lägg undan* och *Ta tillbaka*, och raden som säger vad som hände. `lagesbyte.ts` är frågan, utan React |

| Läge | När |
|---|---|
| *Ofullständig* | Går före de andra. Något i utkastet går inte att välja längre, eller *Film* är valt utan filmdealer. Kortet säger vad |
| *Utkast* | Inget bolag har scenen |
| *Utlagd* | Minst ett bolag har den |
| *Ändrad sedan sist* | Utlagd, och valen eller namnet är ändrade efteråt |

- **De tre sista läses ur databasen** med `lasScenposter`. *Ofullständig* räknas här, med samma prövning som steg 4 gör av adressen.
- **En scen som låstes utanför studion** har inget utkast. Bilden och länken räknas ur den låsta versionen, på namnet, och det som inte hittas blir förvalet. Den är aldrig *Ofullständig*.
- **Bilden på kortet** är den som togs när scenen lades ut, så länge inget är ändrat sedan dess. Annars visas ritningen. Den ligger också under, så en bild som inte laddar lämnar inget hål. Första sidan gör likadant.
- **En utlagd scen frågar före *Lägg undan*.** Bolagen kan inte välja den i nya spel, och spel som visar den fortsätter.
- **Nästa slag i biblioteket** får en egen mapp bredvid `scener` och `dealrar`, och en rad i `sidor.ts`.

### Dina dealrar

`/bibliotek/dealrar` har ett kort per dealer, den nyaste först: bild, namn, slag, läge, var dealern finns, *Ta ur listan* och *Radera dealern*. Här tas också en neutral docka, en påhittad filmdealer och ett misslyckat bygge bort. Länken står i menyn på varje sida.

| Fil i `app/(studion)/bibliotek/dealrar/` | Innehåll |
|---|---|
| `page.tsx` | Ritar korten på servern, i tre avsnitt: dealrarna, *Ur listan* och *Raderas* |
| `dealerunderlag.ts` | Det som sidan läser: dealrarna med sina scener, spelen som har dem och det som raderas |
| `dealerkort.ts` | Raden på kortet, bildens adress, hindret och raderna i rutan. Ren kod |
| `knapparna.tsx`, `dealertryck.ts` | Det som lever i webbläsaren: knapparna, rutorna, bilden och raden som säger vad som hände. `dealertryck.ts` är de två frågorna, utan React |

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/dealrar/[id]/lage`, med `{ urListan }` | `innehall.skriva` | *Ta ur listan* och *Ta tillbaka*. Scener och spel som har dealern ändras inte. Samma fråga igen ger samma läge |
| `POST /api/dealrar/[id]/radera`, med `{}` | `person.radera` | Raderar dealern och begär bort filerna. Svaret bär antalet, och noll när dealern redan är raderad |

| Hinder | Svar från rutten | Rutan |
|---|---|---|
| En låst scen har dealern, också en undanlagd | 409 `anvands` | Visar spelen, bolagen och scenerna. Knappen är låst |
| Dealern hör till en person | 409 `har_person` | Säger att den raderas med *Radera allt om personen*. Knappen är låst |
| Ett arbete med dealern väntar eller går | 409 `jobb_pagar` | Går att trycka i, och säger det efteråt |

- **Servern avgör.** Kortet visar det som lästes med sidan, och rutten prövar allt igen vid trycket. Efter `anvands` och `har_person` läses sidan om, så att rutan visar det som gäller nu.
- **Bara serverns eget ja är ett ja.** Ett tappat svar frågas om en gång efter en sekund. Kommer inget då heller säger rutan att det är oklart, och *Avbryt* läser om sidan.
- **Spelens namn är andra bolags.** De läses bara när kontot har `person.radera`. Utan rätten finns varken knappen eller antalet spel på sidan. Rutten svarar aldrig med ett namn.
- ***Ta ur listan* frågar först när en låst scen har dealern, och alltid för Standarddealern när den är klar.** Steg 5 lägger bara ut den (`STANDARDDEALERN` i [scener](../../innehall/scener/LAS-MIG.md), ur `./rader`), så rutan säger att ingen ny scen går att lägga ut förrän den är tillbaka. Andra klara dockor ändrar inte det.
- **Ett utkast hindrar inte.** Rutan säger vilka scener som behöver en ny dealer.
- **Förloppet är avsnittet *Raderas*,** utan dealerns namn, för det är redan borta. Städningen i dealerworkern tar filerna, tidigast ett dygn efter trycket. Sidan frågar inte själv, så den läses om. När filerna är borta försvinner raden.
- **Bilden** är scenens senaste stillbild, annars tagningens. En privat fil hämtas genom `GET /api/fil/[id]`, och en publik från `FILMFILER` eller `FILVARD`. Utan bild, och när den inte går att hämta, ritas en docka eller en scen.

## Steg 5, Lägg ut

Den sparade scenen, bolagen som ska få den, vad som händer, och kvittot. Scenen är den som `scen=` i adressen pekar på, annars den som fliken hade öppen i steg 4. Utan scen visar sidan en ritad bild och vägen till steg 4.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/scener/[scen]/forkontroll`, med `{ revision }` | `scen.tilldela` | Det som syns före trycket: scenen, bristerna, anmärkningarna, bolagen och spelen som byter. Skriver inget |
| `POST /api/scener/[scen]/stillbild`, med `{ revision, bild }` | `scen.tilldela` | Sparar scenens bild före *Lägg ut*. Har sparningen redan en bild är svaret ja, och den första gäller |
| `POST /api/scener/[scen]/lagg-ut`, med `{ nyckel, revision, bolag, aterkallade }` | `scen.tilldela` | Lägger ut. Allt eller inget, och samma `nyckel` igen ger samma kvitto |

| Fil | Innehåll |
|---|---|
| `lagg-ut/lagg-ut.ts` | Ordningen för förkontrollen och trycket, och journalen |
| `lagg-ut/frys.ts` | Låser scenen som en ny version när något är ändrat, och prövar den |
| `lagg-ut/spelen.ts` | Bolagens lås, tilldelningen, spelen som följer med och Scouts nya spel |
| `lagg-ut/stillbild.ts`, `lagg-ut/bildlager.ts` | Sparar bilden, och vägen till det publika lagret |
| `app/(studion)/5-lagg-ut/lagg-ut.tsx` | Sidan: bilden, bolagen, knappen och krocken |
| `app/(studion)/5-lagg-ut/foljder.tsx`, `kvitto.tsx` | *Det här händer* eller *Det här saknas* före trycket, och kvittot efter |
| `app/(studion)/5-lagg-ut/scenyta.tsx`, `bild.ts` | Scenen i 3D med dockan i vila, och bilden av den vid trycket. `bild.ts` är utan React |
| `app/(studion)/5-lagg-ut/laggforsok.ts` | De två frågorna, nyckeln, och när knappen är låst. Utan React |
| `texter/lagg-ut.ts` | Orden. Bristerna och anmärkningarna är serverns egna meningar |

- **Bara det som är sparat läggs ut.** Är `revision` inte den senaste sparningen blir svaret 409 `krock` med det sparade, som i steg 4. Inget är då utlagt.
- **Ett tryck har en nyckel,** som webbläsaren gör. Den är kvar tills svaret går att läsa. Ett tappat svar heter aldrig klart: sidan säger att den inte vet, och samma tryck igen lägger aldrig ut två gånger. Ändras valen är det ett nytt tryck.
- **Samma tryck ger inte tillbaka en scen** som har tagits bort från bolaget emellan. Bytte trycket ett spel eller öppnade Scouts står nyckeln på spelens versioner, och svaret är samma kvitto. Annars avgör `aterkallade`: tiden då scenen senast togs bort från varje valt bolag, så som sidan visade den. Är den en annan nu blir svaret 422 `ogiltigt`, och man får ladda om sidan och välja igen.
- **409 `inaktuell`** betyder att ett bolag ändrades i samma stund. Inget är skrivet, och frågan ställs en gång till av sig själv.
- **Bristerna** låser knappen. Kommer de först efter trycket är svaret 422 `ofullstandig`, och listan tar fokus. Anmärkningarna stoppar inte.
- **Scout är förvalt** tills Scout har ett spel med scenen. Spelet får scenens namn och öppnas direkt. Ett annat bolag får scenen bland sina val i *Nytt spel*, och ett avstängt bolag går inte att välja.
- **Spelen som redan visar scenen** byter vid nästa runda, också hos bolag som inte är valda. Går inget att ändra är knappen låst.
- **Är bara namnet nytt** går det också att lägga ut. Bolagen ser då det nya namnet, versionen är densamma, och spel som redan finns behåller sina namn.
- **Kvittot säger *Utläggning 3*.** Ordet version och id:n syns aldrig på sidan, och scenens namn står aldrig i en adress.

### Scenens bild

Vid trycket tar webbläsaren en bild av 3D-scenen och skickar den. Den hör sedan till utläggningen för alltid, och syns på kortet i *Dina scener*, i lobbyn och i bolagets *Nytt spel*.

- **Den hindrar aldrig utläggningen.** Bilden och svaret får ta 8 sekunder tillsammans. Sedan läggs scenen ut ändå, också efter ett nej.
- **Hellre ingen bild än en halv.** Den tas först när dealern, bordet och bakgrunden syns, för den går inte att rätta efteråt. En tom bild skickas inte.
- **Går den inte att ta eller spara** står det före trycket: *Scenen läggs ut utan egen bild. På korten visas en ritad bild.* Sidan får bara veta om lagret finns, aldrig var.
- **Är valen redan utlagda** tas ingen bild, för då blir det ingen ny utläggning.
- **Formen** är JPEG, 1280 gånger 720, högst 1 MB: `STILLBILD` i `scenrutter.ts`. Servern läser den ur innehållet och väljer själv typ och sökväg. Om bilden är svart prövas bara i webbläsaren.
- **En dealer med en person får ingen bild,** vad grinden än säger, för filen är publik.
- **Varje anrop får en egen fil,** genom ett slumpat tal som servern lägger i en kommentar i bilden. Nekas ett anrop tar städningen därför aldrig ett annat anrops fil, utan något lås. Skickas två bilder samtidigt får den andra 409 `inaktuell`, och scenen har den första.
- **`data-scen`** på ytan är `hamtar`, `klar` eller `ingen`. Klickprovet väntar på den.

## Ladda upp en fil

Webbläsaren frågar, servern avgör. `Filmottagning` används av varje steg som tar emot en fil, och vet inget om lagret.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `POST /api/filer/tillstand` | `innehall.skriva` | Prövar slag, typ, storlek och person. Svarar med en adress som gäller den filen i 15 minuter |
| `PUT` till adressen | Signaturen i adressen, eller nyckeln i huvudena | Webbläsaren skickar filen direkt till lagret, med huvudena ur svaret |
| `POST /api/filer/[tillstand]/klar`, med `{}` eller `Klarfraga` | `innehall.skriva` | Läser hela filen, räknar avtrycket och registrerar den. Först då är den klar. Samma fråga igen ger samma fil. Med ett bevis sparas också personens ja, i samma transaktion |
| `GET /api/fil/[id]` | `innehall.lasa` | Lämnar ut en docka, en uppladdad rörelse, ett filmklipp eller en persons fil, också i delar |

- **På en sida:** `<Filmottagning slag rubrik personer onKlar />` i en fil med `'use client'`, se `1-input/bevis.tsx`. `onKlar` ropas en gång, efter serverns ja. Med tom lista i `personer` går bara *Nej* att skicka. På ett steg som inte är byggt läggs den som barn till `Stegsida`, och hamnar före *Förra* och *Nästa*.
- **Resten är frivilligt.** `sort` byter ut orden om filens sort, på en sida som tar emot färre än slaget. `prova(fil)` ger en mening som stoppar filen före uppladdningen, eller `null`. Den kan i stället ge `{ nekad, svar }`: då ritas svaret i rutan, också när filen duger. `person` är id:t på den som filen hör till: då ställs frågan aldrig. `knapp` och `utanPerson` byter ord, `mer` ritas före knappen, och `fore` kan stoppa trycket. `textversion` följer bara med ett bevis.
- **Slag och typer** står i `TILLATNA` i `filrutter.ts`: en rad per slag, med tak 250 MB. Ett nytt slag är en ny rad. Ska det gå att hämta läggs det också i `SLAPPS_UT` i `app/api/filregler.ts`.
- **En fil som inte får lämnas ut** ger alltid samma `saknas`: okänt id, fel form, fel slag, begärd bort, utanför det privata lagret, eller en person som inte är aktiv. Den som saknar rätten får sitt nej innan filen slås upp.
- **Av slaget `rorelser` lämnas bara en uppladdad och en bakad rörelse ut,** alltså typerna i `TILLATNA` och `application/gzip`, så [rörelsepaketets](../../innehall/rorelser/LAS-MIG.md#paketet-i-det-privata-lagret) spår och filmer, som har samma slag, ger samma `saknas` som ett okänt id. Regeln sitter i `lasUtlamnad`, och varje rutt som lämnar ut en fil ska läsa den där.
- **Personens läge läses ur filens id,** med `lasFilensPersonlage` i `innehall/personer/lagring`. Den ser också en fil utan eget märke, som står i personens underlag, är beviset eller hör till dealern. När raderingen har börjat ger en sådan fil samma `saknas`.
- **Fel är koder.** Ett filnamn, ett personnamn eller en adress står aldrig i ett svar eller i loggen.
- **En ny rutt** är `route.ts` med `export const METOD = skyddad(ruttapp(), …)` och `rutt.ts` med samma skydd. `prov/rutter.test.ts` jämför dem.

### Grinden

Filer med en verklig person nekas (`nekad`) tills `PERSONFILER_OPPNA` är exakt `ja`. Allt annat är stängt. Det gäller också beviset för samtycket.

- Servern prövar den när tillståndet begärs, i slutanropet och när ett klart slutanrop upprepas. Formuläret öppnar den aldrig.
- Med öppen grind krävs `kravPerson` med ändamålet `bygga`: en aktiv person och ett ja som gäller. Prövas vid tillståndet och en gång till i slutanropet.
- Slaget `personer` utan person nekas alltid (`felformad`). Annars gick grinden att gå runt.
- En fil utan person, som den neutrala dockan, berörs inte.
- Beviset för samtycket kommer före samtycket, så där krävs bara att personen finns och är aktiv. Utan uppgiften om beviset i slutanropet gäller den vanliga regeln, och filen nekas.

Värdet skrivs aldrig i en fil i Git. Det sätts bara i miljön, av den som får öppna.

### Lagret

`lasLagerval` i `lagerval.ts` läser miljön, och `lagret()` i `lager.ts` ger fillagret, eller `null`. Skärmen och rutterna vet inte vilket lager som gäller.

| Miljön | Lager |
|---|---|
| `FILLAGER` och `FILLAGER_NYCKEL` duger, och `STUDIO_PRIVAT_NYCKEL` är tom | Det lokala, på `http://localhost`. Protokollet står överst i `lager.ts`, och startprogrammet i [prov/klick](../../prov/klick/LAS-MIG.md) svarar på det |
| `STUDIO_PRIVAT_NYCKEL` duger, `PUBLIK_ADRESS` är https, båda `FILLAGER`-namnen är tomma och inget av namnen under *Inställningar* som inte får finnas finns | Molnets privata lager |
| Allt annat, också när båda är ifyllda | Inget: rutterna svarar 503 (`lagring`) |

- **Nyckeln till molnets lager stannar på servern.** Webbläsaren får en egen nyckel för en enda fil, i `huvuden` i `Tillstandssvar`. En fil hämtas bara genom `GET /api/fil/[id]`, aldrig från leverantörens adress.
- **Före den första nyckeln prövas lagret:** en fil på några byte sparas, läses och tas bort, en gång per process. Går det inte blir svaret `lagring`, och nästa försök prövar igen. Annars hade en förväxlad nyckel kunnat lägga en persons fil i det publika lagret.
- **Säkerhetsregeln** släpper fram `UPPLADDNINGSADRESS` ur `@scout/grund-filer/format` i `connect-src`, på varje sida i `SIDOR` och bara med molnets lager. Rutter och okända adresser får den aldrig.
- **Grinden är densamma i båda lägena.** Ett tillstånd nekas innan lagret tillfrågas.

## Klippvalen

Ägarens val, flytt och direktiv för en dealers klipp. Kartan i steg 3 och *Rundan* i steg 4 visar valen med samma del, `delar/klippval.tsx`, så ett val i det ena syns i det andra. Försöket bakom knapparna och *Ångra* står i `delar/klippforsok.ts`, utan React, och orden i `texter/klippval.ts`. *Korten* och *Det som saknas* i steg 4 räknas ur samma karta: ett kort utan förval spelas inte där, och raden säger varför. Direktivet och en variants egna fält skrivs i steg 3, i `direktiv.tsx`. Flytten har ingen skärm än.

| Rutt under `/studio` | Rätt | Gör |
|---|---|---|
| `PUT /api/klippval`, med `Klippvalsbegaran` eller `Overflyttsbegaran` | `innehall.skriva` | Sparar ett av fem slag: `val`, `flytt`, `aterstall`, `direktiv` eller `flytta-over`. Svaret bär raderna som de var och som de blev |
| `POST /api/klipp/[id]/granska`, med `Granskningsbegaran` | `innehall.skriva` | Ägarens ja eller nej till ett filmklipp. `sag` är det som stod på skärmen: har någon annan svarat något annat blir det `inaktuell`. Det som är utlagt ändras inte. En dockas rörelse har ingen egen granskning: där är valet ägarens ja |

| Svar | När |
|---|---|
| 200 `sparat`, `oforandrat` | Raden är som begärt. `oforandrat` skrev inget |
| 422 `passar_inte`, med `besked` | Klippet passar inte på kortet. `besked` säger varför, se `passar` i [rörelsescheman](../../innehall/rorelsescheman/LAS-MIG.md) |
| 409 `inaktuell` | Raden har ändrats sedan den visades, eller så är kortets förval ett annat än `visatForval`. Vid `aterstall` räcker det med en av raderna. Också när en egen dockas egen rörelse ska bli förval eller variant innan den är färdig för henne |
| 409 `person_raderas`, `raderad` | Dealerns person är på väg bort eller borta |
| 404 `saknas` | Dealern, klippet eller kortet finns inte, eller klippet är en annan dealers |
| 422 `ogiltigt`, 400 `felformad` | Ett fält har fel form, saknas eller är okänt. Kroppen är inte ett JSON-objekt |

- **Rutten växlar aldrig ett val.** Den tar emot det färdiga valet, så samma begäran igen är ofarlig. Skärmen växlar inte heller: samma val igen skickar inget, och *Ångra* tar tillbaka det senaste.
- **Servern är facit.** Sidan läser om efter varje svar och visar det som är sparat, aldrig det som begärdes. Kommer inget svar alls läser den inte om: Next hade då bytt sidan mot webbläsarens felsida. En mening säger att raden kan vara gammal.
- **Ångra finns bara när det finns något att gå tillbaka till.** Ett nytt klipp kan inte bli nytt igen, så efter *Godkänn* och *Underkänn* på det finns ingen *Ångra*. De tre valen och *Godkänn* ändrar det i stället.
- **Ångra och Godkänn byter aldrig ett förval som någon annan har valt.** *Godkänn* skickar `visatForval: null` när klippet ska bli förval, och då är ett nyare förval en krock och står kvar. *Ångra* är en enda `aterstall`, också efter en flytt: har någon annan ändrat en av raderna är det en krock, och inget skrivs. Ett *Ångra* som prövas igen efter ett tappat svar räknas som gjort när raderna redan är som förut. Bär en av raderna en stämning som rutten inte tar emot finns ingen *Ångra*.
- **`visatForval` är förvalet som skärmen visade** på kortet där klippet hamnar: klippet och dess revision, eller null när kortet inte hade något. Det går att ha med i `val` och `flytt`. Utan fältet blir det gamla förvalet variant utan fråga. *Förval* och flytten skickar det alltid.
- **`aterstall` lägger tillbaka ett helt tryck, eller inget.** Begäran bär en eller två rader ur svaret, som de var före trycket och med revisionen de fick av det, och varje fält utskrivet. Hade klippet ingen rad före trycket bär den kortet och valet som skärmen visade, och tomma fält. Samma begäran igen är `oforandrat`. Den väcker aldrig en rad som är tillbakadragen eller raderad. *Ångra* skickar den.
- **`flytta-over` är *Flytta över valen*** efter ett nytt rörelsepaket: varje förslag ur `lasVilande`, alla eller inget. Bara paketets rörelser går att skicka. Har något ändrats sedan skärmen visade dem är det en krock. Begäran går inte att dela upp, så rutten tar emot fyra hela listor (`HOGST_FORSLAG`), och kroppen får vara större än i de andra rutterna. Ingen skärm skickar den än. Se [Ett nytt paket](../../innehall/rorelsescheman/LAS-MIG.md#ett-nytt-paket).
- **En text ligger i försöket tills servern har den,** på sitt eget kort. Byter man ruta, dealer eller sida skickas den dit den hör. Försöken går i kö, så ett val väntar på texten före.
- **Laddas sidan om innan servern har svarat** lägger fliken undan det som är kvar, text och val på kort och varianter, i `sessionStorage`. Nästa sida visar texten direkt och skickar allt igen. Har allt eller en del redan gått fram är det ingen krock.
- **Krock i en text:** det skrivna ligger kvar och det sparade står bredvid, med *Behåll min text* och *Ta den sparade*. Ett tappat svar prövas en gång till. Sedan säger rutan att det är oklart, med *Spara texten igen*.
- **Ett klipp utan färdig rörelse** får vara förval eller variant, och raden säger att scenen då inte går att lägga ut förrän klippet är bortvalt. Undantaget är en egen dockas egen rörelse som inte är färdig för hennes senaste version, alltså ett klipp som är beställt: den går inte att välja, bara att välja bort. Annars hade ett klipp som görs kunnat låsas i en scen. Scouts docka prövas inte: hon får aldrig en beställd rörelse.
- **Reglerna står i lagringen,** `sparaKlippval`, `aterstallKlippval`, `sparaDirektiv` och `flyttaOverValen`. `indata.ts` prövar bara formen, längderna och att stämningen är en av spelets (`kontrakt/onskan`), för den når spelaren.
- **Ingen rad i journalen:** valen är utkast tills de läggs ut.

## Vem som kommer in

| Besökare | Får |
|---|---|
| Scoutkonto med vyn *Utvecklare* | Sidan |
| Scoutkonto utan vyn | *Du har inte tillgång*, 403, med *Logga ut* |
| Alla andra | Webbens `/logga-in?till=/studio/…`, och tillbaka till samma sida efteråt. Valen i steg 4 följer inte med, så sidan säger att den som öppnar länken ska vara inloggad först |

*Något gick fel* har också *Logga ut*. Den som bara har vyn *Utvecklare* skickas hit av både inloggningen och rollvalet, och hittar annars ingen utloggning när studion är trasig.

**Värden.** Webben skickar `/studio` vidare hit, så värden i begäran är studions egen, och `grund/konton` svarar bara på `PUBLIK_ADRESS`. Därför prövas värden inte här. En sida skriver om värd och protokoll med `publikaHuvuden` i `sida.ts`. Appen i `miljo.ts` har valet `annanVard`, så en rutt hoppar över begärans egen adress, `host` och `x-forwarded-*`: plattformen sätter dem, och i molnet räcker det inte att proxyn skriver om huvudena. Kvar är sessionen, kakan som bara följer med till webbens adress, och `origin` och `sec-fetch-*`, som aldrig får skrivas om. Bygg aldrig en adress ur begäran i en rutt, för den är studions. Webbens adress ger `publikAdress()`.

## Inställningar

| Namn | Till | Om det saknas |
|---|---|---|
| `PUBLIK_ADRESS` | Webbens adress, exakt som i webben | Varje sida säger *Något gick fel* |
| `STUDIO_DATABAS_URL` | Databasen, med rollen `studio`. En annan roll nekas | Den som är utloggad går till inloggningen. En inloggad får *Något gick fel* |

Sex till är valfria och gäller steg 2 till 5. De läses i `filer.ts`, och ett trasigt värde räknas som tomt:

| Namn | Till | Om det saknas |
|---|---|---|
| `FILVARD` | Det publika lagrets värd, utan `https://`. Säkerhetsregeln släpper fram den i steg 2 till 5, och bara för bilder på första sidan, *Dina scener* och *Dina dealrar*. Scenernas bilder sparas och visas där | Bara filer på den egna adressen går att hämta |
| `BORDSFIL` | Bordets 3D-fil: en väg på den egna adressen, till exempel `/lokala-filer/bord.glb`, eller en https-adress på `FILVARD` | Steg 2 och 4: *Bordet går inte att visa här än*. Steg 3: *Dockan går inte att visa här än* |
| `RUMSBILDER` | Början på adressen till rummens bilder, bara på den egna adressen, till exempel `/lokala-filer/rum/`. Rummets id läggs till | Rummen går inte att välja, och sidan säger det |
| `DOCKFILER` | Början på adressen till `docka.glb` och de bakade rörelserna, bara på den egna adressen, till exempel `/lokala-filer/docka/`. Filens namn läggs till | *Dockan går inte att visa här än*. Kartan fungerar ändå |
| `FILMFILER` | Början på adressen till filmdealerns filmer och kortens spår i steg 3 och 4, och till scenernas bilder, bara på den egna adressen, till exempel `/lokala-filer/publikt`. Filens väg i lagret läggs till | `https://` och `FILVARD` används. Saknas den också har ingen filmdealer några klipp i steg 4, kartan säger *Filmen går inte att visa här än*, och korten visar ritade bilder |
| `DOCKSPAR` | Bara steg 3: namnen på rörelserna som har ett spår bredvid sin fil, med blanksteg emellan | *Justera* säger *Kommer* på varje klipp |

Fyra gäller filerna. De har inget förval. Ett trasigt värde ger inget lager, se *Lagret*:

| Namn | Till | Om det saknas |
|---|---|---|
| `FILLAGER` | Det lokala fillagrets adress, bara `http://localhost:<port>/…` | Rutterna för filer svarar 503, om inte molnets lager är valt |
| `FILLAGER_NYCKEL` | Nyckeln till det: 32 till 200 bokstäver, siffror, `_` och `-`. Startprogrammet gör en ny varje gång | Som ovan |
| `STUDIO_PRIVAT_NYCKEL` | Nyckeln till det privata lagret i molnet. Bara i produktionen, aldrig tillsammans med de två ovan | Rutterna för filer svarar 503, om inte det lokala lagret är valt |
| `PERSONFILER_OPPNA` | Grinden, se ovan | Varje fil med en verklig person nekas |

**De här får inte finnas i studions miljö, inte ens tomma,** för leverantörens paket läser dem på egen hand: allt som börjar på `BLOB_`, `VERCEL_BLOB_` eller `NEXT_PUBLIC_VERCEL_BLOB_`, samt `DEBUG` och `NEXT_PUBLIC_DEBUG`. Finns ett av dem räknas molnets lager som saknat. Koppla därför aldrig lagret till projektet med leverantörens färdiga variabler.

En gäller bara scenernas bilder i molnet, `STUDIO_PUBLIK_NYCKEL`: nyckeln till lagret på `FILVARD`. Utan den läggs scener ut utan egen bild. **Den räcker inte:** bilden tas ur 3D-scenen i steg 5, och den kräver också `BORDSFIL`, och dockan, hennes vila och rummens bilder. Dem läser studion bara på den egna adressen (`DOCKFILER`, `RUMSBILDER`), så i molnet blir det ingen bild än. På den egna datorn används `FILLAGER`, `FILLAGER_NYCKEL` och `FILMFILER` i stället.

**Rummen ur lagret återstår.** Där har varje bild en egen adress, med filens id och avtryck, så en gemensam början räcker inte. Den leverans som lägger dörren `lasStudioval` i `innehall/scener` byter ut `RUMSBILDER` mot adresserna därifrån.

Inget annat läses, och inget behövs för att bygga. Namnet på det som saknas står i loggen, aldrig värdet. Webben hittar studion genom sin egen inställning, `STUDIO_ADRESS`. Saknas den säger rollvalet *Kommer* på *Utvecklare*, och `/studio` finns inte.

## Kommandon

| Kommando | Gör |
|---|---|
| `node prov/klick/start.ts`, i roten | Startar webben och studion med en egen databas och provkonton |
| `node verktyg/prov.ts ytor/studio`, i roten | Kör proven |
| `npm run typer`, `npm run bygg`, i den här mappen | Typkontroll och bygge |
