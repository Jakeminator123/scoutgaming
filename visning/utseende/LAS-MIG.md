# Utseendet

Det gemensamma utseendet för webben, studion och spelbordets klient: färger, typsnitt, knappar och kort. Bara mörkt läge.

## Så använder en sida det

1. Appen har `@scout/visning-utseende` som beroende och slår på Tailwind med `{ "plugins": { "@tailwindcss/postcss": {} } }` i `postcss.config.json`.
2. Appens yttersta layout läser stilfilen en gång: `import '@scout/visning-utseende/stil.css'`.
3. Sidan tar komponenterna ur `@scout/visning-utseende` och skriver klasser med namnen nedan.

| Dörr | Ger |
|---|---|
| `.` | Komponenterna |
| `./belopp` | `belopp(oren, valuta, sprak)` och `antal(tal, sprak)`. Den enda formateraren av belopp. Tar hela ören. Det som inte går att läsa blir ett streck, aldrig 0 |
| `./belopp` | `usd(cent, sprak)`: ett pris i studion, *5 USD* eller *5,08 USD* |
| `./klassnamn` | `klassnamn(...)` sätter ihop klasser. Krockar två vinner den sista |
| `./ordlista` | `hittaForbjudnaOrd(text, yta?)`: orden som en användare inte ska behöva läsa. Prova varje textfil mot den. Studion skickar `'studio'` och får säga ankare, stadium, överlapp och tagning |
| `./ikoner` | Ikonerna, med svenska namn. En ny ikon läggs till här |
| `./csp` | `csp(val)`: säkerhetsregeln som `proxy.ts` i varje app sätter på sina svar. En sida som behöver 3D, bordets kanal eller lagrets filer ber om det med ett val. `unsafe-inline` för skript finns aldrig |
| `./stil.css` | Tailwind, färger, storlekar, typsnitt, rörelser och fokus |

De rena filerna har egna dörrar, eftersom Node inte kan köra `.tsx`. Ett prov läser alltså `./belopp`, aldrig `.`.

## Komponenter

| Komponent | Till |
|---|---|
| `Knapp`, `Lankknapp`, `Ikonknapp` | Det man trycker på. `slag`: `primar`, `sekundar`, `tyst`, `fara`. `rund` på entré, lobby och rollval. `kommer` på en länk vars sida inte finns än. `laddar` stoppar ett andra tryck men behåller fokus |
| `knappklass()` | Knappens klasser, till en egen länk, till exempel Nexts |
| `Falt` | Fält med etikett, hjälp och fel |
| `Rullista` | Ett val av fem eller fler, eller ett filter. Samma etikett, hjälp och fel som `Falt` |
| `Bekrafta` | En fråga innan något händer: rubrik, följderna rad för rad och två knappar. Börjar på *Avbryt*. Medan `arbetar` är sant går den inte att stänga. `fara` är bara för det som inte går att ångra |
| `Dialog` | En ruta över sidan med eget innehåll. Nederst på telefon, mitt på sidan på dator. Sidan bakom blir mörk och suddig |
| `Kvittoplats`, `useKvitto` | Ett kort besked nederst när något har hänt. Platsen ligger en gång i appens layout, runt sidorna. Ett godkänt kvitto går efter 5 sekunder, ett fel ligger kvar. Kan två besked säga emot varandra, som *pausat* och *öppet*: ge dem samma `sak`, så ersätter det nya det förra |
| `Tipstext` | En kort text vid pekare och fokus. Syns inte vid tryck på telefon, så inget viktigt får stå bara där |
| `Kort`, `Sektion` | En yta med ram, och en del av sidan med rubrik. `vald` ger kortet en ram i lime och ett sken. `glas` gör det till en panel över en bild eller över scenen |
| `Valkort` | Ett stort kort att välja, som länk eller knapp |
| `Bildkort` | En sak med bild: läget i hörnet, namnet och högst en knapp |
| `Bildval` | Samma kort att välja. Korten med samma `grupp` hör ihop och ligger i ett `<fieldset>` med `<legend>` |
| `Segment` | Ett val av två till fyra |
| `Nyckeltal` | Ett stort tal med ett ord under. Talet kommer färdigt, till exempel ur `antal()` |
| `Stegrad` | Numrerade steg i namngivna avdelningar, som en meny. Ryms i 320 px |
| `Marke`, `Snurra`, `Listrad` | Litet märke, väntan, en rad i en lista |
| `Tomt`, `Fel`, `Vantar` | Sidans lägen när det inte finns något att visa |
| `Varumarke`, `Sidhuvud`, `Sida`, `Sidfot` | Skalet runt en sida. `bred` på entrén och lobbyn, annars högst 1280 px. Ett menyval med `kommer` är ingen länk, utan namnet och ordet *Kommer* |
| `Reglage` | Ett tal som man drar i, med etikett och värdet i ord (`text`). Steg och gränser är webbläsarens, och `onPointerUp` och `onKeyUp` går vidare till fältet |
| `Prisruta` | Vad ett köp kostar, ett ja och en knapp, lika för alla köp. Utan `kop` bara priset. Priserna är hela cent. Rutan håller själv krysset: det faller när `plan` eller något i rutan ändras, och varje köp kräver ett nytt. `plan` är planens avtryck, samma som köpet skickar, och syns inte: utan det gäller ett ja också en annan dealer med samma ord och pris. Räcker inte dagens tak säger sidan det med `last` |
| `Jamfor` | Två bilder eller ytor bredvid varandra, 4:3, med namnet under. Staplas när den egna bredden inte räcker |

- `Segment` och `Bildval` är vanliga radioknappar, så piltangenterna fungerar utan skript. De ligger i en fil med `'use client'`.
- `Dialog` och `Bekrafta` ger tillbaka fokus till det som hade det när de öppnades. Försvinner den knappen flyttar sidan själv fokus.
- Kvittot läses upp av skärmläsaren. Lägg inte `aria-live` på samma besked på sidan också.
- Flera nyckeltal ligger i `grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]`: två i bredd på en telefon, och en spalt när talen inte ryms.

## Namnen i klasserna

| Slag | Namn |
|---|---|
| Ytor | `bakgrund`, `yta`, `upphojd`, `dampad` |
| Text | `skrift`, `svag`, och `pa-accent` på lime |
| Kanter | `linje` är prydnad. Ett fält har `faltkant`, som syns nog för den som ser dåligt |
| Mening | `accent` (lime: valt, eller nästa steg), `godkant`, `varning`, `fel` |
| Bild | `bordsgron`, bara i bord och bilder |
| Textstorlek | `2xs` 11, `xs` 12, `sm` 13, `base` 14, `md` 15, `lg` 17, `xl` 20, `2xl` 26 px, `nyckeltal` 36 till 48, `sidrubrik` 40 till 56 och `storrubrik` 50 till 148 |
| Typsnitt | `font-rubrik`, `font-text`, `font-tal`, och `font-tryck` för det som ska se tryckt ut |
| Hörn | `rounded-sm` 6, `md` 8, `lg` 12, `xl` 16 px, och `full` |
| Glas | `glas` är bakgrunden på en panel över en bild eller över scenen. Ramen ger ytan själv: `border border-skrift/15` |
| Skugga | `shadow-djup` under det som ligger över sidan, och `shadow-sken` kring det som är valt |
| Kurvor | `ease-ut` bromsar in, `ease-studs` går en aning förbi |
| Tider | `duration-snabb` 150, `lugn` 240 och `langsam` 500 ms |

Tailwinds egna färger och storlekar är avstängda, så `text-white` och `text-3xl` gör ingenting.

## Rörelserna

| Klass | Tid och kurva | Till |
|---|---|---|
| `animate-tona-in` | 150 ms, ease-out | Slöjan bakom en dialog, en tipstext |
| `animate-fram` | 500 ms, ease-out | En bild eller scenen, när den är hämtad |
| `animate-upp-in` | 200 ms, ut | En dialog på telefon, ett kvitto |
| `animate-poppa-in` | 160 ms, ut | En meny, en dialog på dator |
| `animate-sida-in` | 240 ms, ut | En panel från högerkanten |
| `animate-studs-in` | 360 ms, studs | Det som landar: en mark, en skylt |
| `animate-skaka` | 400 ms, ease-in-out | Ett nej, bredvid felets text |
| `animate-puls` | 1,2 s fram och åter | Det som väntar på ett tryck |
| `skimmer` | 1,6 s runt | En tom plats där något hämtas. Klassen ger också ytan |
| `svep` | 1,5 s runt | En yta som läses. Klassen ritar strecket, och ytan ska ha `relative` och en ram |

- **Allt rör sig in, och ut går det direkt.** Ingen rörelse har ett slut, så den slutar alltid i det som redan gäller. En avbruten rörelse ändrar därför ingenting, och den får aldrig fördröja ett beslut.
- **En rörelse bär aldrig ett besked ensam.** Ordet står bredvid: felets text vid `animate-skaka`, *Din tur* vid `animate-puls`.
- **Ett belopp räknas aldrig upp.** Saldot visas som servern har sagt det, i ett steg.
- **Mindre rörelse och tvingade färger** gäller varje rörelse. `stil.css` ställer allt på plats genast för den som har bett om mindre rörelse. Med tvingade färger finns varken sken, skugga eller glasets bakgrund: ramen är det som syns, och `skimmer` och `svep` har egna ersättningar.
- **En ny rörelse** läggs i `stil.css` och i listan i `klassnamn.ts`. `prov/rorelser.test.ts` prövar reglerna ovan.

En telefon på sidan har villkoret `liggande:`. `px-kant` är luften vid sidan av en bred sida, och `prickar` är mönstret bakom entréns text.

## Regler

- En fylld knapp per vy. Tryckytan är minst 44 px.
- En scen, dealer, bakgrund eller ett bord väljs på bild, med `Bildval`, aldrig i en rullista.
- En komponent skriver aldrig en färg direkt. En ny färg läggs i `stil.css`, och `prov/farger.test.ts` räknar kontrasten, också på glasytan: över svart och över vitt, eftersom vad som helst kan ligga bakom den.
- `glas` är ytans bakgrund. Ge inte samma yta en `bg-`färg, och lägg inte en glaspanel i en glaspanel.
- En ny textstorlek läggs i `stil.css`. Har den ett eget namn, som `sidrubrik`, läggs den också i `klassnamn.ts`.
- Fokus, mindre rörelse och tvingade färger sköts av `stil.css`. En knapp utan synlig ram behöver en genomskinlig (`border border-transparent`), så att den syns med tvingade färger.
- Ord som en komponent själv skriver ligger i `ord.ts`, på svenska och engelska. Komponenten tar `sprak`, annars blir det svenska.
- Nya ord i ordlistan läggs i `OVERALLT` om de aldrig ryms i ett vanligt ord, annars i `I_BORJAN`. Ett arbetsord som bara studion får säga läggs i `STUDIONS`.
- `.tsx` ritar bara. Det som går att räkna ut ligger i `.ts` och har prov.
- Raden `@source` i `stil.css` gör att klasserna härifrån kommer med i appens stilfil. Webbens bygge faller om de saknas.

## Beroenden

`tailwindcss` ska ha samma version som `@tailwindcss/postcss` i [webben](../../ytor/webb/LAS-MIG.md). Typsnitten är npm-paket med licensen OFL-1.1, eftersom binära filer inte får ligga i Git. `stil.css` läser bara den latinska delen av dem.

`font-tryck` är Big Shoulders: smalt och fett, som texten på filten. Det är till korta rader i stor storlek, aldrig löptext. Scenen skriver bordets tryck med samma typsnitt och väntar på det, så namnet står också i [`visning/scen3d/tryck.ts`](../scen3d/tryck.ts): ändra båda.

`@radix-ui/react-dialog`, `react-select` och `react-tooltip` är grunden för dialogen, rullistan och tipstexten. De sköter fokus, tangenter och skärmläsare, och har inget eget utseende. Bara `dialog.tsx`, `rullista.tsx` och `tipstext.tsx` läser dem. Höj de tre tillsammans, eftersom de delar underpaket. De kräver `react-dom`, som ska ha samma version som i webben: annars väljer npm en nyare och installationen faller.
