# Rörelsescheman

Ett rörelseschema säger vilket klipp som fyller var och en av dealerns handlingar. `standard-1` är schemat för blackjack.

| Dörr | Ger |
|---|---|
| `./format` | `Ankarnamn`, `Klippmal` och `Moment` (en sak dealern ska göra, med mål, ankare och tider). `Schemarad`: ett klipp på en väg. `Kedjebit`, `Uppgift` och `Klipptider`. För klippvalen: `Klippkort`, `Klippref`, `Klippuppgift`, `Kortkrav`, `Besked`, `Valrad`, `Kortrad`, `Visatforval`, `Aterstalld`, `Klippfoljd`, `Borttagning`, `Borttagen` och svaren. För val vars klipp är utbytt: `Vilandeval`, `Flyttforslag`, `Overflytt` och `Overflyttsvar`. För det som låses: `Granskning`, `Kartklipp`, `Kortbrist` och `Schemasvar` |
| `./blackjack/standard-1` | `STANDARD_1`, `FORSTA_RADERNA`, `standardUr(lista)`, `listansRad(id)`, `KRAVDA`, `HANDLINGARNAS_MAL`, `STAMNINGAR` och `BORDETS_TIDER`. Läser hela paketlistan, så webbläsaren ska inte hämta den |
| `./kontroll` | `provaSchema`, `uppgifter`, `saknas`, `ospelbara`, `forLanga`, `vagen`, `uppgiftnyckel` och `hogstMs`. För klippvalen: `passar`, `nyttVal` och `arUppgift`, samma regler på skärmen och servern. `arStamning`: är ordet en av spelets stämningar? |
| `./urval` | `urvalet`: dealerns val och direktiv lagda över en lista. `provaUrvalet`: bristerna som valen ger. `radenGarAttValja`: regeln bakom `Kartklipp.garAttValja`. `eftertradaren`: vilket klipp som blir förval när ett annat tas bort. `klippnyckel`: två likadana är samma klipp. Ren kod, också för webbläsaren |
| `./lasbar-rad` | `lasbarRad` och `tolkaRad` |
| `./rorelse-id` | `rorelseId(rad)`: id:t som radens rörelse har i databasen. Når aldrig webbläsaren |
| `./lagring` | `lasKlippval`, `kortkravet`, `sparaKlippval`, `aterstallKlippval`, `taBortKlipp`, `sparaDirektiv`, `lasVilande`, `flyttaOverValen`, `HOGST_FORSLAG`, `frysSchema`, `frysDealernsSchema`, `lasDealernsRorelser`, `schematFinns` och `paketlistan`, som rollen `studio`, och läsningen `lasListansRorelser`, också som `dealerworker`. Når aldrig webbläsaren |

- Mappen läser aldrig `spel`. Speltypen fyller i sina handlingar: `Moment<Handling>`. Vilka mål en handling har står i speltypens `kontrakt/handlingar.ts`.
- Ett moment bär bara kortets dragnummer, aldrig valören.
- Ankaret `A3`, handen vid ett lagt kort, står kvar tills ägaren har svarat på fråga 7 i målbilden.

## standard-1

- **Räknas ur `lista.json`** i [innehall/rorelser](../rorelser/LAS-MIG.md) och skrivs aldrig för hand.
- **En väg** är handling, mål, från och till. Varje väg har högst ett förval, och varianter byts bara inom vägen. En variant ska ha samma version av båda ankarna som förvalet.
- **Först varje korts hela giv, från skon till skon:** draget, kortet och vägen hem. Går filmen förbi skon kapas den där. **Sedan en rad per tolkad film,** också delarna.
- **En rörelse hittar sin rad på sitt id.** `rorelseId` räknar det ur vägen och filmernas avtryck, och `listansRad(id)` svarar raden eller `null`. En gammal rörelse vars film är utbytt får alltså `null`, också när en ny film på samma väg har samma ankare och är lika lång. Sök aldrig raden på väg, version och rutor: då får den gamla rörelsen den nya filmens spår.
- **Räkningen ändras aldrig.** Id:na står i databaser och i låsta scheman. Samma räkning finns som `fastId('rorelse', …)` i `innehall/scener`, som den här mappen inte får läsa, och ett prov där jämför dem. Ankarnas versioner och rutorna räknas inte in.
- **Nivån är filmens.** En parkerad film får nivå 4 och är bortvald. Den andra filmen på samma väg är också bortvald. En film utan handling får ingen rad.
- **En delning från en annan hand än den närmast före får ingen rad.** En väg, rörelsens id och databasens nycklar har bara plats och målhand. En egen rad hade alltså kunnat bli förval i den vanliga delningens ställe och ta kortet från fel hand. Den finns i listan och i grafen, och får sin rad när databasen har en kolumn för källhanden. Regeln är `arAlternativ` i [innehall/rorelser](../rorelser/LAS-MIG.md#handen-som-en-delning-tar-kortet-från).
- **`KRAVDA` ägs av kontraktet.** `spel/blackjack/prov/standard-1.test.ts` faller när den skiljer sig från `HANDLINGAR.kravs`. `provaSchema` nekar en rad vars `kravs` säger något annat, och `ospelbara` läser bara `KRAVDA`. Samma prov spelar hela rundor och skriver ut dem som läsbara rader.
- **`HANDLINGARNAS_MAL` ägs också av kontraktet:** varje handling, också dem utan klipp i listan, med målet den ska ha och får ha. Samma prov faller när de skiljer sig.
- **`BORDETS_TIDER` ägs också av kontraktet**, i `RORELSETIDER`. Samma prov faller när de skiljer sig. Den som låser ett schema utanför `spel` läser dem här.
- **`FORSTA_RADERNA`** är det som en docka får först: varje korts hela giv från skon till skon för hand 1 och dealern, allt annat som krävs, och `fran-skon`. Delning, försäkring, svep och pek är inte med.

## Täckning och tider

- `uppgifter` är förvalens mål för hand 1 och för det som inte har någon hand. Hand 2 till 4 finns bara efter en delning och krävs inte.
- En lucka nekar bara att scenen läggs ut. Den ändrar aldrig vilka kort som delas.
- `ospelbara`: krävda uppgifter som inte går att spela från vilan och tillbaka dit med schemats egna förval, och varje annat förval som inte har någon väg hem till vilan, för alla händer. Att det som inte krävs inte går att nå är ingen brist, för då spelas det aldrig. `fran-skon` krävs inte i kontraktet, men utan den blir handen stående vid skon, så ett schema med kort behöver den. Bara `frysSchema` prövar det, för rollen `webb` får inte läsa ankarna. Tillsammans med `saknas` i `provaScen` stoppar det en scen där en grundrunda stannar.
- `forLanga`: en giv som slutar vid skon eller i handbytet ryms i `kortMs`. Vägen till skon, vändningen och delningen ryms var för sig i `ledMs`. En bortvald rad räknas inte.

## Den läsbara raden

`<STADIUM> <från>-<placering>-<till>[-<ord>]`, till exempel `GIV A2.3-P2H1C1-A2.3-tappa-kort`. Den är ett namn för människor, aldrig en nyckel.

- Stadiet är ett argument, för speltypens kontrakt äger det. Raden skriver det med stora bokstäver, så den som visar raden skickar ordet med å, ä och ö.
- Riktningen skrivs inte och kommer inte tillbaka.
- Ett ankare med bindestreck, eller ett som ser ut som en placering, nekas.

## Klippvalen och direktiven

Valet hör till klippet och direktivet till kortet, i var sin tabell. Kortet är handling, mål och de två ankarnas namn. Därför står direktivet kvar när klippens filer byts.

| Dörr | Gör |
|---|---|
| `lasKlippval(db, dealerId)` | Alla kort och val, också vilande, tillbakadragna och raderade. Avtrycket är minnet av ett klipp som är borta |
| `sparaKlippval(tx, ny, lasFilm)` | Ett val, en flytt (samma sak med ett annat `kort`) eller ett bortval. `lasFilm` skickas in, för `innehall/filmklipp` kommer efter den här mappen |
| `aterstallKlippval(tx, { dealerId, rader }, lasFilm)` | Ångra: en eller två rader blir som de var, alla eller ingen |
| `taBortKlipp(tx, val, { film, kartan })` | Drar tillbaka ett klipp eller raderar det för gott, och flyttar förvalet. `kartan` är `lasDealernsRorelser` eller `lasDealernsFilmklipp`, läst under låset |
| `kortkravet(kort, klipp, pa)` | Det som kortet kräver av klippet, till `passar`. Ren kod, utan anslutning. `pa` är kortets klipp ur `Kartklipp` |
| `sparaDirektiv(tx, ny)` | Hela direktivet på ett kort: beskrivning, stämning och lugn |
| `lasVilande(db, { dealerId, lista })` | Valen som inte spelas längre, med kortet, klippet som låg där, klippen som ligger där nu och ett förslag. Skriver inget |
| `flyttaOverValen(tx, { dealerId, lista, forslag })` | *Flytta över valen*: varje förslag, alla eller inget |

Dörrarna som räknar mot paketet tar dagens lista som sitt sista argument, med paketets som förval. Bara proven ger en annan, byggd med `paketlistan(rader)`.

- **Låsen:** personens delat, om dealern har en, och sedan dealerns ensamt. Allt annat läses efter dem. Fick dealern sin person under väntan blir svaret `inaktuell`. Raderas personen nekas allt: databasen släpper igenom en ändring ända tills raderingen är klar, så det prövas här.
- **`franHand` i målet är handen som en delning tar kortet från,** bara när det inte är den närmast före. Fältet står i spelets moment. Ett schema, ett val och en beställning med det nekas: databasen har inget fält för det än, och raden hade sparats som den vanliga delningen.
- **Handling och ankare är aldrig fri text.** Raderingen av en person tömmer beskrivning, stämning och slutord, men inte dem. Ett kort i en begäran ska därför finnas i `STANDARD_1`, vara en av spelets uppgifter (`arUppgift`) mellan två av listans ankare, vara klippets eget eller redan ha en rad hos dealern. Annars `saknas`. Ett hål som listan saknar klipp för går alltså bra, till exempel väntan vid skon.
- **En annan dealers rörelse ger `saknas`,** vid varje skrivning och också när raden redan finns. Databasen prövar det bara när dealern har en person, och aldrig i efterhand.
- **Ett förval per kort.** Ett nytt gör det gamla till variant, också ett som inte gäller.
- **Ett förval gäller** bara när raden är kvar, inte vilar, har källans avtryck i dag och, för film, har `kanSpelas`. Det är samma regel som i `urvalet`, så servern och kartan säger samma sak. Ett som inte gäller ställer inga krav på det nya och låser inte kortet, till exempel efter ett nytt rörelsepaket.
- **Förval och variant kräver `passar`,** `bortvald` går alltid. Kravet räknas av `kortkravet`, på servern och för kartan. Dockans ankarversioner kommer ur `STANDARD_1`. Finns kortet inte där, och för filmen, kommer de och kameran ur det andra klippet på kortet som är förval med en egen rad som gäller. Listans förval utan rad ställer inga krav. Räkna på servern och skicka bara beskeden till webbläsaren.
- **Ett kort får bara lysa för ett klipp med `garAttValja`** i `Kartklipp`. Då tar servern emot varje kort där `passar` är tomt. Är det falskt nekar servern förval och variant på varje kort med `inaktuell`, fast `passar` inte säger något: raden är tillbakadragen eller raderad, källan är utbytt eller filmklippet är underkänt. En rad som vilar går att välja.
- **Avtrycket** är filens. Paketets rörelser delar listans fil, så där är det filmens, eller SHA-256 av kedjans bitar. Finns rörelsen inte i dagens lista, eller har klippet ett annat avtryck än raden, blir svaret `inaktuell`. Vad som då händer med valet står under [Ett nytt paket](#ett-nytt-paket).
- **Ett underkänt filmklipp** går bara att välja bort. Förval, variant och ändrade texter på ett val som spelas ger `inaktuell`. `lasFilm` svarar med `underkant` och `kanSpelas`. Det andra är falskt också för ett klipp som är spärrat eller har en annan kamera eller bordsform än dealerns version.
- **`val: null`** skriver listans val på listans kort, och `bortvald` för ett klipp som listan saknar. Listans förval blir variant när kortet har ett annat förval som gäller.
- **Samma begäran igen** ger `oforandrat` med raden som den är, också med en gammal revision. Annars ger en gammal revision `inaktuell`.
- **`visatForval`** är förvalet som skärmen visade på kortet som klippet hamnar på. `null`: kortet hade inget, och då får inget annat klipp gälla som förval. Ett klipp och dess revision: inget annat får gälla, och raden ska ha samma revision, eller `null` när förvalet är listans och saknar rad. Annars `inaktuell`. Utelämnat prövas inget. Klippet självt är aldrig ett annat förval.
- **Ordningen** är `oforandrat`, klippets revision, `visatForval` och sist `passar`. Ett omförsök från en gammal skärm är alltså ofarligt, och en krock sägs före ett klipp som inte passar.
- **Ångra:** svaret bär varje ändrad rad före och efter, klippet först. Ge `aterstallKlippval` raderna som de var, med alla fält, kortet och revisionen som raden fick. Är `fore` null, se nedan.
- En variant på ett kort utan förval sparas. `provaSchema` nekar den när schemat fryses.
- Ett fel ur databasen byts mot ett utan värden, för det kan bära texten ur raden.

### Ångra som allt eller inget

`aterstallKlippval` prövar allt under dealerns lås före första skrivningen. Ett nej på en rad är ett nej för båda. Svaret är som för ett val, med varje rad i begärans ordning.

| Svar | När |
|---|---|
| `oforandrat` | Varje rad är redan som begärt, också med gamla revisioner |
| `inaktuell` | En gammal revision, en raderad rad, ett klipp utan rad, förval eller variant på ett underkänt klipp, eller ett klipp utanför begäran som har blivit förval på kortet |
| `passar_inte` | Förval eller variant passar inte längre, mot kortet som det blir |
| `saknas` | Ett okänt klipp, en annan dealers klipp eller ett okänt kort |
| `ogiltigt` | Det som inte kan komma ur ett tryck: fler än två rader, samma klipp två gånger, och två förval på samma kort eller som byter plats |

- **Den första flytten av ett klipp** har `fore: null`, för ett av listans klipp och ett nytt får sin rad först när de väljs eller flyttas. Skicka då `kort` och `val` som kartan visade dem före trycket, `styrs` falskt, de andra fälten null och revisionen ur `efter`. Raden finns kvar, så ett ogranskat klipp blir bortvalt och aldrig ogranskat igen.
- **Inget väcks.** `vilande`, `lage` och avtrycket ändras aldrig. En rad som vilar, är tillbakadragen eller har en utbytt källa får bara tillbaka förvalet som den andra raden i begäran tog, med samma kort och fält.
- **Raden som lämnar platsen skrivs först.** Databasen har aldrig två förval på samma kort.

### Dra tillbaka och radera

`taBortKlipp` gäller bara den dealern. Paketets rörelse och dess fil rörs aldrig, och kortets direktiv står kvar.

| Svar | När |
|---|---|
| `oforandrat` | Klippet är redan i det begärda läget, också med en gammal revision |
| `inaktuell` | En gammal revision, en annan följd än `vantad`, ett raderat klipp som ska dras tillbaka, eller ett klipp utan rad som kartan inte längre visar |
| `saknas` | Ett okänt klipp eller en annan dealers, med samma svar |

- **Tillbakadraget går att radera.** Raderat är slutgiltigt: klippet går aldrig att välja, flytta, ångra fram eller dra tillbaka, och raden ligger kvar som minne. Inget läge tas tillbaka.
- **Raderingen tömmer beskrivning, stämning och slutord** i samma sats. Databasen nekar annars.
- **Ett klipp utan rad** får den i samma ändring, på kortet och med valet som kartan visar. Ett som vilar, har en utbytt källa eller saknar plats går också att ta bort.
- **Ett förval blir variant** i samma ändring, för databasens regel om ett förval per kort räknar också tillbakadragna och vilande rader.
- **Efterträdaren räknas av `eftertradaren`,** både före trycket och när raderna skrivs. Den svarar `inget` när klippet inte är kartans förval. Annars:
  1. Listans eget förval, när det bara har fått vika (`viker` i `Kartklipp`). Det kommer tillbaka av sig självt och får ingen rad. Läs aldrig det ur `listans`: en filmdealers version har låst samma klipp som variant.
  2. Den första varianten på kortet i kartans ordning som är godkänd, har `garAttValja` och inte är spärrad.
  3. Annars `hal`: kortet får inget förval.
- **Skrivordningen:** klippet, sedan en rad som håller platsen fast den inte spelas, och sist efterträdaren.
- **Mappen når varken bakningarna eller filerna.** Den som anropar begär bort dem.
- **Låsordningen när klippet raderas ihop med sina filer:** bolagen i id-ordning, personen (delat), dealern (ensamt), filraderna i id-ordning och sist kontot. `taBortKlipp` tar personens och dealerns. Ta de andra i den ordningen, bolagen och filerna före anropet.

### Ett nytt paket

**Att ett paket läggs in skriver aldrig i valen.** Dealerworkern har ingen rätt till dem. Vad som gäller räknas ur avtrycken varje gång kartan läses, scenen läggs ut eller något sparas.

| Filmen | Valet |
|---|---|
| Samma, på samma väg | Samma id, så valet gäller som förut |
| Samma, men tolkad som ett annat kort. Där ligger valet redan, för ägaren drog det dit | Följer med till det nya id:t direkt. Raden skrivs om först vid nästa ändring: den gamla vilar, och den nya får samma fält och revision |
| En annan | Spelas inte, och står i `lasVilande` som `utbytt` |
| Borta, och tillbaka i en senare utgåva | Gäller igen, utan en knapp. Är valet flyttat under tiden följer det med tillbaka, med det som ägaren har ändrat på det nya klippet |
| Tillbaka under sitt första id, när valet har skrivits på ett annat | Följer med tillbaka |
| Raderad eller tillbakadragen | Kommer inte tillbaka: inget val och inget förslag, på något kort och under något id |

- **Tillbaka efter en flytt:** klippet har en rad som vilar, och klippet som tog över valet står inte längre i listan. Då gäller valet på det gamla klippet direkt, annars hade ett krävt kort stått tomt och stoppat *Lägg ut*. Har kortet flera sådana rader går den först som är lik valet, för den flyttades det från. Revisionen är de två radernas summa, och raderna skrivs om vid nästa ändring.
- **Två fall väcks inte av sig självt.** Var klippet bortvalt när det byttes ut börjar det inte spelas, fast det nya har blivit förval: det blir ett förslag i stället. Och är det nya klippet raderat eller tillbakadraget står det gamla som `vilar`, tills ägaren väljer det.
- **Ett förslag** är ett av listans klipp på kortet där valet ligger, alltså samma handling, mål och ankare. Det ska vara nytt: det stod inte i den version av listan där det gamla klippet stod sist. Utan den jämförelsen hade ett val som ägaren har dragit till ett annat kort lagts på klippet som alltid har legat där. Det prövas också med `passar`.
- **Platsen i listan, förval eller bortvalt, avgör ordningen.** Ett nytt klipp med samma plats som det gamla hade går först. Finns inget sådant duger ett annat, för listans val kan bytas samtidigt som filmen. Men en variant eller ett bortval läggs aldrig på kortets enda förval: då hade kortet stått utan.
- **En ny lista ska därför bli en ny version av samma schema.** Får den ett eget id finns inget att jämföra med, och då blir det inga förslag.
- **`lage`** i förslaget: `nytt` är ett klipp som dealern aldrig har haft ett val på, `vacks` ett som hon hade valt bort och som vilar, och `valt` ett som redan har ett val. Det vinner, och det gamla läggs bara i vila. Har två gamla val på kortet samma nya klipp vinner förval före variant före bortvalt, och sedan det senaste.
- **Flytten** tar valet, hur ofta, får styras, slutordet och texterna. Det gamla blir variant och vilar i samma ändring, före det nya skrivs, för databasen räknar också vilande förval. Kortens direktiv rörs inte.
- **Begäran bär det som skärmen visade.** Är förslagen inte exakt de nu blir svaret `inaktuell`, också för en annan dealers klipp. Samma flytt igen ger `oforandrat`.
- **Ett flyttat klipp är nytt för dealern**, och `nya` i svaret säger vilka det gäller. Databasen minns det inte: paketets rörelser är alltid `godkand`.
- **`vilar`:** klippet finns kvar, men någon har lagt valet i vila. Det får inget förslag. Ett nytt val på klippet väcker det.
- **En filmdealer** får ett tomt svar. Hennes klipp har kvar sin egen film, och ett klipps granskning följer aldrig med till ett annat.
- **Samma id med ett annat avtryck** finns bara för en kedja som är kapad på andra ställen. Det valet vilar utan förslag, för avtrycket på en rad är fast.
- *Ångra* tar inte tillbaka en flytt av alla val: `aterstallKlippval` tar högst två rader och väcker inget.

## Dealerns val i en låst version

*Lägg ut* låser valen med `frysDealernsSchema(tx, { dealerId, lista })`, och kartan läser dem med `lasDealernsRorelser(db, { dealerId, lista })`. Båda räknar med `urvalet`, så `foljerMed` är just de rader som låses. En okänd lista ger `saknas`. Dockans dealer och lista ger `lasDockansLista` i `innehall/scener`. Filmdealern använder samma räkning i `innehall/filmklipp`.

- **Utan egna val och direktiv**, eller när de inte ändrar något, gäller listan och inget skrivs.
- **Annars har schemat dealerns id** och ett neutralt namn. Raderingen av en person tömmer texterna i det genom id:t. Samma rader som i någon tidigare version ger den versionen, annars skrivs nästa nummer. En låst version ändras aldrig.
- **Anroparen har låsen:** personens, om dealern har en, och sedan dealerns ensamt.
- **Aldrig med:** ett klipp som är bortvalt, underkänt, vilande, tillbakadraget eller raderat. I `Kartklipp` står det som `bortvald`, och `rad` säger vad som är sparat.
- **Listans förval** utan egen rad är variant så länge dealern har ett eget förval på kortet.
- **Ett annat avtryck** betyder att källan är utbytt. Raden räknas inte, men ett klipp som var borta kommer inte tillbaka.
- **Texterna** är klippets egna, annars kortets, annars listans. Lugn är kortets.
- **En flyttad rörelse** låses med kortets handling. I `frysSchema` ska handlingen vara rörelsens egen.
- **Granskningen av en dockas rörelse** står inte i databasen. En egen rörelse är `ny` utan rad, `underkand` när den är bortvald och annars `godkand`. Paketets är alltid `godkand`.

| Brist | När |
|---|---|
| `utan-klipp` | En uppgift som krävs har inget klipp kvar på någon väg, eller så är en väg tom som vägen hem behöver, till exempel `fran-skon` |
| `utan-forval` | Vägen har varianter men inget förval med samma ankare |
| `gar-inte-hem` | Det som `ospelbara` hittar när inget som krävs är tomt eller utan förval |
| `for-langt` | Klippet är längre än bordet väntar |

En uppgift är tom först när ingen av dess vägar har ett klipp, precis som hålen på kartan. Vilan har fyra vägar, och tre av dem går att välja bort utan en brist. Har uppgiften en annan väg kvar säger `vag` vilken bristen gäller. En tom uppgift som inte krävs, också för hand 2 till 4, står i `tomma` och stoppar inte.

## Schemat i databasen

`frysSchema` prövar allt före första skrivningen: schemats form, att varje krävd uppgift går att spela från vilan och tillbaka, att allt annat har en väg hem, att varje rad stämmer med sin rörelse i databasen (handling, mål, ankare med version, rutor och bordsform) och att den ryms i tiderna i rörelsens egen takt. Samma innehåll en gång till ger `fanns`, annat innehåll på samma version ger `inaktuell` och en brist `ogiltigt`. En ändring blir en ny version. En rad utan `lugn` är inte lugn, så standardlistans låsta scheman stämmer som förut.

`lasListansRorelser` ger rörelserna i den senaste låsta versionen, i listans ordning, var och en med sin rad i dagens paket. Raden är `null` när paketet inte har rörelsen: en av filmerna är utbytt, eller så är den en dealers egen. Bortvalda rader är med.

Proven av klippvalen ligger här. De flesta av `frysSchema` ligger i `tjanster/dealerworker/jobb`, hos den som anropar.
