# Webben

Spelarens, bolagets och chefens sidor. Än finns entrén, `/`, Scouts lobby, `/lobby`, varje bolags egen lobby, `/<bolag>`, spelbordet, `/<bolag>/<spel>/<spelbord>`, spelarens egna sidor, `/profil` och `/historik`, inloggningen, `/logga-in`, registreringen, `/logga-in/registrera`, *Glömt lösenordet?*, `/logga-in/glomt`, valet av lösenord med en länk, `/logga-in/valj-losenord`, rollvalet, `/logga-in/roll`, chefens sidor, `/chef`, `/chef/bolag` och `/chef/bolag/<bolag>`, bolagets, `/spelbolag`, `/spelbolag/<bolag>` och `/spelbolag/<bolag>/rapport`, och förhandsvisningen, `/visning`. Chefens och bolagets sidor har meny och *Logga ut*. Chefen skapar bolag på `/chef/bolag/nytt`, bolaget lägger ut spel på `/spelbolag/<bolag>/nytt` och ändrar dem på `/spelbolag/<bolag>/spel/<spel>`, och båda bjuder in till bolagets team på `/chef/bolag/<bolag>/team` och `/spelbolag/<bolag>/team`. På `/chef/konton`, `/chef/konton/<spelare>` och `/chef/konton/personal` finns spelarna och Scouts personal. På `/chef/bolag/<bolag>/installningar` byter chefen bolagets namn, och stänger, öppnar och tar bort bolaget, och `/chef/bolag/journal` är journalen över alla bolag. `/chef` är översikten: pengarna hos alla bolag, och det som väntar på chefen. *Sidan finns inte*, *Du har inte tillgång* och *Något gick fel* ser ut som entrén. *Logga in* står både på entrén, i `app/page.tsx`, och i lobbyn, i `delar/spelarhuvud.tsx`. Klickprovet kräver att de är lika. Webben är stängd för sökmotorer (`robots` i `app/layout.tsx`) tills ägaren öppnar den.

| Mapp | Innehåll |
|---|---|
| `app/` | Sidorna. De ritar bara |
| `sidor.ts` | Enda listan över sidor: adress, sökfrågor och vem som får se dem |
| `adress.ts` | Känner igen en adress mot listan och bygger om den, med bara sidans egna sökfrågor. `egnaFragor` stryker en fråga som står två gånger, och `allaFragor` behåller varje värde. Ren kod |
| `sida.ts` | `oppenSida` och `skyddadSida`. Varje sida går genom en av dem. `inloggade` säger på vilka ytor besökaren redan är inne |
| `spelklienter.ts` | Klienten för varje speltyp, som ritar bordet |
| `studion.ts` | Var studion finns, och om den är öppen. Ren kod |
| `ursprung.ts` | Prövar en adress ur inställningarna. Ren kod |
| `miljo.ts` | Läser inställningarna, och bygger kopplingen till konton och databas |
| `bolagslager.ts` | Mellanlagringen av bolagens adresser till *Skapa konto*, se *Registreringen* |
| `mejl.ts` | Avsändaren ur inställningarna, den lokala brevlådan, och brevet som går först efter svaret |
| `kakor.ts` | Namnen på webbens tre kakor |
| `ingress.ts` | Kopplingen till spelservern, `lasKoppling`. Proxyn och sidorna läser samma. Läser aldrig `miljo.ts` |
| `proxy.ts` | Körs före varje sida: säkerhetsregler, sidans adress, signering till spelservern och vägen till studion |
| `entre/` | Startsidans delar: filmen, kortborden, hjulet och studion |
| `ovning/` | Övningsborden på startsidan. Låtsasmarker, och aldrig samma kod som bordet med riktigt saldo |
| `delar/` | Det som flera sidor i webben ritar. `beskedsida.tsx` är stommen för sidor med bara ett besked, `spelarhuvud.tsx` huvudet på spelarens sidor, `spelarram.tsx` ett uppslag med huvudet och vägen tillbaka, `spelarsida.tsx` ramen för *Profil* och *Historik*, `valrad.tsx` en rad att välja på i lobbyn, `dukning.ts` filten och dealern för ett spelbord och `scenbild.tsx` en scen med dealer, bord och bakgrund. `osparat.ts` frågar innan osparat arbete går förlorat, `sidsprak.tsx` håller `<html lang>` rätt, `felstatus.ts` ger ett besked status 500, och `per-begaran.ts` låter flikens namn och sidan dela en läsning. `kopiera.tsx` lägger en adress i urklipp, och visar den i ett fält när det inte går. `skal.tsx`, `meny.ts`, `utloggning.tsx` och `skicka.ts` hör till de inloggade sidorna, och `med-bolag.ts`, `las.ts`, `veckan.ts`, `spellage.ts`, `lobbylank.ts`, `felmening.ts`, `andring.ts`, `inbjudan.ts`, `team.ts` och `teamvy.tsx` till chefens och bolagets, se nedan. `jamn-tid.ts` ger ett svar som aldrig kommer före en fast tid. `rapport.ts`, `rapportlasning.ts`, `rapportvy.tsx`, `dagsstaplar.tsx`, `forandring.tsx` och `valutavaxel.tsx` är rapporten, se *Rapporten*. `spelservern.ts`, `kortleken.ts` och `kortleksvy.tsx` är driftraden och kortlekarna, se *Kontrollera kortleken* |
| `texter/` | Orden på sidorna, en fil per sida. `spelare/` på svenska och engelska, `chef/` och `spelbolag/` bara på svenska, och `fel/` meningen för varje felkod |
| `prov/` | `texter.test.ts` läser alla textfiler och fäller tekniska ord. `byggd-css.ts` körs i bygget |

Knappar, sidhuvud, färger och typsnitt kommer från [utseendet](../../visning/utseende/LAS-MIG.md).

## Lägg till en sida

1. Lägg en rad i `SIDOR` i `sidor.ts`: adressen, sökfrågorna som sidan läser, och skyddet. En sökfråga som inte står där når aldrig sidan. `kommer: true` betyder att filen inte finns än: då svarar `finns(vag)` nej, och ingen länk dit visas. Stryk `kommer` när sidan finns, så öppnas *Spela* i lobbyn och menyn i huvudet av sig själva.
2. Skriv orden i `texter/`. En fil för spelaren har typen `Tvasprakig`, så att typkontrollen fäller ett språk som saknas.
3. Skriv `app/<adress>/page.tsx`:

```tsx
export default oppenSida('/logga-in', ({ sprak, sok }) => …);
export default skyddadSida('/chef', ({ aktor, data }) => …, (tx, aktor) => las(tx, aktor));
```

- Det tredje argumentet läser sidans uppgifter, i samma läsning som prövar behörigheten. Det hoppas över på en sida utan uppgifter.
- Utan inloggning går `skyddadSida` till `/logga-in?till=<adress>`. Utan rätt till sidan ritas `app/forbidden.tsx` med 403. Går något sönder ritas `app/error.tsx` med 500.
- `layout`, `error`, `not-found` och `forbidden` importerar aldrig `sida.ts`, `miljo.ts` eller `grund`: de ska fungera när inget annat gör det. `npm run form` fäller det.
- `error.tsx` körs i webbläsaren, visar aldrig felets egen text och läser språket ur `<html lang>`.
- `<html lang>` följer sidan: svenska under `/visning`, `/chef`, `/spelbolag` och `/logga-in/roll`, annars profilens språk i lobbyerna, på *Profil* och i *Historik*, och webbläsarens på resten. Listan heter `BARA_SVENSKA` och ligger i `texter/sprak.ts`. Layouten sätter webbläsarens språk när sidan laddas, och `delar/sidsprak.tsx` när en länk byter sida. En sida på profilens språk ritar en egen `Sidsprak`, som körs efter layoutens. Märk aldrig bara innehållet: dialogen och rullistan ritas utanför det.
- En sida som läser uppgifter säger deras typ: `skyddadSida<'/spelbolag', Mina>(…)`. TypeScript kan inte räkna ut den ur det tredje argumentet.

- Det fjärde argumentet, `fore`, körs före kontots prövning. Det är för en sida som svarar 404 eller 308 också för den som är utloggad, som spelbordet. Den vet inte vem som tittar.

## Rummet bakom sidorna

Bakom varje sida ligger ett och samma 3D-rum, [salongen](../../visning/salong/LAS-MIG.md). Layouten har ett `<Rummet/>`, och det lever kvar när man går till en annan sida med en `<Link>`. En sida är ett [`Uppslag`](../../visning/uppslag/LAS-MIG.md) med sin text och en plats i rummet, så flyger kameran dit:

```tsx
<Uppslag {...ENSKARM} vy="plats" bord="grafit" dealer="elfenben" rubrik={ord.rubrik} ingress={ord.ingress}>
  …
</Uppslag>
```

- Spelarens sidor får sitt uppslag av `Spelarram` i `delar/spelarram.tsx`, med huvudet och vägen tillbaka.
- `dukningen(adress)` i `delar/dukning.ts` ger ett spelbord sin filt och sin dealer, samma i lobbyn som vid bordet.
- Länken säger åt vilket håll sidan glider: `transitionTypes={['framat']}` mot bordet och `['bakat']` därifrån.

Rummet är alltid utöver sidan, aldrig i stället för den. Allt ska gå att läsa och trycka på innan det har kommit, och utan det. Inget i rummet är det enda sättet att göra något, och det som syns där står också som text. Duken är gömd för skärmläsaren.

Layouten läser `visning/uppslag` och får därför bara nå ren kod: inget ur `sida.ts`, `miljo.ts` eller `grund`. Sidan `/logga-in/valj-losenord` går man till med en vanlig länk, aldrig `<Link>`, så att länkens kod inte följer med.

## Startsidan

Varje del är ett `Uppslag` i `entre/`: rubriken och texten till vänster, motivet till höger. På en telefon ligger motivet överst. Kameran följer rullningen från del till del. Filmen överst går av sig själv en gång, och sedan går den att spela om.

`ovning/` är borden man kan prova utan konto. Spelen kommer ur [`visning/ovningsspel`](../../visning/ovningsspel/LAS-MIG.md), som är ren kod:

| Fil | Gör |
|---|---|
| `kortbord.ts`, `roulettebord.ts` | Ett bord: påsen, rundan och vad som har hunnit synas. Utan React |
| `regi.ts` | Spelar upp rundans händelser i rummet, en i taget. Saknas rummet går rundan ändå, i samma takt |
| `spelen.ts` | De tre kortspelen, kopplade till `kortbord.ts` |
| `rakna.ts`, `orden.ts` | Korten som syns, vad de är värda och raden som berättar hur det går |
| `delar.tsx` | Rutan, markerna och korten som HTML |

Ett kort eller en summa skrivs först när det har landat, så att raden aldrig säger mer än bordet visar. Övningsmarker heter aldrig kronor, sparas ingenstans och når aldrig servern.

## Inloggade sidor

`Skal` i `delar/skal.tsx` är sidhuvudet: märket, menyn, vem sidan gäller och *Logga ut*. Det ritar bara. Sidan skickar in namnet och menyn:

```tsx
<Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef')}>…</Skal>
```

- **Menyn** räknas ur `sidor.ts` av `menyFor` i `delar/meny.ts`. En rad med `kommer` blir ordet *Kommer* i menyn. När sidan byggs räcker det att ta bort `kommer`. En ny huvudsida under `/chef` eller `/spelbolag/[bolag]` kräver också ett menyval, och `delar/prov/meny.test.ts` fäller den som glöms. En sida längre ner, som `/chef/bolag/<bolag>`, skickar in adressen till det menyval den hör till: `menyFor('chef', '/chef/bolag')`. *Nytt spel* och *Ändra spel* nås med en knapp på *Era spel* och märker därför *Spel*.
- **`vem`** är personen hos Scout och bolaget hos ett spelbolag. Alla inbjudna heter likadant tills de kan byta namn. På telefon, stående och på tvären, står `vem` och `hoger` på en egen rad ovanför rubriken. De finns därför två gånger i sidans kod men syns bara en gång.
- **Logga ut** är `delar/utloggning.tsx`, och det som händer bakom knappen ligger i `delar/utloggning.ts`, så att det går att pröva utan webbläsare. Bara den egna ytans konto loggas ut. Sidan byts först när servern har sagt ja. Annars står det att vi inte vet: svaret kan ha tappats efter att servern loggade ut. Efteråt visas startsidan. I ett bolags egen lobby är man kvar i lobbyn: `efterUtloggning` i `app/lobby/lobbyval.ts` räknar adressen ur bolaget som servern läste. Gick bolaget inte att läsa räknas den ur ledet i sidans egen adress, som prövas där: annars hamnar spelaren på Scouts startsida. Skicka aldrig in något annat ur begäran som `till`.
- **`skicka`** i `delar/skicka.ts` är enda vägen till våra egna rutter från en knapp: ett försök per klick, och ett svar som inte går att läsa är aldrig lyckat. Tidsgränsen är skriven där med `AbortController`: `AbortSignal.timeout` saknas i äldre webbläsare, och då gick inget anrop iväg. Meningen till felet kommer ur `texter/fel/`, en fil per del av kärnan: `felmening(bolagsfel)(nej)` väljer den egna meningen, annars kontots. En ny kod i `grund/` utan rad i `skicka.ts` och `texter/fel/` är ett typfel.

**Vem som kommer vart**

| Konto | Efter inloggningen |
|---|---|
| Scout med flera vyer | `/logga-in/roll`. Kortet *Utvecklare* leder till studion, och är märkt *Kommer* när den inte är öppen |
| Scout med en vy | Direkt till vyn om den finns, annars rollvalet med ett enda kort |
| Bolag | `/spelbolag`: ett bolag går direkt till `/spelbolag/<bolag>`, flera ger en lista, och inget ger *Du har inte tillgång* |
| Spelare | Lobbyn. Där står namnet, saldot och *Logga ut* |

- Kom man från en sida som krävde inloggning går man tillbaka dit. `app/logga-in/tillbaka.ts` godtar bara sidor ur listan, spelbordens adresser och studions. Lobbyerna räknas som spelarens: den som är inne med ett annat konto får formuläret, och kan logga in som spelare också.
- **Medlemskapet prövas på servern vid varje sidladdning.** `/spelbolag` läser `minaBolag`. Allt under `[bolag]` går genom `medBolag`, se nedan.
- **`valfri`** står på en enda rad i `sidor.ts`, rollvalets. Rollvalet är ingen behörighet: varje sida prövar sin egen vy.
- *Du har inte tillgång* har också *Logga ut* när adressen är en skyddad sida. Annars går det inte att byta konto därifrån.

## Registreringen

`/logga-in/registrera` skapar ett spelarkonto, loggar in och går tillbaka till lobbyn man kom från. *Skapa konto* står i lobbyns huvud, och under inloggningen för den som kom från en lobby.

- **Bolaget tas ur adressen, aldrig ur ett fält.** `registreringsvag` i `app/logga-in/registrera/vag.ts` bildar länken ur lobbyns egen adress: `/<bolag>` ger det bolaget, och `/lobby` ger Scout, som får spela hos alla. Ett spelbord ger bordets bolag, och efteråt är man vid bordet, också om man kom från Scouts lobby: adressen säger inte vilken lobby det var. Från andra sidor visas ingen länk. Bolaget går inte att byta efteråt, så sidan säger alltid var kontot gäller.
- **Ett okänt, pausat eller felskrivet bolag ger ett nej utan formulär.** Det blir aldrig ett konto hos Scout i stället. Sidan och rutten slår upp bolaget med samma `bolaget.ts`, sidan genom mellanlagringen nedan och rutten alltid i databasen. Svarar inte databasen visar sidan *Nya konton är stängda*, och loggen får bara en kod.
- **Sidan mellanlagrar ett öppet bolag i högst 10 sekunder** per process, `LAGRINGSTID_MS` i `bolagslager.ts`. Så länge kan den visa ett bolag som just har stängts, eller ett gammalt namn, men rutten läser databasen och nekar. Ett nej sparas aldrig: en adress utan öppet bolag frågar databasen vid varje besök, så ett bolag som skapas eller öppnas syns direkt, i varje process. Lägg aldrig något annat i lagret, pröva aldrig en rätt mot det, och använd det aldrig i en lobby. En läsning som går sönder sparas aldrig.
- **Står `bolag` två gånger i adressen är det också ett nej,** vare sig värdena är lika eller olika. `bolaget.ts` tar därför alla värden: sidan ger `alla.getAll('bolag')` och rutten `sok.getAll('bolag')`. Sidans `sok` har redan strukit en dubbel fråga, och ser då ut som en adress utan bolag. Bara en adress helt utan `bolag` är Scout.
- `skicka.ts` prövar serverns regler före anropet och skickar en gång. Vid ett oklart svar (`okant` och `lagring`) kan kontot vara skapat: då visas en länk till inloggningen, och inget nytt försök görs. Trycker spelaren igen och namnet är upptaget visas samma besked. Efter en omladdning minns sidan inte försöket, så ett upptaget namn ger alltid en länk till inloggningen, aldrig *Välj ett annat*: då hade det blivit två konton.
- Startkrediten sätts av databasen. Den finns varken i begäran, i rutten eller på sidan.

## Glömt och välj lösenord

*Glömt lösenordet?* under inloggningen leder till `/logga-in/glomt`. Där skriver man sitt användarnamn eller sin e-post och får en länk med mejlet. Länken går till `/logga-in/valj-losenord?t=<kod>`. Samma sida tar emot den som är inbjuden. Bolagets och Scouts konton går samma väg.

- **Samma besked vem man än skriver.** Rutten svarar `{ ok: true }` för varje namn och aldrig före en fast tid, 1 500 millisekunder, `jamnTid` i `delar/jamn-tid.ts`, och brevet går efter svaret, `efterSvaret` i `mejl.ts`. Skriv aldrig något på sidan som beror på om kontot finns. Ett spelarkonto har ingen e-post och får ingen länk, och det säger sidan alltid.
- **Den fasta tiden måste vara längre än databasens arbete.** Ett konto som finns ger 12 anrop i följd och ett okänt namn 5. Tiden räcker till omkring 120 millisekunder per anrop. Kör därför webben nära databasen, i Frankfurt. Står `fast_tid_rackte_inte` i loggen syns det på svarstiden om kontot finns: flytta webben närmare, eller höj tiden.
- **Länken gäller en gång:** 2 timmar för ett glömt lösenord, 72 för en inbjudan. En använd, utgången, ersatt och påhittad länk ger samma besked, `lankslut.tsx`, och det visas också utan kod i adressen. Sidan prövar aldrig länken i förväg. En inbjudan förnyas av den som bjöd in.
- **Koden** tas ur adressen så fort sidan är levande, och finns sedan bara i minnet: aldrig i ett fält, en länk, ett fel eller en logg. Efter en omladdning är den borta, och då öppnar man länken i mejlet igen. Webbläsaren själv kan ha kvar adressen i sin historik. Där är en använd kod ofarlig. `next.config.ts` ger sidan `Referrer-Policy: strict-origin`, så att koden aldrig följer med i en annan begäran. Använd bara vanliga a-länkar där, aldrig `next/link`: den skickar sidans adress med sig.
- **Lösenordet** har 8 till 128 tecken, `LOSENORD.personal`. Ett byte loggar ut kontot överallt, och rör inget annat konto. Vid ett oklart svar (`okant` och `lagring`) kan lösenordet redan vara valt: då säger sidan *Prova att logga in*, också när länken sedan är slut.
- **`/logga-in?byt=ja`** visar formuläret också för den som är inne. *Logga in* efter bytet leder dit: annars hamnar den som är inne med ett annat konto på det kontots sida.
- **Återvägen,** `till`, följer med från inloggningen till `/logga-in/glomt` och tillbaka, genom `glomtvag` och `inloggningsvag` i `lank.ts`. Så har spelaren kvar sin lobby eller sitt bord, och *Skapa konto*. `/logga-in` prövar den varje gång. Länken i mejlet bär ingen återväg.
- **Taken** för antalet försök räknas i `grund/konton`, per konto och per nät. Det finns inga egna här.
- `ram.tsx`, `felruta.tsx`, `lank.ts`, `levande.ts` och `stangt.tsx` i `app/logga-in` delas av formulären där.

## Ett bolags uppgifter

Varje sida och rutt under `[bolag]` i bolagets yta går genom `medBolag` i `delar/med-bolag.ts`, med rätten som den kräver. Den prövar bolaget i adressen före arbetet, och ger bolaget och läsbeviset:

```tsx
export default skyddadSida<'/spelbolag/[bolag]', Spelsidan>('/spelbolag/[bolag]', rita, medBolag('spel.lasa', lasSpelsidan));
export const GET = skyddad(app(), { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => svar(200, await medBolag('team.lasa', lasTeamet)(tx, aktor, { delar })));
```

- **Samma svar för allt som inte är det egna:** ett annat bolag, ett okänt, ett avstängt och ett medlemskap som inte gäller. Ett Scoutkonto kommer aldrig in här, fast det får läsa bolaget på chefens sidor.
- Bara `delar/med-bolag.ts` hämtar `bolagBakom`. `prov/spelbolag-atkomst.test.ts` fäller en egen prövning, och `bolagsgrans.test.ts` i [prov/klick](../../prov/klick/LAS-MIG.md) kör sidornas läsningar mot en databas.
- **Det sidan kräver** läses i det tredje argumentet. **Det som får saknas**, som veckans pengar, läses med `lasKalla` i `delar/las.ts`, i `rita`. Den ger `null` när det inte går, och då säger rutan det. Visa aldrig 0 i stället.
- Anropa aldrig `lasKalla` i det tredje argumentet: där är sidans egen läsning öppen, och ett fel fäller hela sidan.
- `lasKalla` öppnar en ny transaktion, så rätten prövas där igen, med `medBolag` eller `kravBehorighet`. Läsbeviset från sidans läsning gäller inte där.
- `perValuta` i `delar/veckan.ts` lägger ihop hela ören, och aldrig två valutor.

## Rapporten

`/spelbolag/<bolag>/rapport` och chefens sida om bolaget visar samma tal med samma vy, `Rapportvy`. Bara chefens har *Varav Scouts spelare*: `medScout` är falskt för bolaget, och då följer den delen aldrig med i svaret.

| Fil i `delar/` | Gör |
|---|---|
| `veckan.ts` | `perioder(nu, dagar)`: 7 eller 30 hela UTC-dygn till och med i dag, och lika lång tid före till samma klockslag. `veckan(nu)` är de sju, också i chefens lista och på bolagets kort |
| `rapport.ts` | Valet ur adressen, valutan, dagarna, spelen och förändringen. Ren kod med prov, för Node kör inte `.tsx` |
| `rapportlasning.ts` | `lasRapport`: planbokens rader för båda perioderna, och spelens namn. Beviset avgör bolaget |
| `rapportvy.tsx`, `dagsstaplar.tsx`, `forandring.tsx`, `valutavaxel.tsx` | Ritar bara. Ingen kod körs i webbläsaren: dagar och valuta är vanliga länkar, `?dagar=30&valuta=EUR` |

- **Bolaget prövas två gånger:** när sidan öppnas, och igen i `lasEgenRapport` när pengarna läses med `lasKalla`.
- **En valuta i taget.** Förvald är den med störst insats, och utan rundor bolagets egen. En okänd valuta eller period i adressen ger förvalet.
- **0 betyder att läsningen lyckades.** Gick den inte är rapporten `null`, och då står *Kunde inte läsas* utan några tal. Ett tal som inte är hela ören stoppar hela rapporten.
- **Förändringen** är pil, ord och det förra talet, ingen procent. Utan rundor före visas ingen.
- Ett spel som saknas i svaret från `lasSpelnamn` heter *Borttaget spel* och står kvar med sina pengar.
- En hand räknas när den är avgjord. Belopp i pågående händer visas inte: planboken har ingen dörr för dem än.

## Chefens översikt

- `app/chef/oversikten.ts` läser pengarna och `vantar.ts` det som väntar, var för sig med `lasKalla`. Går den ena inte att läsa står den andra kvar.
- **Driftraden** överst säger *Spelet svarar* eller *Spelet svarar inte*, och om bokföringen stämmer. Den frågar bara spelservern, i högst 1,5 sekunder, och säger inget om realtidskanalen. Orden väljs i `app/chef/driften.ts`.
- **Bokföringen** kontrolleras av spelservern, se [dess LAS-MIG](../../tjanster/spelserver/LAS-MIG.md#bokföringen). Webben läser aldrig plånbokens tabeller för den, och visar bara antalet avvikelser. En hittad avvikelse står kvar tills en senare kontroll stämmer. Svarar en äldre spelserver står det att det inte går att se.
- Aktiva spelare kommer ur `aktivaSpelare`, aldrig som en summa av bolagen: en spelare kan ha spelat hos två.
- Ett borttaget bolag behåller sitt namn och sina pengar, men är ingen länk: dess sida finns inte. *Borttaget bolag* står bara när bolaget inte gick att läsa.
- *Inget väntar* sägs bara när allt är läst. Ett avstängt bolag väntar inte på något.

## Konton

*Konton* är bara chefens, och chefen ser alla bolags spelare. Bolaget har ingen egen lista.

| Fil i `app/chef/konton/` | Gör |
|---|---|
| `spelare.ts` | Läser listan, en spelare och händelserna, och städar sökordet |
| `atgarder.ts` | Vad som går att göra i varje läge, och orsaken på 1 till 500 tecken. Ren kod |
| `handelser.ts` | Namnen på det som ändrar saldot. Ett okänt slag heter *Annan händelse*. Ren kod |
| `flikar.tsx` | Länkarna *Spelare* och *Personal* |
| `[spelare]/` | Spelarens sida, knapparna för läget och *Spelaren finns inte* |
| `personal/` | Scouts personal: listan, *Bjud in* och *Ta bort* |

| Rutt, alla `POST` | Gör | Rätt |
|---|---|---|
| `/api/chef/spelare` | Spärrar, öppnar eller stänger för gott | `spelare.sparra` |
| `/api/chef/personal` | Bjuder in en administratör | `konto.bjud_in` |
| `/api/chef/personal/ta-bort` | Tar bort ett konto hos Scout | `konto.tabort` |

- **Sökningen** är ett vanligt formulär med ordet i adressen, `?sok=`. Den söker i visningsnamnet och användarnamnet, och lämnar högst 100. Utan ord visas de 500 nyaste. En kapad lista säger att den är det. Raden under namnet är användarnamnet när det skiljer sig från visningsnamnet, som spelaren väljer själv.
- **E-post visas aldrig.** Den som bara loggar in med e-post har raden *Loggar in med e-post*, och ett visningsnamn som är en adress maskeras. `sokSpelare` söker också i adresser, så chefen kan bekräfta en hon redan har. Personalens adress maskeras i `personalen.ts`, på servern. Två med samma namn och samma mask får längre början (`ka***@` och `ko***@`), så att *Ta bort* alltid pekar ut en enda.
- **Ett okänt id, ett felskrivet och ett som hör till personalen** ger samma 404.
- **En spärr rör aldrig pengar.** Rutten anropar `lasOmAktor` före `sattSpelarstatus`: utan den svarar rutten 503, och efteråt kan spärren och en utloggning låsa varandra. Vem som ändrade kommer ur inloggningen, aldrig ur kroppen. En insats som redan är lagd gäller, och en spelare mitt i en runda går inte att stänga för gott.
- Orsaken sparas i journalen, men visas inte än, och hjälptexten säger det: `lasJournal` kan inte läsa en enda spelares rader.
- **Frågan före *Ta bort*** följer mejlet: utan det når ingen ny länk personen, så då lovar den ingen väg tillbaka.

## Ändra ett bolag

| Rutt, alla `POST` | Gör | Rätt |
|---|---|---|
| `/api/chef/bolag` | Skapar ett bolag, med Scouts valuta | `bolag.skapa` |
| `/api/chef/bolag/[bolag]/scener` | Tar bort en scen ur bolagets lista. Spel som redan använder den fortsätter | `scen.tilldela` |
| `/api/chef/bolag/[bolag]/team` | Bjuder in, med den roll som chefen valde | `team.administrator` |
| `/api/chef/bolag/[bolag]/team/medlem` | Stänger av, släpper in, eller drar tillbaka en inbjudan | `team.lage` |
| `/api/chef/bolag/[bolag]/spel/lage` | Pausar eller öppnar ett spel | `spel.lage` |
| `/api/chef/bolag/[bolag]/spel/prova` | Kontrollen före *Ta bort*: följden och kvittot. Skriver inget | `spel.tabort` |
| `/api/chef/bolag/[bolag]/spel/ta-bort` | Tar bort ett spel | `spel.tabort` |
| `/api/chef/bolag/[bolag]/namn` | Byter bolagets namn. Adressen är kvar | `bolag.andra` |
| `/api/chef/bolag/[bolag]/lage` | Stänger eller öppnar bolaget | `bolag.lage` |
| `/api/chef/bolag/[bolag]/prova` | Kontrollen före *Ta bort bolaget*, med hindret. Skriver inget | `bolag.tabort` |
| `/api/chef/bolag/[bolag]/ta-bort` | Tar bort bolaget och alla dess spel | `bolag.tabort` |
| `/api/spelbolag/[bolag]/team` | Bjuder in en läsare. Någon roll går inte att skicka med | `team.bjud_in` |
| `/api/spelbolag/[bolag]/team/medlem` | Som chefens, men bara för läsare | `team.lage` |
| `/api/spelbolag/[bolag]/spel` | Lägger ut ett nytt spel, se nedan | `spel.skapa` |
| `/api/spelbolag/[bolag]/spel/[spel]` | Byter namn, och lägger ut en ny version när något annat är ändrat, se nedan | `spel.publicera` |
| `/api/spelbolag/[bolag]/spel/[spel]/lage` | Pausar eller öppnar spelet, se nedan | `spel.lage` |

- **Chefens rutter under `[bolag]` går genom `medBolagHosChefen`,** bolagets genom `medBolag`. Båda låser bolaget tills allt är sparat.
- **Ett bolag får en scen bara genom studions *Lägg ut*.** Ingen rutt i webben lägger till en, och `prov/scen-bara-ur-studion.test.ts` fäller den som gör det.
- **Kroppen under `[bolag]` går genom `formSist`,** och `las()` anropas inne i `medBolag`. `skyddad()` prövar annars kroppen före bolaget, och då syns det på svaret vilka bolag som finns. Kropparna står i `app/api/bolagskroppar.ts`: exakt sina fält, annars nej.
- **Adressen till ett nytt bolag** prövas av `arNyAdress` i `app/chef/bolag/nytt/adress.ts`, i formuläret och i rutten. Den nekar också namnet på en egen sida under `/chef/bolag`, räknat ur `sidor.ts`. Adressen går aldrig att ändra efteråt.
- **En inbjudan** går genom `bjudInEnGang` i `delar/inbjudan.ts`. Brevet skickas efter commit, och länken står aldrig i ett svar eller i loggen. Samma adress en gång till är ett nej, och den första länken gäller:

  | Kod | Betyder | *Skicka igen* |
  |---|---|---|
  | `inbjuden` | Inbjudan är öppen. Koden finns bara i webben, i `delar/skicka.ts` | Ger en ny länk, med rollen som inbjudan har |
  | `finns` | Personen är med eller avstängd, eller bjuden till administratör av Scout | Visas inte |
  | `inaktuell` | Någon hann skicka en ny länk sedan sidan lästes | Visas inte |

- **`igen` är inget ja eller nej,** utan numret på journalens nyaste rad när sidan läste teamet, `sedd` ur `lasTeamet`. Har personen fått en länk efter det blir svaret `inaktuell`. Annars ger två flikar två brev, och länken i det första är död.
- **Mejlet är kopplat först när nyckeln och `MEJL_AVSANDARE` är satta,** se *Inställningar*. Dessförinnan ger `mejl()` i `miljo.ts` `null`. Då sparas inbjudan, och svaret säger `skickat: false`. Sidorna läser samma `mejl()` och skickar `mejlPa` till vyn: är det falskt säger sidan det, och *Skicka igen* visas aldrig.
- **En knapp som ändrar något** använder `skapaAndring` i `delar/andring.ts`: ett anrop per klick, och låst efter ett oklart svar tills sidan har lästs om.
- **Teamet** är samma vy i båda ytorna, `delar/teamvy.tsx`. Raderna, knapparna och beskeden räknas i `delar/team.ts`, ur det som `far` tillåter, och orden står i `texter/team.ts`. `forvald: null` ger inget rollval, som hos bolaget. Den som saknar ett eget namn visas med sin maskerade adress, `a***@bolaget.example`. Den kommer ur `Medlem` i `grund/bolag`. Heter två likadant står också dagen de kom till och slutet av kontots id, i listan och i frågan före en ändring. En läsare får inte läsa journalen, och ser *Utan namn*.
- `route.ts` och det den läser är bara `.ts`, aldrig `.tsx` eller `next/*`. Annars går rutten inte att köra i [bolagsskrivning.test.ts](../../prov/klick/startat/sidan/bolagsskrivning.test.ts).

## Nytt spel

`/spelbolag/[bolag]/nytt` lägger ut ett spel i fyra steg, allt ifyllt från början: dealer, bord och bakgrund, namn och språk, och gräns. Bara administratören ser länken på *Era spel*, och sidan prövar rätten själv.

| Fil | Gör |
|---|---|
| `app/spelbolag/[bolag]/nytt/nytt.ts` | Läser valen och förvalen. `scenprovet` där svarar på om en scen får läggas ut, för sidan och för publiceringen |
| `app/spelbolag/spelval.ts` | Det som följer dealern, det som skickas, raden i lobbyn och försöken. Utan React |
| `app/spelbolag/spelval.tsx`, `valbild.tsx` | Formuläret, och bilden i ett val |
| `app/spelbolag/publicera.ts` | Enda vägen i webben till ett nytt spel och en ny version |
| `delar/lager.ts` | Filens adress. `lageradress` ger bara rätt form, så att scenen står i valen också utan lager. `bildadress` gör den till en riktig adress, se *Scenernas bilder*. Bordets scen använder `lasLager`, se *Spelbordet* |

- **Ett steg i taget, men ett enda formulär.** `STEGEN` i `spelval.ts` är ordningen. Raden överst visar det som är ifyllt i varje steg och öppnar vilket som helst. *Publicera* finns i alla steg, och skickar allt. Enter i ett fält går till nästa steg. Det sista steget visar raden i lobbyn.
- **Ett fel öppnar steget med det som ska rättas** (`stegetAttRatta`): ett namn som inte går, eller en dealer som inte längre får väljas. Vid andra fel står man kvar.
- **Ett nytt steg börjar överst och får fokus.** Länken *Välj bord.* på *Era spel* slutar med `#bord` och öppnar steget med borden. Inget steg får en egen plats i historiken, så bakåt leder alltid till *Era spel*.
- **Bakgrund, bord och namn följer dealern** tills bolaget har ändrat dem. Scenens egna skickas som `null`.
- **Nyckeln** i begäran är ny för varje försök, utom efter ett oklart svar (`okant` och `lagring`). Då är fälten låsta, och *Försök igen* skickar exakt samma begäran, så att det aldrig blir två spel. Låset släpper vid ett nej som gör utfallet känt (`AVGJORT` i `spelval.ts`). Fliken minns försöket i `sessionStorage` tills dess (`app/spelbolag/forsoksminne.ts`), så att samma val efter en omladdning får samma nyckel. Andra val, ett annat konto och ett annat bolag får en egen.
- **Gränserna** skickas som nivåns nyckel, aldrig som belopp. Sidan läser bara `@scout/spel-blackjack/kontrakt/`, aldrig `./spelbord`.
- **En dealer med flera scener** får den första som klarar prövningen. Klarar ingen den står dealern i text under raden och går inte att välja. En stillbild är märkt *Utan dealer än*.
- **Raden *Så ser det ut i lobbyn*** visar samma bild som lobbyn: scenens egen (`kortbild` i `spelval.ts`). Har bolaget valt en annan bakgrund eller ett annat bord säger meningen under rubriken att det syns först vid spelbordet. Saknas bilden står raden utan bild, som i lobbyn. Rummet till höger visar filten på bordet som är valt. Den ritade bilden, på en dator som inte klarar rummet, har alltid samma filt.
- **Lobbyn visar inte valen än,** bara scenens egen bild, och spelbordet visar bordet bara när det finns ett lager. Vid raden står att valen syns vid spelbordet. Lobbyns fråga står i `grund/publicering/lagring/lobby.ts`. Den PR som ritar valen där stryker `lobbyn.rad` och `lobbyn.egnaVal` i `texter/spelbolag/nytt.ts`.
- **Efter ett ja** öppnas *Era spel* med `?utlagt=<spelets adress>`, och överst står att spelet är öppet, med en länk till lobbyn. Sidan visar bara ett öppet spel som den själv har läst (`utlagt` i `spelen.ts`).

## Scenernas bilder

Bilden tas i studion när scenen läggs ut, hör till den versionen och ligger i det publika lagret. Webben visar den på spelets rad i `/lobby` och `/<bolag>`, och i *Nytt spel* och *Ändra spel* på dealern och på raden *Så ser det ut i lobbyn*.

- **Adressen bildas på servern,** av `bildadress` i `delar/lager.ts`, ur sökvägen och `lasLager`. Den är `null` utan lager och för en trasig sökväg. Formuläret får bara den färdiga adressen: lagrets inställningar når aldrig webbläsaren.
- **Ritningen ligger alltid under bilden,** i `Overbild` i `delar/overbild.tsx`. Saknas bilden, eller laddar den inte, syns ritningen som förut. En bild stoppar aldrig en sida, ett val eller ett spel.
- **Dealern får bilden av just den scen och version som raden har** (`scenbilden` i `nytt.ts`). En annan scen med samma dealer har ett annat rum.
- **Bakgrunderna** har sin egen bild ur lagret. **Borden är alltid ritade:** deras bild är en hel scen, och filten säger bättre vilket bord det är.
- Alla sidor får hämta lagrets bilder, se *Säkerhetsregler för skript*.

## Ändra ett spel

`/spelbolag/[bolag]/spel/[spel]` är samma formulär som *Nytt spel*, ifyllt med det som spelet har nu. `[spel]` är spelets adress, aldrig ett id. Vägen dit är *Ändra* på raden i *Era spel*, och bredvid står *Pausa* eller *Öppna*.

| Fil | Gör |
|---|---|
| `app/spelbolag/[bolag]/spel/[spel]/spelet.ts` | Läser spelets val, och det som spelet har kvar fast det inte går att välja på nytt. 404 för ett okänt spel, ett annat bolags och ett som aldrig har lagts ut |
| `app/spelbolag/spelval.ts`, `spelval.tsx` | `Andringsformular` och `skapaAndringsforsok` |
| `app/spelbolag/publicera.ts` | `andraSpel` och `bytLage`, bakom de två rutterna |
| `app/spelbolag/[bolag]/spelen.ts` | `knapparna` på raden, och `sparat`, beskedet efter *Spara* |
| `app/spelbolag/lagesknapp.tsx` | *Pausa* med en fråga, *Öppna* med ett tryck |

- **Adressen är densamma** vad spelet än heter, så en delad länk fungerar. Bordet visar det nya från nästa runda.
- **När bordet är bytt** för att passa en ny dealer står *Bordet är bytt för att passa den nya dealern.* på raden i *Era spel*, och för administratören också länken *Välj bord.* Raden får bara ja eller nej (`bordBytt`), aldrig det sparade bordets id. Är dealern borttagen visas bara *Välj en ny dealer.* Bolagets eget val ligger i versionens `ownTableDesignId` och kommer tillbaka när det passar.
- **I *Ändra spel* är *Dealerns egen* då förvald,** och bord med en annan form än dealerns visas inte. Sparas något annat än bordet ligger det egna kvar. Väljs ett bord med namn släpps det, också när det är samma som dealerns, och meningen försvinner. Rutan *Dealerns egen* visar dealerns bord med bild och namn när sidan vet vilket det är (`dealernsBord`).
- **Bara namnet ändrat** ger ingen ny version, och det orörda skickas som det är sparat. Är en sparad bakgrund eller ett sparat bord dealerns eget nu, släpps det bara med *Dealerns egen*. *Spara* öppnar aldrig ett pausat spel.
- **`revision`** är spelets, så som sidan läste det. Har någon annan hunnit före blir svaret `inaktuell`, och inget sparas.
- **Efter ett oklart svar skickas inget igen.** Formuläret låses också efter `inaktuell`, och knappen blir *Läs in igen*. På raden låses bara ett oklart svar: ett nej som visar att raden är gammal läser om listan.
- **Knapparna** syns bara för administratören, på ett spel som har lagts ut. Har Scout pausat spelet, eller tas en person bort, finns bara *Ändra*. Knapparna är ingen spärr: `sattLage` i `grund/publicering` avgör vem som får häva en paus.
- **En paus** tar bort spelet ur lobbyn och stänger bordet. Insatser före given går tillbaka, och en runda som pågår avgörs och betalas utan fler val. Det står i frågan före *Pausa*. Ändras det i spelservern ändras `lagesbyte.pausa` i `texter/spelbolag/start.ts`.
- **Efter *Spara*** öppnas *Era spel* med `?sparat=<spelets adress>`. Beskedet säger om spelet är pausat, och gäller bara ett spel som sidan själv har läst.

## Chefens kontroll

| Fil i `app/chef/` | Gör |
|---|---|
| `bolag/atgarder.ts` | Knapparna i varje läge, för ett spel och för bolaget. Ren kod |
| `borttagning.ts`, `ta-bort.tsx` | Kontrollera, visa följden, bekräfta med namnet. Samma ruta för spel och bolag |
| `bolag/hinder.ts` | Varför ett bolag inte går att ta bort, och vilka spelare som är kvar. Orden är också felkoderna, och står i `delar/skicka.ts` |
| `bolag/[bolag]/namnbyte.tsx` | Fältet med bolagets namn. Samma regler som i *Nytt bolag*, `arBolagsnamn` |
| `bolag/[bolag]/knapplas.tsx` | Låset som sidans knappar delar. Efter ett oklart svar går inget att ändra förrän sidan är läst igen. En knapp utanför `Knapplas` är alltid avstängd |
| `bolag/journalen.ts`, `bolag/journal.tsx` | Journalen, 25 rader åt gången. *Visa äldre* är en vanlig länk, `?fore=` |

- **Att stänga eller ta bort rör aldrig pengar.** Bordets klocka lämnar tillbaka en insats utan kort och avgör en given hand. Spelaren kan inte dra fler kort. [stangningen.test.ts](../../prov/hand/stangningen.test.ts) prövar det mitt i en hand.
- **Ett bolag tas bort först när det är stängt och varje eget spelarkonto är stängt för gott.** Bolagets spelare kan bara spela där, så ett saldo hade annars blivit låst för alltid. `grund/` stoppar det inte, så regeln står i `hinder.ts`, och `ta-bort` prövar den igen under bolagets lås. Är spelarlistan kapad räknas det som ett hinder. Rutan säger hur många spelare som är kvar och länkar till de tio nyaste, för *Konton* går inte att söka på bolag. Scouts spelare vid bolagets bord hindrar inget.
- **Stängt först,** för i ett stängt bolag nekar databasen nya konton. I ett öppet hade ett konto kunnat komma till mellan prövningen och borttagningen.
- **`prova` är skrivande fast den inte skriver:** kvittot ska läsas under bolagets lås. Har något ändrats sedan dess säger `ta-bort` `inaktuell`, och rutan kontrollerar om. Inget försöks igen av sig självt.
- **Ett borttaget spel eller bolag är ett läge, aldrig en struken rad.** Pengarna, händelserna och namnen står kvar, och adressen är upptagen.
- **Journalen skickar aldrig `detalj` till sidan,** utom den maskerade adressen i nästa punkt: där finns orsaker och maskerad e-post. En rad om en person säger vad som hände, inte vem det gällde. En handling som sidan inte känner till heter *Annan ändring*.
- **Den som gjorde något och saknar ett eget namn** visas med sin maskerade adress. Scouts personal läses som på sidan *Personal*. Bolagets folk och borttagna kollegor letas upp i journalens rader om inbjudningar, högst tusen rader bakåt. Ligger inbjudan längre bort står det *Utan namn*. En borttagen kollega får *(borttagen)* efter adressen, för en annan kollega kan ha samma mask.
- **Ett borttaget bolags rader** går bara att läsa på sidan för alla bolag.

## Kontrollera kortleken

Länken står vid varje spel som har lagts ut, hos chefen och hos bolaget, också för bolagets läsare. Sidan visar bordets senaste 50 kortlekar. Den som används nu går inte att kontrollera.

| Fil | Gör |
|---|---|
| `app/chef/bolag/[bolag]/spel/[spel]/kortleken/`, `app/spelbolag/[bolag]/spel/[spel]/kortleken/` | De två sidorna. Bolagets går genom `medBolag('skobevis.lasa', …)` |
| `delar/kortleken.ts` | Spelet och bordet ur databasen, `?sko=` ur adressen, raderna och svarets ord per yta |
| `delar/spelservern.ts` | Anropen till spelservern: `spelservernSvarar`, `hamtaBokkontroll` och `hamtaKortlekar` |
| `delar/kortleksvy.tsx`, `texter/kortleken.ts` | Vyn och orden, lika för båda. Bara när en kortlek inte stämmer skiljer de: chefen hör av sig till utvecklaren, bolaget till Scout |

- **Anropa spelservern i `rita`,** aldrig i det tredje argumentet: där är databasens transaktion öppen medan den svarar. Anropa den aldrig från webbläsaren: varje nej hade blivit ett fel i konsolen.
- **Anropen kastar aldrig.** En äldre, stoppad eller långsam spelserver ger *Kortlekarna går inte att läsa just nu. Försök igen om en stund*, och sidan svarar 200. Loggen får bara en fast kod.
- **Bara den egna ytans kaka följer med.** Chefens sida frågar `skobevis` och bolagets `bolagsbevis`, och spelservern prövar rätten en gång till.
- **404 är samma svar** för ett okänt spel, ett annat bolags spel och en kortlek från ett annat bord. Ett annat bolag i adressen ger 403, som på bolagets övriga sidor.
- **En kortlek i taget.** Varje svar läser spelserverns hela kedja, så fråga aldrig efter alla.
- ***Hämta underlaget*** finns bara när kortleken stämmer.
- **Taket:** spelservern läser de första 10 000 raderna i en kedja som alla bord delar, omkring 430 till 760 rundor. Efter det blir varje riktig kortlek *inte komplett*, hos alla bolag. Rättningen hör till `grund/spelbord` och `spel/blackjack`.

## Studion

Studion, `/studio`, är [ett eget projekt](../studio/LAS-MIG.md) under webbens adress. Den har egna sidor, en egen sidlista och en egen säkerhetsregel. Här finns bara vägen dit:

- **Öppen är den när `STUDIO_ADRESS` finns** och är en annan adress än `PUBLIK_ADRESS`. Annars är kortet *Utvecklare* märkt *Kommer*, länken *Till studion* på `/chef` är borta och `/studio` ger *Sidan finns inte*.
- `proxy.ts` skickar `/studio` och allt under dit. Webben svarar aldrig själv, och sätter ingen säkerhetsregel på svaret. Bara Scouts kaka följer med. Sidorna sparas aldrig på vägen, men de färdiga filerna under `/studio/_next/static/` får sparas.
- `app/logga-in/tillbaka.ts` godtar `/studio` och led av små bokstäver, siffror och bindestreck, utan sökfråga, och bara för den som har vyn *Utvecklare*. Studion prövar själv om sidan finns och om kontot får se den.
- Studions adress är ingen hemlighet och skyddar inget. Den syns i huvudet `x-middleware-rewrite` på varje svar under `/studio`, också för den som är utloggad. Skyddet är studions egen prövning av varje sida.
- **Stegen i `/visning/studio` står kvar** tills respektive steg är byggt i studion. Studions egna sidor säger bara vad steget ska göra, och på webben finns de först när `STUDIO_ADRESS` är satt.

## Rutter

Varje `route.ts` är `oppen` eller `skyddad` och har en `rutt.ts` bredvid sig med väg, metod och skydd. `prov/rutter.test.ts` jämför dem, och klickprovet kör varje rutt mot varje sorts konto.

## Lobbyn

`/lobby` har två steg, spelbolag och spelbord. `/<bolag>` har ett, och nämner aldrig ett annat bolag. Båda visar bara det som publiceringen svarar, och har inga egna regler om vad som hör ihop.

| Fil i `app/lobby/` | Gör |
|---|---|
| `katalog.ts` | Läser och prövar svaren, och bildar länken till spelbordet. Kastar aldrig: läget är *klar*, *saknas*, *fel* eller *stängd* |
| `lobbyval.ts` | Valet, som ligger i adressen: `/lobby?bolag=…&bord=…` och `/<bolag>?bord=…` |
| `lobbyskal.tsx` | Bilden bakom, den stora rubriken och sidfoten, och skärmarna när det inte finns något att välja |
| `steg.tsx`, `last-steg.tsx` | Stegen i Scouts lobby. Det låsta säger vad som ska väljas först, och är ingen länk |
| `bolagslista.tsx`, `spelbordslista.tsx`, `ditt-val.tsx` | Korten, och *Ditt val* längst ner när ett spelbord är valt |

- **Ett val är en vanlig länk.** Allt ritas på servern, så bakåtknappen och en delad länk fungerar, och den enda egna koden i webbläsaren är *Logga ut*.
- **Ett enda val är förvalt,** men startar aldrig spelet. Pekar adressen på något som inte finns väljs inget i stället.
- **Tomt, fel, trasig länk och stängd är fyra olika besked.** Går en läsning sönder visas aldrig en halv lista. Saknas en inställning är `/lobby` *inte öppen än*, och `/<bolag>` svarar *Sidan finns inte*: då kan inget bolag ha en lobby. Loggen får namnet på det som saknas, aldrig värdet, en gång per process tills något ändras (`saknadeMedLogg` i `miljo.ts`, samma rad som hälsans). Next ger sidorna och rutterna var sin kopia av `miljo.ts`, så det som är loggat ligger i `globalThis`.
- **Går lobbyn inte att läsa svarar sidan 500,** och beskedet och huvudet visas som vanligt. Tomt och *inte öppen än* är 200. Next har ingen egen väg till en 5xx för en sida, så `Felstatus` i `delar/felstatus.ts` låter ritningen på servern gå sönder innan något har skickats, och webbläsaren ritar beskedet. Utan skript är sidan då tom. Utöver raden om orsaken skriver Next en egen i loggen. Next ritar en trasig sida två gånger, så det som sidan läser ligger i `perBegaran` och inte i Reacts `cache`: då blir det ändå en läsning och en rad.
- **Bolagets lobby läser databasen vid varje besök,** i en enda fråga, och inget minns svaret. En adress i rätt form utan öppet bolag kostar också en fråga, och fel form ingen. Webben går i flera processer som inte delar minne, så ett sparat nej hade gömt ett bolag som just skapats eller öppnats, i en process och inte i nästa. Det chefen eller bolaget ändrar syns därför vid nästa besök: ett bolag som skapas, öppnas eller stängs, och ett spel som pausas. `/lobby` och hälsan läser också alltid databasen.
- **Ingen `loading.tsx` här.** Då skickas *Sidan finns inte* med 200 i stället för 404.
- **Saknar scenen en bild** visar rummet i stället ett bord med en egen filt. Färgen räknas ur spelbordets adress i `delar/dukning.ts`, och ingen person ritas.
- En sida i `SIDOR` går alltid före ett bolag med samma namn.
- Huvudet är `delar/spelarhuvud.tsx`. `delar/spelare.ts` läser namn, språk och saldo, och frågar aldrig databasen utan spelarens kaka. `lasVem` där ger också sidans språk: profilens för den som är inne, annars webbläsarens. Fliken och sidan delar den läsningen. `delar/spelarmeny.ts` ger bara val vars sida finns. `lobbyskal.tsx` skickar in *Logga ut*, som bara en inloggad ser.

## Profil och historik

`/profil` och `/historik` är spelarens egna. Båda ritas i `Spelarsida` i `delar/spelarsida.tsx`, med samma huvud som lobbyn, och läser `lasSpelaruppgifter` i `app/profil/spelaruppgifter.ts`.

- **Ingen läsning tar en spelares id.** Allt följer kontot som är inne, med `egetBevis`. Utan inloggning går man till `/logga-in` och sedan tillbaka till sidan.
- **Webben räknar inga pengar.** Saldot, summorna och rundorna kommer ur `@scout/grund-planbok/rapport`, i samma läsning, så att de är ur samma ögonblick. `visaHistoriken` i `app/historik/historiken.ts` gör dem till text och väljer bara *Vinst*, *Förlust* eller *Lika* efter tecknet på `netto`.
- **Det som inte går att läsa blir ett streck, aldrig 0.** Saknas summorna står *Kunde inte läsas*, och då säger sidan inte heller *Inga rundor än*.
- **Varje rad har sin egen valuta.** Två valutor läggs aldrig ihop.
- **Ett spel som saknas i svaret från `lasSpelnamn`** heter *Borttaget spel*. Raden och beloppen står kvar.
- Listan har de 50 senaste rundorna, och sidan säger till när det finns äldre. Summorna gäller alla. Tiden är svensk.
- **På en telefon syns den senaste rundan i första skärmen.** Före listan står bara *Spelade rundor* och *Resultat*, och resten av *Totalt* ligger bakom *Visa mer*. Klickprovet mäter det i 390 x 664. Saldot står i huvudet och inte en gång till på sidan.
- **Hemmet:** en spelare hos ett öppet bolag har bolagets namn i huvudet, och *Till lobbyn* och *Logga ut* leder till bolagets lobby. Scouts egna spelare, och den vars bolag inte är öppet, får `/lobby` och startsidan. Det avgörs av `oppetBolag` och `hemmet`.
- **Att spara profilen** är `PUT /api/spelare/profil`, med exakt `visningsnamn` och `sprak` i kroppen. Ett id eller ett saldo i kroppen är ett nej. Det som händer bakom *Spara* ligger i `app/profil/spara.ts`, utan React.
- Orden står i `texter/spelare/historik.ts` och `profil.ts`. Startsidan, felsidorna och beskeden vid bordet följer än webbläsarens språk.

## Spelbordet

`app/[bolag]/[spel]/[spelbord]/` öppnar bordet. Servern läser allt ur adressen: webbläsaren skickar aldrig bolag, spel, version eller scen.

| Steg | Prövar | Nej ger |
|---:|---|---|
| 1 | Adressen, i `fore`, före kontot | 404. Ett gammalt namn ger 308 till det nya. Saknas en inställning blir det 404 |
| 2 | Inloggningen, i `skyddadSida` | `/logga-in`, och tillbaka till bordet |
| 3 | Adressen igen, och att spelet är öppet nu | 404 |
| 4 | Kontot mot bordets bolag, med `provaSpelartilltrade` | *Ditt konto gäller inte vid det här bordet*. Är spelarens eget konto stängt står det i stället |
| 5 | Bordets id | 404 |

- Steg 3 till 5 ligger i `bordsstart.ts`, som tar källorna som argument. `prov/bordssida.test.ts` prövar varje nej utan databas. Tabellen av nej står i `prov/bordskallan.ts`, och rutten nedan prövas mot samma.
- **Okänt, pausat, borttaget och fel form ger samma sida,** `not-found.tsx`. Inget nej bär bordets id.
- **Ett lagringsfel är aldrig 404.** `slaUppAdress` säger *saknas* också när databasen inte svarar, med felet som orsak. `ellerSaknas` läser orsaken, och då visas *Något gick fel*.
- Ingen `loading.tsx` här heller, av samma skäl som i lobbyn.
- Bordet och raden under det är på spelets språk, beskeden på besökarens.
- `bordet.tsx` väljer klienten ur `spelklienter.ts`. **En ny speltyp är en rad där**, med `lazy`, så att ett bord bara hämtar sitt eget spel. `prov/spelklienter.test.ts` jämför raderna med speltyperna och med mapparna `spel/*/klient`.

**Scenen bakom bordet**

- `lasBordsstart` ger spelets bolag, spelets version, scenens id, version och bolagets val av bakgrund och bord (`Scenval`). De stannar på servern: bara det färdiga `Scenpaket` går till webbläsaren, med scenen, filmdealerns klipp och spelarens lista.
- **`lasScenpaket` i `scenpaket.ts` är den enda vägen till scenen,** för sidan och för rutten. Den läser i egna transaktioner, efter prövningen av spelaren. Anropa den aldrig i den läsning som prövar: där fäller ett fel allt.
- `bordsscen.ts` läser scenen, och klippen i **scenens låsta version** av filmdealern med `lasScenklipp` ur [filmklippen](../../innehall/filmklipp/LAS-MIG.md#lagringen). Båda i samma läsning.
- **`scen: null` är platt bord,** och bordet går att spela som vanligt. Det blir det utan lager (då ställs ingen fråga), när scenen inte går att visa och när en filmdealer inte har ett enda klipp kvar. **Faller läsningen, eller tar den mer än 2 sekunder, ger `lasScenpaket` `null`** och en rad i loggen. Sidan öppnar då platt, och ett bord som redan är öppet behåller sin scen.
- **Faller bara listan under *Mer*** ger `lasScenpaket` också `null`: rutten hade annars bytt spelarens val till förvalet. Sidan skickar `utanLista` och får scenen utan menyval.
- `lasLager` i `delar/lager.ts` säger var filerna ligger, ur `FILVARD` eller `FILVAG`. Bara filer i det publika lagret får en adress.

**En ny scen mitt i besöket: `GET /api/spelare/scen?bord=<id>&version=<nr>`**

- Bordet frågar när spelservern säger en annan version av spelet än den som paketet har. Klienten avgör när den nya scenen visas: aldrig mitt i en runda.
- **Spelaren prövas som på sidan,** i samma funktion, mot spelet som det är nu. Bolaget, spelet och scenen läses ur bordet. Sist läses den version som frågan gäller. En äldre version än den aktuella går bra: den som öppnar sidan mitt i en runda får den nyaste scenen av sidan, och hämtar här den som rundan spelas i.
- **Varje nej är samma 404:** ett okänt bord, ett annat bolags bord, ett spel som är pausat eller borttaget, ett stängt konto och en version som är högre än den aktuella. Svaret säger alltså aldrig att bordet finns. Utloggad får 401. En fråga utan `bord` eller `version` är 422, innan något bord läses. Ett lagringsfel är 503, aldrig 404.
- Svaret är 200 med ett `Scenpaket`, eller med `null` när scenen eller listan inte gick att läsa just nu. Nästa insatsfönster frågar igen.
- `hamta-scen.ts` frågar från webbläsaren och ger `null` vid varje nej, fel och svar för en annan version. Då behåller bordet sin scen.

**Spelarens val av bakgrund och bord**

- `bordsval.ts` läser listan efter scenen, med `lasBolagsval` för **spelets bolag**: aldrig spelarens, och aldrig något ur webbläsaren. Scouts spelare får alltså samma lista som bolagets egna.
- Ut går bara id, namn och utseende. Dealrar, scener och bolag stannar på servern. Vad spelaren har valt vet servern inte: det sparas i webbläsaren, och klienten slår upp det i listan.
- **Förvalet står först:** det som scenen redan visar. Har bolaget inte kvar det står det ändå först, och bakgrunden har då namnet `null`.
- En platt bild och ett bord med en annan form än scenens är inte med. Scenen kan inte byta till dem. Två bord med samma filt, tryck och trä är ett val: det första.
- Listan är densamma för en docka och en filmdealer.
- **`lista: null` är inget menyval.** Det blir det utan lager, scen, dealer eller bordets fil (då ställs ingen fråga), och när varken bakgrund eller bord har två val. Faller läsningen, eller tar den mer än 1 sekund, är hela svaret `null`, med en rad i loggen.

## Inställningar

| Namn | Till | Om det saknas |
|---|---|---|
| `WEBB_DATABAS_URL` | Databasen, med rollen `webb` | `/logga-in` säger *Inloggningen är stängd*, `/lobby` är *inte öppen än*, och inget bolag har en egen lobby. En inloggad får *Något gick fel*. Resten fungerar |
| `PUBLIK_ADRESS` | Webbens egen adress | Som ovan, och hälsan säger `klar: false` |
| `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` | Vägen till spelservern | Produktionens bygge stannar, se nedan. Annars saknas bara spelet |
| `INGRESS_LAGE` | `lokalt` när webben och spelservern går på den egna datorn, se [ingressen](../../grund/ingress/LAS-MIG.md). Sätts aldrig i molnet | Som vanligt: bara adresser på nätet godtas |
| `FILVARD` | Det publika lagrets värd, utan `https://`, samma som i studion. Bordets scen hämtar sina filer där, och korten sina bilder | Bordet är platt och korten ritade. Ett trasigt värde räknas som inget |
| `FILVAG` | En väg på den egna adressen i stället för lagret, till exempel `/lokala-filer/publikt`. Gäller bara när `INGRESS_LAGE` är `lokalt`, och bara utan `FILVARD` | Som ovan |
| `STUDIO_ADRESS` | Studions egen adress, med `https://` och utan snedstreck sist. Sätts sist, när studion svarar | Studion är inte öppen. Resten fungerar |
| `MEJL_NYCKEL`, `MEJL_AVSANDARE` | Mejlen med länkar: nyckeln till mejltjänsten och adressen de kommer från, en ren adress på en domän som är godkänd där. Bara i produktionen | Inget mejl går iväg, och resten fungerar. Detsamma gäller när en av dem är trasig. *Glömt lösenordet?* svarar som vanligt, och loggen får en rad utan namn, adress och kod |
| `RESEND_API_KEY` | Nyckelns gamla namn. Läses bara när `MEJL_NYCKEL` saknas eller är tom | Som ovan, om `MEJL_NYCKEL` också saknas |

- **Inloggningen kräver de två första, i webbens miljö på servern.** `PUBLIK_ADRESS` ska vara exakt den adress som besökaren använder, med `https://` och utan snedstreck sist. Är den en annan svarar inloggningen nej fast hälsan är grön. Databasen ska ha schemat och Scouts första konto.
- **Nyckeln har två namn, avsändaren ett.** I produktionen står nyckeln kvar under sitt gamla namn: plattformen lämnar inte ut värdet och låter inte namnet bytas. `lasMejl` i `mejl.ts` läser `MEJL_NYCKEL` först, och den går alltid före, också när den är trasig. Avsändaren läses bara ur `MEJL_AVSANDARE`. Utan den skickas inget, vilket namn nyckeln än har.
- **På den egna datorn skickas aldrig något mejl.** Startprogrammet tömmer mejlets tre inställningar och tar emot breven i stället: `lokalBrevlada` i `mejl.ts` skickar länken till den process som startade webben, och den skriver ut den. Den finns bara när `INGRESS_LAGE` är `lokalt`, adressen är `http://localhost` och `VERCEL` saknas. `mejl()` är ändå `null` där, så en inbjudan säger att inget mejl gick iväg.
- **Det lokala läget** väljs i `ingress.ts`, inte i `miljo.ts`, för proxyn läser inte den filen. Next kör varje bygge som `production`, också på den egna datorn. Därför tar proxyn bort just `NODE_ENV` innan den frågar ingressen. Alla andra tecken på molnet gäller: med ett enda av dem är spelet stängt, och loggen säger `ingress_ogiltig INGRESS_LAGE`.
- På Vercel ska `VERCEL` vara synlig för programmet. Annars är besökarens adress okänd, och alla delar samma tak för antalet försök.
- **Byggspärren:** med `VERCEL_ENV=production` stannar bygget när en av de två till spelservern saknas eller är tom, och den förra utläggningen ligger kvar. Felet säger bara namnet. `byggkrav.ts` prövar det, och `next.config.ts` anropar den bara när Next bygger.
- I alla andra lägen behövs inget av dem för att bygga eller starta. Av de öppna sidorna läser bara lobbyn och inloggningen dem.
- `GET /api/halsa` svarar 200 med `klar`, också utan inställningar. Namnet på det som saknas står bara i loggen.
- **Går lobbyn inte att läsa svarar hälsan 503 med `lobby: 'fel'`,** och loggen får raden *Lobbyn kunde inte läsas* med felets kod. Lobbyns egna sidor svarar 500. Låt ändå övervakningen läsa hälsan: den säger vad som är fel. Hälsan läser listan över bolag och det första bolagets spelbord ur databasen vid varje anrop. Ett fel som bara gäller ett annat bolags lobby står i loggen, när någon öppnar den. En stängd lobby, utan inställningar, är `stangd` och inget fel.
- Hälsan svarar på varje adress, också ett förhandsbygge eller `127.0.0.1`: rutten har valet `varjeVard` i `oppen()`. Alla andra rutter, och skyddade sidor för den som har en kaka, svarar bara på webbens egen adress: `PUBLIK_ADRESS`, annars plattformens adress för produktionen, annars `localhost`. Öppna sidor prövar inte värden. Ett 200 från hälsan visar därför inte att webbens adress är rätt inställd. Det visar en inloggning.
- `klientadress` i `miljo.ts` tar adressen bara ur det huvud som plattformen själv sätter, aldrig ur `x-forwarded-for`. Annars är den okänd.

## Säkerhetsregler för skript

- `proxy.ts` sätter `Content-Security-Policy` på varje svar utom studions, med en ny nonce varje gång. Reglerna räknas ut i `visning/utseende/csp.ts`. Lägg aldrig en till i `next.config.ts`: där står bara de fyra andra säkerhetsrubrikerna.
- Bara ett spelbords adress får kanalens värd i regeln, `wss:` till värden i `PUBLIK_ADRESS`: äldre Safari räknar inte in den i `'self'`. Regeln hör till sidan som laddades, så gå till ett bord med en vanlig länk, aldrig med Nexts `Link`.
- Bara ett spelbords adress får det som 3D behöver (`blob:` och `'wasm-unsafe-eval'`) och får hämta filmer och 3D-filer ur lagret, och bara när `lasLager` ger ett lager.
- Alla andra sidor får hämta bilder från lagrets värd, och inget annat. Regeln hör till sidan som laddades och följer med genom `Link`: fick bara sidorna med bilder göra det stoppades bilderna för den som kom dit från en annan sida. Undantaget är `/logga-in/valj-losenord`, som har en hemlig kod i adressen. Därifrån går bara vanliga länkar.
- Next sätter noncen på sina egna skript, och det går bara när sidan ritas per anrop. Därför läser layouten, `oppenSida` och `skyddadSida` huvudena. Bygget ska inte märka någon sida som statisk.
- Ett eget `<script>` utan nonce stoppas. Stilar får skrivas direkt, för dialogen och rullistan gör det.
- `frame-ancestors 'self'` hindrar en annan sajt från att visa våra sidor i en ram och lura någon att trycka på knapparna.

## Osparat arbete

En sida där man kan ändra något frågar en gång innan man lämnar den. `delar/osparat.ts` håller reda på när, och sidan ritar frågan med `Bekrafta`:

```tsx
const { fragar, lamna, stanna } = useOsparat(andrat);
<Bekrafta oppen={fragar} onJa={lamna} onAvbryt={stanna} … />
```

- Länkar fångas av sig själva, också Nexts egna och menyns länk till sidan man står på. Ett hopp till en plats på sidan (`#`) ger ingen fråga. Webbläsarens bakåt och framåt ger samma fråga. Stängs fliken eller laddas sidan om frågar webbläsaren med sin egen ruta.
- *Logga ut* i sidhuvudet: anropa `useFragaForeUtloggning(provaLamna)` bredvid. En annan knapp som lämnar sidan frågar själv: `if (provaLamna(lamnaSidan)) lamnaSidan();`
- Byter sidan själv adress efter att ha sparat: anropa `slapp()` först.
- Ligger sidan kvar efter *Lämna* eller `slapp()`, till exempel för att utloggningen misslyckades: anropa `aterstall()`. Annars är vakten avstängd.

`app/spelbolag/spelval.tsx` är förlagan.

## Förhandsvisningen

`/visning` visar hur sidorna ska se ut, innan de finns på riktigt: studions fem steg. Allt är påhittat och ligger i `texter/visning/exempel.ts`, och studions uppgifter i `app/visning/studio/pahittat.ts`. Bandet i `app/visning/layout.tsx` säger det på varje sida.

- **En regel:** en scen är dealer, bord och bakgrund ihop, med namn och bild. Delarna väljs i studions *Grå studio*, och följer med i adressen till steg 5 (`app/visning/scen.ts`).
- Visningen läser aldrig `grund`, anropar inte nätet och sparar inget. `app/visning/prov/visning.test.ts` följer varje import från visningen och ramen runt den och fäller det, hur djupt det än ligger. Därför kan visningen inte använda `Skal`, som når utloggningen. Enda undantaget är *Logga ut* i `app/forbidden.tsx`, som bara en skyddad sida kan visa.
- **Den PR som bygger en riktig sida stryker sitt exempel här**, med text och prov. Med den sista går också `app/visning/`, `texter/visning/` och länken på entrén.

## Kommandon

| Kommando i den här mappen | Gör |
|---|---|
| `npm run dev` | Startar sidan lokalt |
| `node prov/klick/start.ts`, i roten | Bygger och startar webben med en egen databas och två provkonton, se [prov/klick](../../prov/klick/LAS-MIG.md) |
| `npm run typer` | Typkontroll; behöver inget bygge först |
| `npm run bygg` | Bygger sidan med Turbopack och prövar att klasserna ur utseendet och spelens klienter kom med |

- Tailwind slås på i `postcss.config.json`. Stilfilen ligger i utseendet och läses i `app/layout.tsx`. `@tailwindcss/postcss` här och `tailwindcss` där ska ha samma version.
- `next build` kan skriva i `tsconfig.json` om något som Next kräver saknas. Checka in ändringen i så fall.

## Vercel

[vercel.json](../../vercel.json) i roten har två tjänster: webben och [realtidskanalen](../../tjanster/realtidskanal/LAS-MIG.md). Bara `main` byggs. Först väljs `/shared-room/`, och allt annat går till webben.

Vercel kör installationen i tjänstens mapp, medan låsfilen ligger i roten. npm letar sig upp till roten. Webben behöver också rotens TypeScript, därav `--include-workspace-root`.

**Båda tjänsterna har samma `installCommand`, med båda paketens namn efter `--workspace`.** Tjänsterna byggs efter varandra i samma kopia och delar `node_modules` i roten, och `npm ci` tömmer den mappen. Installerar den sista tjänsten bara sitt eget försvinner den förstas paket innan Vercel packar den. Felet kommer efter bygget och ser ut så här: `ENOENT ... node_modules/@scout/grund-ingress`. En ny tjänst läggs till i kommandot på alla tjänster. `npm run form` fäller ett kommando som avviker.

**Reservväg.** Hittar installationen inte låsfilen, sätt `cd ../.. &&` först i båda tjänsternas `installCommand` och behåll resten. Då körs samma installation från roten:

```text
cd ../.. && npm ci --ignore-scripts --include-workspace-root --workspace @scout/ytor-webb --workspace @scout/tjanster-realtidskanal
```
