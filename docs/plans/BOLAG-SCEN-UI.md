# Bolag, spelbord och spelets gränssnitt: enklare modell

Jakobs uppdrag 10 november 2026: logiken där bolaget får färdiga scener, men ändå ska kunna byta bakgrund och bord, ska
bort. Ett bolag ska tilldelas dealers, bakgrunder, bord och nivåer; versioner och bildmått ska inte låsa något; gamla
och tomma poster ska gå att ta bort; och spelets överlägg med insatsrutorna ska bli TypeScript och React som fungerar
på telefon och dator. Ordningen är logik, sedan flöde, sist yta. Planen beskriver målet och vad som återstår; den
raderas när sista vågen är mergad och [ordlistan](../TERMINOLOGI.md) och [användarguiden](../../apps/admin/docs/README.md)
beskriver det byggda.

## Modellen

| | I dag | Målet |
| --- | --- | --- |
| Vad bolaget får | Scener, där dealer, bakgrund och bord sitter ihop. Dealers, bakgrunder och bord härleds ur scenerna ([partner-assignment](../../apps/admin/lib/partner-assignment.mjs)) | Fyra listor: **Dealers**, **Bakgrunder**, **Bord** och **Nivåer** (insatsprofilerna), samt språk |
| Ett spelbord | Pekar på en scen. En ny bakgrund för samma dealer kräver en ny scen och ett nytt spelbord | Dealer, förvald bakgrund, förvalt bord, nivå och språk, valda bland bolagets listor |
| Spelarens val | Bakgrund och bord bland det som publiceringen breddat scenen med ([appearance-options](../../packages/presentation/contracts/appearance-options.mjs)) | Bakgrund och bord bland bolagets listor. Dealern är bordets och gemensam |
| Scenen | Ett eget ting i menyn, med egna tillåtna val och egen rätt att ändra | Inget eget ting i menyn. Bordets plats räknas ur dealerns filmbank och kan finjusteras från dealerns sida |
| Bolagets förval | Gäller bara på en utpekad scen och stryks tyst på andra ([branding](../../packages/operators/contracts/branding.mjs)) | Gäller bolagets alla spelbord |

**Slutar låsa:** V2/V3-märkena och miljöversionerna tas bort ur Admin; en bakgrund under 1920 × 1080 får ett märke i
stället för att döljas; scenens tillåtna val räknas ur bolagets listor, och ett val som inte går visas med orsak.

**Står kvar:** ett bord måste vara uppmätt för dealerns filmbank, annars landar korten fel (visas som ett märke på
bordet, till exempel hur många dealers det passar). Bolagsisolering, behörighet, revision, den frysta publiceringen med
`presentationHash`, spelregler, slump och pengar ändras inte.

## Vågor: modell och Admin

| Våg | Innehåll | Läge |
| --- | --- | --- |
| 1 | Tilldelningen kan bära listor (tolerant: en publicering utan listor beter sig som förut, motorn ändras inte). Ta bort som fungerar: raderingar som fastnat, dödläget kring bordens plats, arkiverade spelbord, pausat spelbord, dealermaterial i *Ta bort allt*, en borttagen dealers profil och lobbymedia, en lång dialog som rullar, och städkörningen som inte längre fäller en samtidig borttagning | Klar |
| 2 | Bolagets sida **Får använda** med de fyra listorna ersätter *Dealers och scener*. Första sparningen skriver listorna, och en ibockad dealer tar med sin scen | Klar |
| 3A | Spelbordskortet får bakgrund, bord, nivå och språk (spelbordets materialval), med Spara och publicera i ett steg. Partnerportalen får samma kort, begränsat till det bolaget styr själv: namn, öppet eller pausat, bakgrund och bord från början, nivå och språk bland det Scoutgaming gett | Klar (#1311). Inte provad: en riktig publicering från kortet i produktionen |
| 3B | Bolagets förval lossas från den utpekade scenen; kräver motordeploy. Inget bolag har förval på bolagsnivå 11 november, så inget spelbord byter bild | |
| 4 | Nytt spelbord väljer dealer och förval. En scen per dealer blir dold bärare av bordets plats; dagens scener slås ihop och spelborden får uttryckliga val så att deras utseende bevaras | |
| 5 | Scener ur menyn. Miljöversionerna, V3-arkivet och *Standard för nya spel* raderas ur koden. Registret städas genom Admins Ta bort | |

Registret i produktionen städades 11 november genom Admins egen Ta bort: de arkiverade materialen, dealernas sparade
material och scener utom dem som bär Bord A:s och Natts uppmätta plats, de väntande raderingarna och det som låg kvar
efter borttagna dealers. Biblioteket har tre bord (Bord A, Natt och Gröna bordet) och tio bakgrunder. Kvar till våg 5:
Gröna bordet (enda bordet i en scen och förval i en annan, där Bord A inte är uppmätt), två sparade scener hos en
dealer, scener utan spelbord och två borttagna spelbord som ligger kvar i motorns tabeller.

## Vågor: spelets gränssnitt

Spelvyn är i dag rena JavaScript-moduler utan typer i `services/game/public`, som kopieras in i `apps/web`. Det delade
bordets vy skickas redan in som en utbytbar del ([shared-room-app](../../services/game/public/shared-room-app.mjs)), så
flytten görs där, utan två överlägg sida vid sida. Filmlagren (kompositören, kortpresentationen, filmspelarna) följer
filmen ruta för ruta och flyttas inte.

| Våg | Innehåll | Läge |
| --- | --- | --- |
| K1 | Enkla förbättringar i den befintliga koden (Jakob 11 november): knappar visas bara när de gör något, konsolen blir en rad på dator och kortare på telefon, frostat glas med scenen i fönstrets underkant, och på stående telefon ligger insatsringarna närmare spelaren, bakom korten | Klar. Inte provad på riktig telefon |
| K2 | Bakgrunden förstoras, flyttas upp så att tak och lampor hamnar utanför bilden och suddas, som förval; därefter rörelse i sidled | Förstoring, sudd och mörkare bild klar (#1312). Inte provad på riktig telefon. Panoreringsprovet körs inte i CI (undantag att ta bort) |
| U0 | Typer för bordets tillstånd, vymodell, handlingar och rutornas rektanglar. Layouten returnerar rektanglar i stället för att skriva i sidan. `apps/web/` läggs till i de vägar som kräver webbläsarjobbet ([ci-changes](../../tools/ci-changes.mjs)) | |
| U1 | Byggväg för en React-bunt i `apps/web` | |
| U2 | Hela delade bordets vy i React: rutor, marker, konsol, beslut, försäkring, meny och paus. Den gamla vyn och dess stilmall raderas i samma PR | |
| U3 | Chatt, Utseende och Musik som komponenter | |
| U4 | Soloklienten flyttas eller avvecklas (Jakobs beslut) | |
| U5 | Insatsrutornas punkter blir data per bordsgrafik, filmbank och format (dator, stående och liggande telefon) i stället för konstanter och en spridningsfaktor ([game-overlay-layout](../../packages/presentation/runtime/game-overlay-layout.mjs)) | |

Korten ligger kvar där filmen lägger dem; på dator flyttas rutorna inte förrän en ny placering är provad med film. Talets regler i
`shared-room-presentation.mjs` (ett svar köas, en giv tar inte dealern från ett svar) följer med oförändrade i beteende.
Reglerna för spelvyn står i [designguiden](../design/README.md); utseendet visas för Jakob som bild innan det läggs ut.

## Samordning

Kevin samordnar gränssnittet enligt [arbetsfördelningen](ARBETSFÖRDELNING.md); Jakob har bett sin agent göra det här
arbetet i mains moduler, och varje PR säger vad som ändras. Kevins, Emils och Johns grenar rörs inte. Planen
[ADMIN-NY](ADMIN-NY.md) beskriver Admins tre nivåer och ord; den här planen ändrar vad bolagets och spelbordens sidor
innehåller, inte nivåerna. Läget just nu står i [NEXT-AGENT](../NEXT-AGENT.md).
