# Studion

Sidorna där Scout gör en dealer och sätter ihop scener: en första sida och fem steg i två avdelningar, *Skapa dealer* och *Studion*. Än säger varje steg bara vad det ska göra och när det byggs. Hur de ska bli går att klicka igenom i förhandsvisningen i [webben](../webb/LAS-MIG.md). Den leverans som bygger ett steg byter ut stegets sida här och stryker det i förhandsvisningen.

Studion är ett eget projekt under `/studio` på webbens adress. Då finns varken webbens databasadress eller spelserverns hemlighet i dess process, och `granser.json` fäller en import av plånboken och ingressen.

| Fil | Innehåll |
|---|---|
| `steg.ts` | Stegen, avdelningarna och `studioadress()`. Enda stället som skriver `/studio`. Ren kod |
| `sidor.ts` | Enda listan över sidorna. Alla kräver Scout och vyn `utvecklare` |
| `sida.ts` | `skyddadSida`. Varje sida går genom den. `publikaHuvuden` sätter webbens adress |
| `miljo.ts` | De två inställningarna, och kopplingen till konton och databas |
| `proxy.ts` | Körs före varje sida: tvättar huvuden, sätter säkerhetsregeln och sidans adress |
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

## Vem som kommer in

| Besökare | Får |
|---|---|
| Scoutkonto med vyn *Utvecklare* | Sidan |
| Scoutkonto utan vyn | *Du har inte tillgång*, 403, med *Logga ut* |
| Alla andra | Webbens `/logga-in?till=/studio/…`, och tillbaka till samma sida efteråt |

*Något gick fel* har också *Logga ut*. Den som bara har vyn *Utvecklare* skickas hit av både inloggningen och rollvalet, och hittar annars ingen utloggning när studion är trasig.

**Värden.** Webben skickar `/studio` vidare hit, så värden i begäran är studions egen, och `grund/konton` svarar bara på `PUBLIK_ADRESS`. Därför skriver `publikaHuvuden` om värd och protokoll före prövningen. Värdprövningen skyddar alltså inte här. Kvar är sessionen, kakan som bara följer med till webbens adress, och `origin` och `sec-fetch-*`, som aldrig får skrivas om. En kommande rutt i studion måste gå genom `publikaHuvuden` den också.

## Inställningar

| Namn | Till | Om det saknas |
|---|---|---|
| `PUBLIK_ADRESS` | Webbens adress, exakt som i webben | Varje sida säger *Något gick fel* |
| `STUDIO_DATABAS_URL` | Databasen, med rollen `studio`. En annan roll nekas | Den som är utloggad går till inloggningen. En inloggad får *Något gick fel* |

Inget annat läses, och inget behövs för att bygga. Namnet på det som saknas står i loggen, aldrig värdet. Webben hittar studion genom sin egen inställning, `STUDIO_ADRESS`. Saknas den säger rollvalet *Kommer* på *Utvecklare*, och `/studio` finns inte.

## Kommandon

| Kommando | Gör |
|---|---|
| `node prov/klick/start.ts`, i roten | Startar webben och studion med en egen databas och provkonton |
| `node verktyg/prov.ts ytor/studio`, i roten | Kör proven |
| `npm run typer`, `npm run bygg`, i den här mappen | Typkontroll och bygge |
