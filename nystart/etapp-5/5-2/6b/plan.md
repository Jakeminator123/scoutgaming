# 5.2 leverans 6b: bakgrund och bord

**Slutsats:** under *Mer* väljer spelaren bakgrund och bord bland det som finns i spelbolagets tilldelade scener, och bilden byts direkt. Servern gör listan, och webbläsaren sparar bara två id:n. Ett val som inte står i listan ger förvalet. Omkring 850 rader med prov (skattat, förplanen sa 350), i tre delar. Ingen databasfil, inget nytt yttre beroende och inget i pengar, utfall eller behörighet.

## 1. Innehåll

| Fil | Ändring |
|---|---|
| `spel/blackjack/klient/utseendeval.ts` | Ny, ren. Listans typ, det sparade valet, vad som gäller, och bytet mot uppspelaren |
| `spel/blackjack/klient/Utseende.tsx` | Ny. Två rader i *Mer*, *Bakgrund* och *Bord*: en ruta per val med färg eller bild, och namnet |
| `Mer.tsx` | En rad i dialogen, sist, och ett fält i `Konsoldel` |
| `Dealerbild.tsx` | Effekten som byter kör `bytUtseende`. Scenen startas aldrig om av ett byte |
| `Spelbord.tsx`, `texter.ts`, `package.json` | Valet till `Dealerbild` och konsolen, orden på svenska och engelska, och dörren |
| `ytor/webb/…/[spelbord]/bordsval.ts` | Ny. Läser `lasBolagsval` för spelets bolag och gör listan |
| `bordsstart.ts`, `bordsscen.ts`, `page.tsx` | Bolagets id i `scen`, som stannar på servern. Tidsgränsen delas. Sidan skickar `utseende` |
| `prov/klick/startprogram/rumsscener.ts` | Ny. Två scener med varsitt rum och bord till Provbolaget, och en till ett annat bolag |
| `prov/klick/start.ts` | Kommandot lägger in rumsscenerna. `startaAllt` gör det inte, så att andra provs listor är orörda |
| `prov/klick/startat/sidan/utseendet.ts` | Ny. Stegen i klickfallet |

**Så fungerar det**
- **Listan:** bakgrunder och bord ur `lasBolagsval(tx, spelets bolag, lagrets adress)`. En platt bild går inte att visa bakom dealern och är inte med. Bord med en annan form än scenens är inte heller med, oavsett dealer: uppspelaren nekar dem. Bara id, namn och utseende går ut. Dealrar, scener och andra bolag gör det aldrig.
- **Förvalet står alltid först:** det är scenen som bordet redan visar, med bolagets val. Det känns igen på bordets id och på att bakgrunden är exakt lika. Finns det inte kvar i bolagets scener läggs det först ändå, och en sådan bakgrund heter *Spelets egen*. Väljer spelaren det första töms det sparade, så att nästa byte hos bolaget syns.
- **Inget menyval** utan lager, utan scen, med en dealer som inte är en docka, när läsningen faller eller tar över en sekund, när scenen har fallit, eller när varken bakgrund eller bord har två val. En rad med ett enda val visas inte.
- **Ett tryck väljer och stänger *Mer*.** Dialogen täcker bordet och tonar ner det, så annars syns inte bytet. Valet går aldrig genom `vidTryck`: det skickar inget kommando och väntar inte på något.
- **Sparat** under en nyckel i webbläsaren, lika för alla bord. Går det inte att läsa eller spara gäller valet under besöket.
- **Ett byte som inte går** lämnar den förra bilden kvar. Ett sparat rum vars bild saknas ger studion, aldrig ett platt bord.
- **Bilden i rutan** hämtas med `crossOrigin="anonymous"`. Annars kan webbläsaren spara ett svar som 3D-koden sedan inte får läsa.

- **Två bord som ser likadana ut är ett val:** det första i listan, alltså förvalet när det är ett av dem. Annars stängs *Mer* utan att något händer.
- **På telefon** har fältet under dealern det valda bordets färg, dämpad när den är ljus. Ett platt bord är grönt som förut.

**Avviker från förplanen**
- `PlattBord.tsx` ändras också, för fältets färg på telefon.
- `Spelbord.tsx` ändras också. Den äger scenen och är den enda som når både bilden och menyn.
- Rumsscenerna är nya. Startprogrammet ger redan tre bakgrunder och flera bord, men bara färger och studion. Ett rum är det ägaren vill se, och det enda som har en bild som kan saknas.

**Lämnas:** val med filmdealer (PR 7, samma regel om form). Byte av scen mitt i besöket. Platta bilder, tills scenen kan visa dem. Ett val som följer kontot.

## 2. Det ägaren ser

1. `node prov/klick/start.ts --med-spel --port 4820`. Med `--docka`, `--filer` och `--bilder` syns de riktiga.
2. Öppna adressen till *Dealerbordet* som skrivs ut, skapa ett spelarkonto hos Provbolaget och ta en ruta.
3. Tryck *Mer* och välj en bakgrund. Bilden byts direkt. Gör samma sak med ett bord, också mitt i en hand.
4. Ladda om: valet ligger kvar. Spela klart. Saldot stämmer med *Historik*.

*Kvällsbordet* och *Nattbordet* är platta och har inget val. Det gäller också webben i molnet tills ett lager är inställt.

## 3. Dörrar

```ts
// @scout/spel-blackjack-klient/utseendeval (ny export). Typerna skrivs först av allt.
/** namn är null för en bakgrund som inte längre finns i bolagets scener. */
export type Bakgrundsrad = { readonly id: string; readonly namn: string | null; readonly visning: Bakgrundsvisning };
/** Den första i varje lista är förvalet. Ingen av dem är tom. */
export type Utseendelista = { readonly bakgrunder: readonly Bakgrundsrad[]; readonly bord: readonly Bord[] };
/** null: förvalet. */
export type Sparat = { readonly bakgrund: string | null; readonly bord: string | null };
export type Lagring = { getItem(nyckel: string): string | null; setItem(nyckel: string, varde: string): void };
export function lasSparat(text: string | null): Sparat;                       // trasigt ger förvalet, kastar aldrig
export function valtUtseende(lista: Utseendelista, sparat: Sparat): { bakgrund: Bakgrundsrad; bord: Bord };
export function skapaUtseendeval(lagring: () => Lagring): {                    // samma objekt ur las() tills något ändras
  las(): Sparat; lyssna(ritaOm: () => void): () => void; valj(lista: Utseendelista, del: keyof Sparat, id: string): void;
};
/** Kastar aldrig, och lämnar inget ofångat löfte. */
export function bytUtseende(yta: Pick<Uppspelare, 'bytBord' | 'bytBakgrund'>, fore: Visat, nu: Visat, telefon: boolean): void;
export type Visat = { readonly bakgrund: Bakgrundsvisning; readonly bord: Bord };

// Spelbordsval (./spelbord) får ett fält. Saknas det, eller är det null, finns inget menyval.
utseende?: Utseendelista | null;

// ytor/webb …/[spelbord]
type Oppen = { /* som i dag */ scen: { bolagId: string; sceneId: string; version: number; val: Scenbyte } };  // stannar på servern
export function utseendelistan(scen: Spelscen, val: Pick<Bolagsval, 'bakgrunder' | 'bord'>): Utseendelista | null;  // ren
export function lasBordsval(bolagId: string, scen: Spelscen | null, val?: { lager?: Lager | null; las?: typeof lasKalla; gransMs?: number }): Promise<Utseendelista | null>;

// prov/klick/startprogram/rumsscener.ts
export function geRumsscener(igang: Pick<Startat, 'databas' | 'filer'>, bolag: { slug: string; annat?: string }): Promise<void>;
```

`bolagId` är spelets bolag ur `lasSpelstart`, aldrig spelarens och aldrig något ur webbläsaren. Scouts spelare får alltså samma lista som bolagets egna.

## 4. Prov

Flyttade från gamla repon: 0. **S** = ska ses falla en gång. Antalen är skattade.

| Var | Prov | Fall |
|---|---|---|
| `klient/prov/utseendeval` | **S** Ett annat bolags id, ett id som inte finns, trasig text, fel typer och en lagring som kastar ger förvalet. Den ena delen gäller fast den andra är okänd | 2 |
| | Välj, läs igen ur samma lagring, och tillbaka till förvalet som töms | 1 |
| | **S** Samma inspelade hand med ett byte vid varje tid, mot en uppspelare som byter, en som kastar och en vars hämtning hänger eller nekas: bild, öppna knappar, kort i scenen och skickade kommandon är desamma som utan byte | 1 |
| `ytor/webb/prov/bordsval` | **S** Frågan ställs med spelets bolag, också för Scouts spelare. Svaret bär bara id, namn och utseende: ingen dealer, scen eller bolag | 2 |
| | Förvalet först, en gång, också när det är återkallat. En annan form och en platt bild är inte med. Ett enda val av varje, eller en tom lista, ger null | 3 |
| | **S** Utan lager eller scen ställs ingen fråga. En läsning som faller eller hänger ger null, och bordet öppnar | 2 |
| `ytor/webb/prov/bordssida`, `bordsscen` | Ändras: `bolagId` är med i `scen`, och sidan skickar bara `scen` och `utseende` | 0 |
| `prov/klick`, sist i `spelaren.test.ts` | **S** Ett fall, under tio sekunder. Webbläsaren bär det andra bolagets bakgrund från början: förvalet syns, och sidan har varken dess id eller namn. Mitt i en giv (den som `dealern.ts` redan skriver): *Mer*, en färg, vänta tills ritytans övre högra hörn har den, och scenens kort är sidans. Ladda om: valet ligger kvar i menyn och i bilden. Konsolen är tom | 1 |

Att ett bolag bara får sina egna scener, och att en återkallad scen försvinner, prövas redan mot databasen i `innehall/scener/prov/bolagsval.test.ts`. Att en scen inte ändrar saldot prövas i `prov/hand`. Inget prov väntar på en tid, bara på det sidan visar.

## 5. Beroenden och `granser.json`

Inget nytt yttre beroende. Klienten och webben har redan paketen de behöver, så ingen ny rad väntas i någon `package.json` utom klientens nya export, och ingen i `granser.json` eller låsfilen. Det prövas med `npm run granser`.

**Till ledaren**
- Webben i molnet får valet först när lagret är inställt och bolagets scener har dealer och bord med filer. Det kräver ägarens ja.
- Lagrets värd måste tillåta läsning från webbens adress. Det krävs redan för dockan.
- Hur lång tid hela `spelaren.test.ts` tog skrivs i kvittot. Taket är 240 sekunder.

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---|
| `klienten` | `spel/blackjack/klient/` | 400 |
| `webben` | `ytor/webb/` | 220 |
| `startet` | `prov/klick/` | 230 |

`klienten` skriver typerna i `utseendeval.ts`, exporten och fältet i `Spelbordsval` först av allt. De andra läser dem. `startet` börjar med rumsscenerna och kör klickfallet när de andra två är klara. Inget behöver flyttas till nästa leverans.
