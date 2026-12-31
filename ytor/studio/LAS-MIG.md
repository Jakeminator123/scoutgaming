# Studion

Sidorna där Scout gör en dealer och sätter ihop scener: en första sida och fem steg i två avdelningar, *Skapa dealer* och *Studion*. Steg 4, *Grå studio*, är byggt. De andra stegen säger än bara vad de ska göra och när de byggs. Hur de ska bli går att klicka igenom i förhandsvisningen i [webben](../webb/LAS-MIG.md). Den leverans som bygger ett steg byter ut stegets sida här och stryker det i förhandsvisningen.

Studion är ett eget projekt under `/studio` på webbens adress. Då finns varken webbens databasadress eller spelserverns hemlighet i dess process, och `granser.json` fäller en import av plånboken och ingressen.

| Fil | Innehåll |
|---|---|
| `steg.ts` | Stegen, avdelningarna och `studioadress()`. Enda stället som skriver `/studio`. Ren kod |
| `sidor.ts` | Enda listan över sidorna. Alla kräver Scout och vyn `utvecklare`. Raden säger också vilka frågor sidan läser ur adressen, och om den ritar i 3D |
| `sida.ts` | `skyddadSida`. Varje sida går genom den. `publikaHuvuden` sätter webbens adress. Frågor som inte står i raden tas bort före prövningen, så att en länk som ett program har lagt något till i ändå går att öppna |
| `miljo.ts` | De två inställningarna, och kopplingen till konton och databas |
| `proxy.ts` | Körs före varje sida: tvättar huvuden, sätter säkerhetsregeln och sidans adress. Bara en sida med `tredimension` får det som 3D behöver |
| `valen.ts`, `utbud.ts`, `dealerslag.ts`, `filer.ts` | Steg 4: valen i adressen, det som går att välja och var filerna ligger |
| `egna-klipp.ts`, `spelplan.ts` | Egna filmklipp i steg 4: vad varje fil är, och korten i varje ruta. Utan React |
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

## Steg 4, Grå studio

Bordet i 3D med vald bakgrund, bord, sko och slask, och egna filmklipp som dealer. Inget sparas: valen står i adressen, så en skickad länk ger samma scen.

`?dealer=docka&bakgrund=venedig&bord=vinrod&sko=klar&slask=klar`

- **Bara id:n och korta koder**, aldrig ett namn. En egen färg är `farg-` och sex tecken: `farg-1a7f4b`.
- **Ett värde som inte går att använda** ger förvalet, det första i listan, och samma rad vad felet än är. Ett rum utan bild räknas dit.
- **`utbud.ts` läses bara av servern.** Listan över rummen bär källa, licens och filnamn. En fil i webbläsaren tar bara typerna därifrån, och `prov/utbud.test.ts` fäller den annars.
- **Stegens egna länkar bär inga val.** Fliken minns de senaste, i `minnet.ts`, och de gäller bara när adressen inte har något val.
- **Ett nytt val** är en ny fråga i `sidor.ts`, `Scenval` och `VALEN` i `valen.ts` och en lista i `utbud.ts`.

Varje plats på sidan är en egen fil i `app/(studion)/4-gra-studio/`, så att två leveranser inte skriver i samma:

| Fil | Plats |
|---|---|
| `gra-studio.tsx` | Håller valen, skriver adressen och sätter ihop platserna. På en smal skärm följer scenen med överst, och det andra i dess spalt står efter valen |
| `minnet.ts` | De senaste valen i fliken |
| `scen.tsx` | Scenen. 3D-koden hämtas först när sidan visas, och scenen stängs när sidan lämnas. *Dator*, *Telefon* och *Enkel* startar om den och följer inte med i länken |
| `valj.tsx`, `lagg-till.tsx` | Bakgrund och bord, under *Fler val* sko och slask, och under *Lägg till* en egen färg. En egen bild kommer med sin uppladdning i etapp 6 |
| `kopiera.tsx`, `kopiera.ts` | *Kopiera länken*. Saknas urklippet eller säger det nej visas länken i ett fält. Det prövas i `kopiera.ts`, utan webbläsare |
| `prova-film.tsx` | Rutan för egna filmklipp, under valet *Film*. Stängs den släpps filmerna och bordet töms |
| `spela.tsx`, `korten.tsx`, `rundan.tsx`, `prova-docka.tsx` | Säger bara vad som kommer. Den leverans som bygger platsen byter ut filen |

Under *Dealer* väljer man *Docka* eller *Film*. Dockan syns inte än. Ett nytt slag är en rad i `dealerslag.ts` och ett namn i `texter/gra-studio.ts`. `scen.tsx` ger scenen till sidan genom `vidScen` när den är klar, och null när den stängs. På ytan som ritar säger `data-scen` om scenen är `laddar`, `klar` eller `fel`, och `data-bakgrund` vilken bakgrund som syns just nu. Klickprovet läser dem.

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

## Vem som kommer in

| Besökare | Får |
|---|---|
| Scoutkonto med vyn *Utvecklare* | Sidan |
| Scoutkonto utan vyn | *Du har inte tillgång*, 403, med *Logga ut* |
| Alla andra | Webbens `/logga-in?till=/studio/…`, och tillbaka till samma sida efteråt. Valen i steg 4 följer inte med, så sidan säger att den som öppnar länken ska vara inloggad först |

*Något gick fel* har också *Logga ut*. Den som bara har vyn *Utvecklare* skickas hit av både inloggningen och rollvalet, och hittar annars ingen utloggning när studion är trasig.

**Värden.** Webben skickar `/studio` vidare hit, så värden i begäran är studions egen, och `grund/konton` svarar bara på `PUBLIK_ADRESS`. Därför skriver `publikaHuvuden` om värd och protokoll före prövningen. Värdprövningen skyddar alltså inte här. Kvar är sessionen, kakan som bara följer med till webbens adress, och `origin` och `sec-fetch-*`, som aldrig får skrivas om. En kommande rutt i studion måste gå genom `publikaHuvuden` den också.

## Inställningar

| Namn | Till | Om det saknas |
|---|---|---|
| `PUBLIK_ADRESS` | Webbens adress, exakt som i webben | Varje sida säger *Något gick fel* |
| `STUDIO_DATABAS_URL` | Databasen, med rollen `studio`. En annan roll nekas | Den som är utloggad går till inloggningen. En inloggad får *Något gick fel* |

Tre till är valfria och gäller bara steg 4. De läses i `filer.ts`, och ett trasigt värde räknas som tomt:

| Namn | Till | Om det saknas |
|---|---|---|
| `FILVARD` | Det publika lagrets värd, utan `https://`. Säkerhetsregeln för steg 4 släpper fram den | Bara filer på den egna adressen går att hämta |
| `BORDSFIL` | Bordets 3D-fil: en väg på den egna adressen, till exempel `/lokala-filer/bord.glb`, eller en https-adress på `FILVARD` | *Bordet går inte att visa här än* |
| `RUMSBILDER` | Början på adressen till rummens bilder, bara på den egna adressen, till exempel `/lokala-filer/rum/`. Rummets id läggs till | Rummen går inte att välja, och sidan säger det |

**Rummen ur lagret återstår.** Där har varje bild en egen adress, med filens id och avtryck, så en gemensam början räcker inte. Den leverans som lägger dörren `lasStudioval` i `innehall/scener` byter ut `RUMSBILDER` mot adresserna därifrån.

Inget annat läses, och inget behövs för att bygga. Namnet på det som saknas står i loggen, aldrig värdet. Webben hittar studion genom sin egen inställning, `STUDIO_ADRESS`. Saknas den säger rollvalet *Kommer* på *Utvecklare*, och `/studio` finns inte.

## Kommandon

| Kommando | Gör |
|---|---|
| `node prov/klick/start.ts`, i roten | Startar webben och studion med en egen databas och provkonton |
| `node verktyg/prov.ts ytor/studio`, i roten | Kör proven |
| `npm run typer`, `npm run bygg`, i den här mappen | Typkontroll och bygge |
