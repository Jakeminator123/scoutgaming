# 6.4-5-dorrar: ett oklart köp reds ut genom att leta hos leverantören

**Slutsats:** två delar, skattat 420 rader med prov, allt i `grund/jobb`. `redUt` får valet `leta`, `sparaHittad` skriver numret som sökningen gav, och `lasLetuppgift` ger jobbet det som sökningen behöver. Ingen databasfil, inget beroende och ingen ändring i `granser.json`. Köpen är avstängda före och efter.

## 1. Innehåll

| Fil | Gör | Rader |
|---|---|---:|
| `typer.ts` | Typen `Letuppgift`, efter `Koputfall` | 12 |
| `fel.ts` | Felkoden `har_nummer`, 409, sist i listorna | 4 |
| `las.ts` | `lasLetuppgift` | 20 |
| `red-ut.ts` | Valet `leta` i `redUt`, och `sparaHittad` | 55 |
| `skicka.ts` | Bara ordet `export` på mönstret `UPPGIFT`, så att numret prövas på ett enda sätt | 1 |
| `index.ts` | Släpper ut `sparaHittad`, `lasLetuppgift` och typen | 3 |
| `LAS-MIG.md` | Tabellen över dörrar, *Ett oklart köp reds ut av en människa*, och punkt 5 under *Öppna spärren* (jobbkoden för `red-ut-kop` saknas än) | 25 |
| `prov/red-ut.test.ts`, `prov/red-ut-samtidigt.test.ts`, vid behov `prov/hjalp-kop.ts` | Avsnitt 4 | 300 |

**Avgöranden**

1. **Uppgiften blir `{ kop, hamta: true, leta: true }`:** hämta resultatet, men leta efter numret först. Bara `hamta: false` betyder att en människa har sagt att köpet aldrig skickades, så `avslutaKop` nekar `aldrig_skickat` från ett sökande jobb utan att ändras. De två gamla valen har samma uppgift som i dag. Valet är ja eller nej och inte en kod, så `KODFALT` rörs inte.
2. **`leta` prövas som `aldrig-skickat`:** det utpekade kontot, ett öppet köp och köpets eget jobb slut. `submitted` utan nummer räknas som oklart, för städningen gör det till `unknown`. Har köpet ett nummer blir det `har_nummer`, och då gäller *hämta resultatet*. Det gäller också ett sent klick medan jobbet som hittade numret pågår. Inget köas då.
3. **Ett jobb per köp, vilket val det än är.** Målet är detsamma för alla tre, så databasens index släpper in ett. Samma val igen ger samma jobb, ett annat val ger `pagar_redan`.
4. **`sparaHittad` kräver ett `red-ut-kop` som pågår, är arbetarens, gäller köpet och har `leta: true`**, läst ur raden och aldrig ur `hamtat`. Är jobbet slut, omtaget eller någon annans blir det `forlorat`. Fel köp, fel jobbtyp, ett annat val eller ett avslutat köp ger `saknas`.
5. **Numret skrivs bara där det saknas.** Samma nummer igen skriver inget. Ett annat nummer ger `har_nummer`. Står numret redan på ett annat köp nekar databasens unika index, och det blir `felformad` med fältet `uppgift`, utan numret i felet.
6. **Läget blir `submitted`,** som när svaret kommer direkt. Köpet spärrar målet och räknas med högsta priset tills `avslutaKop` är sparad.
7. **En tom sökning anropar ingen dörr.** Köpet står kvar som oklart.
8. **Låsordningen är den som finns:** `red-ut-kop`-jobbets rad, köpets jobb, och sedan köpet i en egen fråga. `sparaHittad` går genom samma `lasLast`. Den ska vara först i en egen transaktion: är jobbets rad redan ändrad där kan den och ett samtidigt `redUt` vänta på varandra. Det skrivs i filens huvud.
9. **Tiden då köpet skickades står inte i databasen.** `skickatEfter` är när köpets jobb startade. Ett betalt jobb startas en gång, så köpet skickades aldrig tidigare. Det räcker som undre gräns i en sökning.
10. **`lasKopetsUppgift` ur planen för 6.7-F7 byggs inte.** Jobbtypen och uppgiften ges redan av `lasJobb` och `lasPayload` på köpets `jobbId`.

**Läst i schemat:** `dealerworker` får skriva `state` och `provider_task_id`, och ingen utlösare på `studio.purchases` rör de kolumnerna. `red-ut-kop` går in också medan personen raderas.

**Lämnas till 6.4-5:** jobbkoden för `red-ut-kop`, rutten `POST kop/[id]/red-ut`, knappen och skärmen.

## 2. Det ägaren kan se

Inget på skärmen. Från repots rot visar `node prov/databas/kor.ts grund/jobb` ett köp vars svar försvann: det hittas på sin referens och avslutas, med en enda beställning.

## 3. Dörrar

`exports` ändras inte. Nytt i `@scout/grund-jobb`, och typen också i `./typer`:

```ts
/** Det som sökningen behöver om köpet, och inget mer. */
export type Letuppgift = {
  /** Köpets id, som följde med beställningen. */
  readonly referens: string;
  readonly leverantor: string;
  /** Köpets jobbtyp. string som i Jobb. */
  readonly typ: string;
  /** När köpets jobb startade. Köpet skickades aldrig tidigare. */
  readonly skickatEfter: Date;
};

redUt(tx: Tx, val: { kopId: string; hur: 'hamta' | 'aldrig-skickat' | 'leta'; kontoId: string; nu: Date }): Promise<{ jobb: Jobb; ny: boolean }>;

/** Skriver numret som sökningen gav. Bara för ett red-ut-kop som pågår, gäller just det köpet och ska leta. */
sparaHittad(tx: Tx, hamtat: Hamtat, val: { kopId: string; uppgift: string }): Promise<void>;

/** null när köpet inte finns, inte är öppet eller redan har ett nummer: då finns inget att leta efter. */
lasLetuppgift(db: Las, kopId: string): Promise<Letuppgift | null>;
```

Ny `JobbFelKod`: `har_nummer` (409), *köpet har redan leverantörens nummer*. `avslutaKop` och `lasKop` är oförändrade. Ingen utanför mappen räknar upp koderna.

## 4. Prov

Inget flyttas ur de gamla repona. **S** ska ses falla en gång, genom att skyddet tas bort för hand. Ingen port behövs.

`red-ut.test.ts` (PGlite):

- **Hela vägen:** en rad till i det första provet. Svaret försvinner, `leta` två gånger ger ett jobb, numret sparas och köpet avslutas som lyckat. Ett nytt köp av målet nekas ända till avslutet. Leverantören är anropad en gång.
- **Nej i `redUt`:** ett annat konto, okänt, godkänt och avslutat köp ger `saknas`, ett pågående jobb `pagar_redan`. **S** Med nummer: `har_nummer`. Inget köas.
- **Tom sökning:** jobbet tar slut. Köpet är `unknown`, spärrar målet och räknas med högsta priset. **S** `aldrig_skickat` från det sökande jobbet nekas, och lyckat och misslyckat utan nummer likaså. Sedan går både ett nytt `leta` och en människas `aldrig-skickat`.
- **Nej i `sparaHittad`, och raden är orörd:** **S** ett annat köp än jobbets, en annan jobbtyp, jobb med de två andra valen, **S** jobbet slut eller omtaget, fel arbetare, försök eller starttid, ett nummer med fel tecken, **S** ett annat nummer, ett nummer som står på ett annat köp (felet bär inte numret), ett avslutat köp, och rollen `studio` (42501).
- **Avbrott mellan `sparaHittad` och `avslutaKop`:** jobbet tappas och tas om. `lasLetuppgift` ger null, numret står på köpet och det avslutas. En sökning, en beställning, ett avslut.

`red-ut-samtidigt.test.ts` (riktig PostgreSQL, två anslutningar). Den första står kvar före COMMIT, och varje fall körs både sparat och ångrat:

- **S** Två `leta`: ett jobb.
- `leta` mot `aldrig-skickat`, åt båda hållen: det ena köas, det andra får `pagar_redan`, och köpet får ett utfall.
- `sparaHittad` mot `redUt` med `hamta` och med `leta`: sparat ger `pagar_redan` och `har_nummer`, ångrat ger `felformad` och samma jobb.
- **S** `sparaHittad` två gånger: samma nummer går, ett annat ger `har_nummer`, och raden har det första.
- Det första svaret kommer sent, efter `sparaHittad`: med samma nummer ändras inget, och med ett annat står det hittade kvar.
- Anslutningen bryts före COMMIT: köpet är orört. Bryts den efter: samma anrop igen skriver inget.

`kop-avstangd.test.ts` är orört och grönt. Dess filter på namn ser inte de två nya dörrarna. De köper och skickar inget.

**Körs:** `npm run typer`, `npm run lint` (till en fil), `npm run granser`, `npm run form`, `node verktyg/repo.ts`, `node prov/databas/kor.ts grund/jobb`, och `modell-kop.test.ts` och `film-kop.test.ts` i `tjanster/dealerworker/prov`, som läser dörrarna.

## 5. Beroenden och `granser.json`

Inget ändras, inte heller i låsfilen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `dorrarna` | `grund/jobb/typer.ts`, `fel.ts`, `las.ts`, `red-ut.ts`, `skicka.ts`, `index.ts`, `LAS-MIG.md` | Inget. Skriver typen, felkoden och signaturerna **först av allt** |
| `proven` | `grund/jobb/prov/red-ut.test.ts`, `red-ut-samtidigt.test.ts`, `hjalp-kop.ts` | Signaturerna i avsnitt 3. Skriver proven mot planen, inte mot koden |

## Till ledaren

1. **Så ska `red-ut-kop` använda dörrarna (6.4-5):**
   1. Läs köpet med `lasKop(db, { id: payload.kop })`. Är det slut: jobbet är klart, inget skrivs.
   2. `hamta: false`: `avslutaKop` med `aldrig_skickat` i `las`, före `klart`.
   3. `leta: true` och inget nummer: `lasLetuppgift`, och sedan leverantörens `leta(referens)` utanför varje transaktion.
      - **En träff:** `sparaHittad` i en egen transaktion, sparad före nästa anrop.
      - **Ingen:** framsteget `hittades-inte` och jobbet klart. Köpet rörs inte.
      - **Flera, eller någon annans:** klienten kastar redan `leverantor`. Jobbet misslyckas utan omtag, och köpet står kvar som oklart.
      - **Inget svar:** klienten ber om omtag, högst tre försök.
      - **`har_nummer` ur `sparaHittad`:** tjänsten säger ett annat nummer än det sparade. Misslyckas utan omtag, så att en människa ser det.
   4. Med nummer: `hamtaKopet` med uppgiften ur `lasPayload(db, kop.jobbId)`. Den avslutar köpet i `las`. Ett omtag efter punkt 3 börjar här, utan ny sökning.
2. **Rutten får ett tredje val,** med samma rätt `jobb.kopa`. Tabellen i `plan-6-2.md` har två. `har_nummer` betyder att sidan ska erbjuda *Hämta resultatet*.
3. **Kvar före köpen:** att den riktiga tjänsten går att fråga på vår referens (punkt 7 under *Öppna spärren*). Dörrarna hjälper inte utan det.
4. **Två filer utöver uppdragets lista:** `fel.ts` för den egna felkoden och ett ord i `skicka.ts`. Jobbtypernas lista rörs inte.
