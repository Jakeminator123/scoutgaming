# Utseendet

Det gemensamma utseendet för webben, studion och spelbordets klient: färger, typsnitt, knappar och kort. Bara mörkt läge.

## Så ska det kännas

Som film, inte som ett formulär. Det gäller varje sida, också de tråkiga.

- **En stor sak per skärm.** Bilden är huvudsaken, och texten står till vänster om den i luften, utan ruta. En sida med många val visar ett steg i taget.
- **Nästan svart och elfenbensvitt.** Lime betyder en sak: nästa steg, eller det som är valt. Är två saker lime på samma skärm är en av dem fel.
- **Rader, inte rutor.** En lista är `Listrad` med en hårfin linje emellan. En ram ritas bara runt det som man spelar eller ändrar i, och då med `glas`. Aldrig ramar i ramar, aldrig en tabell där en rad text räcker.
- **Knappar är piller och menyn är ord.** Ingen text i versaler.
- **Rörelsen har en riktning och är lugn.** Det som kommer glider upp en bit och tonar in, det som väljs lyfter två punkter. Inget blinkar. Ett belopp räknas aldrig upp, det byts.
- **Mindre rörelse** betyder att samma sak visas direkt, på sin plats. Det sköts av `stil.css`, så länge en rörelse är CSS.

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
| `./stil.css` | Tailwind, färger, storlekar, typsnitt och fokus |

De rena filerna har egna dörrar, eftersom Node inte kan köra `.tsx`. Ett prov läser alltså `./belopp`, aldrig `.`.

## Komponenter

| Komponent | Till |
|---|---|
| `Knapp`, `Lankknapp`, `Ikonknapp` | Det man trycker på, som ett piller. `slag`: `primar`, `sekundar`, `tyst`, `fara`. `storlek="stor"` för sidans nästa steg. `rund={false}` ger hörn på 14 px, för knappar som ligger tätt i en konsol. `kommer` på en länk vars sida inte finns än. `laddar` stoppar ett andra tryck men behåller fokus |
| `knappklass()` | Knappens klasser, till en egen länk, till exempel Nexts |
| `Falt` | Fält med etikett, hjälp och fel |
| `Rullista` | Ett val av fem eller fler, eller ett filter. Samma etikett, hjälp och fel som `Falt` |
| `Bekrafta` | En fråga innan något händer: rubrik, följderna rad för rad och två knappar. Börjar på *Avbryt*. Medan `arbetar` är sant går den inte att stänga. `fara` är bara för det som inte går att ångra |
| `Dialog` | En ruta över sidan med eget innehåll. Nederst på telefon, mitt på sidan på dator |
| `Kvittoplats`, `useKvitto` | Ett kort besked nederst när något har hänt. Platsen ligger en gång i appens layout, runt sidorna. Ett godkänt kvitto går efter 5 sekunder, ett fel ligger kvar. Kan två besked säga emot varandra, som *pausat* och *öppet*: ge dem samma `sak`, så ersätter det nya det förra |
| `Tipstext` | En kort text vid pekare och fokus. Syns inte vid tryck på telefon, så inget viktigt får stå bara där |
| `Kort`, `Sektion` | En glasskiva, och en del av sidan med rubrik. Det mesta klarar sig utan skiva |
| `Valkort` | Ett stort kort att välja, som länk eller knapp |
| `Bildkort` | En sak med bild: läget i hörnet, namnet och högst en knapp |
| `Bildval` | Samma kort att välja. Korten med samma `grupp` hör ihop och ligger i ett `<fieldset>` med `<legend>` |
| `Segment` | Ett val av två till fyra. Det valda är elfenbensvitt, så att lime är kvar åt nästa steg |
| `Nyckeltal` | Ett stort tal med ett ord under. Talet kommer färdigt, till exempel ur `antal()` |
| `Stegrad` | Numrerade steg i namngivna avdelningar, som en meny. Ryms i 320 px |
| `Marke`, `Snurra`, `Listrad` | Litet märke, väntan, en rad i en lista med en linje under |
| `Tomt`, `Fel`, `Vantar` | Sidans lägen när det inte finns något att visa |
| `Varumarke`, `Sidhuvud`, `Sida`, `Sidfot` | Skalet runt en sida. `bred` på entrén och lobbyn, annars högst 1280 px. Huvudet har ingen ram och står kvar när man rullar. Utan meny ger ordmärket plats åt `hoger` på en smal telefon. Ett menyval med `kommer` är ingen länk, utan namnet och ordet *Kommer*. `MENYORD` är klassen för ett ord i en egen meny |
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
| Textstorlek | `2xs` 11, `xs` 12, `sm` 13, `base` 14, `md` 16, `lg` 18, `xl` 21, `2xl` 28 px, `nyckeltal` 36 till 48, `sidrubrik` 34 till 58 och `storrubrik` 40 till 76 |
| Typsnitt | `font-rubrik`, `font-text`, `font-tal`, och `font-tryck` för det som ska se tryckt ut |
| Hörn | `rounded-sm` 10, `md` 14, `lg` 18, `xl` 22 px, och `full` |
| Skugga | `shadow-djup` under det som ligger ovanpå sidan |
| Rörelse | `ease-mjuk` för det som kommer in, `ease-studs` för ett kort som landar. `animate-tona-in`, `animate-upp-in` och `animate-landa` |
| Lufter | `px-kant`, luften vid sidan av en bred sida |
| Villkor | `liggande:` är en telefon på sidan, och `staende:` en skärm som är högre än bred |

| Egen klass | Gör |
|---|---|
| `glas` | En mörk skiva med suddig bakgrund, för rutan man spelar eller ändrar i. Lägg inget `fixed` inuti: det räknas då från rutan och inte från skärmen. `Kort` har samma yta utan suddet |
| `sokarhorn` | Sökarens fyra hörn runt en bild, samma som i märket. `--horn` är deras längd |
| `streck` | Ett tunt streck överst i ett steg, som i filmens tidslinje. `--andel` är hur långt det har kommit, 0 till 1 |
| `ljuskagla` | Ett svagt ljus bakom en sida som inte har någon bild |
| `glid-in` | Glider upp när man rullar fram till den. Ren CSS, och syns direkt i en webbläsare som inte kan |
| `reglage` | Draget i `Reglage` |
| `sidhuvud` | Huvudet, som står kvar när sidan byts |

### När en sida byts

Länken säger åt vilket håll: `<Link href="/lobby" transitionTypes={['framat']}>`, eller `bakat` för vägen tillbaka. Sidan ligger i en `<ViewTransition>` ur React, med samma två ord:

```tsx
<ViewTransition enter={{ framat: 'framat', bakat: 'bakat', default: 'none' }} exit={{ framat: 'framat', bakat: 'bakat', default: 'none' }} default="none">
```

Texten glider då ut 56 punkter på 160 ms och in på 420 ms. Huvudet står still.

Tailwinds egna färger och storlekar är avstängda, så `text-white` och `text-3xl` gör ingenting.

## Regler

- En fylld knapp per vy. Tryckytan är minst 44 px.
- En scen, dealer, bakgrund eller ett bord väljs på bild, med `Bildval`, aldrig i en rullista.
- En komponent skriver aldrig en färg direkt. En ny färg läggs i `stil.css`, och `prov/farger.test.ts` räknar kontrasten.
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
