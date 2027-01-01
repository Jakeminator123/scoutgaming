# 6.2-1: Förval, Variant, Välj bort och Godkänn på kartan

**Slutsats:** Kartan i steg 3 visar dealerns egna klipp och sparar valen genom `PUT /api/klippval`. Samma val finns i steg 4. En ny rutt godkänner ett filmklipp. Högerrutans ordning blir en regel i ren kod. Ingen databasfil, inget nytt beroende, ingen ändring under `innehall/`. Skattning: 1 900 rader med prov.

## 1. Innehåll

Sökvägarna utan mapp ligger i `ytor/studio/app/(studion)/3-rorelser`.

| Fil | Vad |
|---|---|
| `hogerruta.ts` (ny) | Regeln: läget, den enda fyllda knappen, vad som står bredvid och vad som ligger under *Mer* |
| `karta.ts` | Ett klipp bär dealerns val. Nytt hålskäl `utan-forval`: i dag säger ett kort med bara varianter att alla är bortvalda |
| `underlag.ts` | Läser dealrarna och lägger valen över standardlistan, på servern. `kartunderlag()` är oförändrad |
| `hogerruta.tsx`, `klippen.tsx`, `halet.tsx`, `spelruta.tsx` | Ritar det regeln säger. Uppspelningen ändras inte, bara om *Spela* är fylld |
| `granska-klipp.tsx` (ny) | *Godkänn* och *Underkänn* |
| `page.tsx`, `kartan.tsx` | Dealern väljs med länkar, `?dealer=<id>`. Dockan är förvald |
| `ytor/studio/delar/klippval.tsx` (ny) | *Förval*, *Variant*, *Välj bort* och *Ångra*. Steg 3 och 4 delar den |
| `ytor/studio/delar/klippforsok.ts` (ny) | Försöket utan React: spara, ångra, krock och tappat svar |
| `ytor/studio/klippvalsrutter.ts` | Kontraktet: granskningens kropp och svar, och raden som går till webbläsaren |
| `ytor/studio/app/api/klipp/[id]/granska/` (ny) | `route.ts`, `rutt.ts` och `indata.ts` runt `granskaFilmklipp` |
| `ytor/studio/sidor.ts` | `/3-rorelser` får frågan `dealer` |
| `4-gra-studio/page.tsx`, `gra-studio.tsx`, `rundan.tsx` | Rundan visar ledets klipp med den delade komponenten |
| `ytor/studio/texter/` | `klippval.ts` (ny), `kartan.ts`, `gra-studio.ts`, steg 3 i `studio.ts` och en mening i `lagg-ut.ts` |
| `prov/klick/startprogram/provklipp.ts` (ny) | Två påhittade, ogranskade rörelser på *kort 1 till plats 2*, för `--med-spel` och klickfallet |

**Regeln**

| Läge | Fylld | Bredvid | Under *Mer* |
|---|---|---|---|
| Hål | ingen | | |
| Kortet har ett nytt klipp | *Godkänn* på det första nya | *Underkänn*, *Spela* | *Justera*, *Tagningen*, *Andra vägar* |
| Bara granskade klipp | *Spela* | de tre valen per klipp | *Justera*, *Tagningen*, *Underkänn* för ett godkänt filmklipp, *Andra vägar* |
| Justera är öppet | som i dag | | |

*Justera* öppnas bara för en rörelse med spår. Efter *Klar* är *Mer* öppen och fokus står på *Justera*.

**Så beter sig valen**

- **Läget står i ord:** *Förval: spelas*, *Variant: spelas ibland*, *Bortvalt: spelas aldrig*, *Nytt: inte granskat*, *Underkänt*, *Godkänt, inte valt än*. Ett nytt klipp som redan står i en godkänd version säger att det redan spelas.
- **Servern är facit.** Under ett försök står *Sparar*. Efter varje svar läser sidan om. En krock eller ett nej ger en mening, och raden visar det som är sparat. Kommer inget svar läser sidan inte om, och meningen säger att raden kan vara gammal.
- **Samma val igen** skickar inget, och ett andra tryck under försöket sväljs.
- **Ångra** gäller det senaste valet i fliken: en begäran per ändrad rad, i ordning, med revisionen ur svaret. Ett nytt klipp har inget val att gå tillbaka till, så efter *Godkänn* och *Underkänn* på det finns ingen *Ångra*.
- **Dockans rörelse:** *Godkänn* blir förval på ett kort utan förval, annars variant. *Underkänn* blir bortvald, och går att välja igen. **Filmklippet** går genom den nya rutten. Ett underkänt går inte att välja, men att godkänna.
- **Ett klipp utan färdig rörelse** får väljas, och raden säger att scenen inte går att lägga ut förrän klippet är bortvalt.
- **Steg 4:** *Korten* och *Det som saknas* följer dealerns sparade val. Ett val gäller nästa hand. Handen och Rundan startar inte om när sidan läser om.

**Avvikelser**

- Samma tryck en gång till tar inte bort valet, som i casino. Då hade ett dubbeltryck ångrat sig självt. *Ångra* gör det.
- Knappar med `aria-pressed`, inte radioknappar: med piltangenter hade varje steg sparats.
- *Spela* är fylld på ett granskat kort, fast planen säger ingen. Så är det i dag.
- Stegets *Välj bort* i Rundan gällde bara fliken. Det sparas nu.

**Lämnas:** direktivet, *Hur ofta* och slutord (6.2-2), dra (6.2-3), radera (6.2-4), passar inte längre (6.2-5), egna klipp bakade och spelade på kartan (6.4-1), beställ (6.4-2), filmen spelad på kartan (6.5-3) och en filmdealer i en utlagd scen (5.2 PR 7). Tills dess säger ett klipp utan egen fil att det inte går att spela här än.

## 2. Det ägaren ser

Från repots rot: `node prov/klick/start.ts --port 4850 --med-spel`, sedan Studion och steg 3.

1. *Kort 1 till plats 2* har tre klipp: listans, och två nya med *Godkänn* och *Underkänn*.
2. Godkänn ett, gör det till förval, välj bort listans och ångra.
3. Välj bort alla: kortet säger varför det är tomt och vad som behövs.
4. Steg 4, spela *Dealern har blackjack*, öppna *Kort 1 till plats 2* i Rundan: samma val. Ett byte där syns på kartan.
5. Steg 5 säger att valen följer med.

Bara de 74 första rörelserna är inlagda. De andra rutorna säger att klippet inte går att välja än. Utan `--med-spel` visas kartan utan knappar.

## 3. Dörrar

Inga ändrade `exports`. Inom `ytor/studio`:

```ts
// klippvalsrutter.ts, bara typer. Aldrig avtryck, sökväg eller underlag.
type Klipprad = {
  klipp: Klippref; kort: Klippkort; namn: string; granskning: Granskning;
  val: Klippval; listans: Klippval | null; valt: boolean; // valt: false är "inte valt än"
  revision: number | null; fil: string | null;            // fil: null går inte att spela här än
};
type Kartdealer = { id: string; namn: string; slag: 'docka' | 'film' };
type Dealerkarta = { dealer: Kartdealer; rader: readonly Klipprad[] };
type Klippvalsprops = { dealerId: string; rader: readonly Klipprad[] }; // ett korts klipp
type Granskningsbegaran = { dealerId: string; sag: Granskning; svar: 'godkand' | 'underkand' };
type Granskningssvar = { utfall: 'sparat' | 'oforandrat'; granskning: Granskning };
// POST /studio/api/klipp/[id]/granska: scout, utvecklare, innehall.skriva. 200, 400, 401, 403, 404 saknas, 409 inaktuell

// 3-rorelser/underlag.ts, bara på servern
lasKartdealrar(tx: Tx): Promise<readonly Kartdealer[]>;        // dockans först, utan henne när ingen lista är inlagd
lasDealerkarta(tx: Tx, dealer: Kartdealer): Promise<Dealerkarta>;
kartanFor(karta: Dealerkarta | null): Kartunderlag;            // null: standardlistan utan knappar

// 3-rorelser/hogerruta.ts
type Knapp = 'godkann' | 'underkann' | 'valen' | 'spela' | 'justera' | 'tagningen';
hogerruta(val: { ruta: Ruta; vag: Vag | null; justerar: boolean; harSpar: boolean }):
  { lage: 'hal' | 'nytt' | 'granskat' | 'justera'; fylld: Knapp | null; bredvid: readonly Knapp[]; mer: readonly Knapp[] };

// delar/klippval.tsx
Klippval(props: Klippvalsprops): ReactNode;
```

Kontot som granskar kommer ur sessionen, aldrig ur kroppen. Rutten skriver genom `granskaFilmklipp` och prövar sedan kontot igen med `lasOmAktor`.

## 4. Prov

0 flyttas: casinos enda fall om klippval flyttades i 6.2-F2. Nya, omkring 36:

| Var | Fall |
|---|---|
| `3-rorelser/prov/hogerruta.test.ts`, 8 | Varje läge; aldrig mer än en fylld; varje knapp på exakt en plats; *Justera* bara med spår |
| `3-rorelser/prov/karta.test.ts` och `underlag.test.ts`, 8 | `utan-forval`; bortvalt är inte ogranskat; ett eget klipp hamnar på rätt kort; en okänd handling stoppar inte sidan; inget avtryck skickas; utan lista är kartan som i dag |
| `delar/prov/klippforsok.test.ts`, 11 | Dubbelt tryck ger en begäran; samma val ger ingen; krock och tappat svar visar inget som sparat; Ångra i ordning och med rätt revision; Ångra som stannar halvvägs; underkänd film och bortvald rörelse skiljs åt |
| `ytor/studio/prov/sidor.test.ts`, ändrad | Frågan `dealer` |
| `prov/klick/startat/studion/klippvalen.test.ts`, 5 | Rutten: utloggad och bolagskonton 401, chefen 403, och inget skrivs; godkänt två gånger ändrar en gång; gammalt `sag` ger 409; en annan dealers klipp 404; okända fält 400 |
| `4-gra-studio/prov/`, 3 | Ledets klipp är kortets; ett val byter inte handens underlag; `bort` följer det sparade |
| `gra-studion.test.ts`, 1, sist | Avsnitt 2, punkt 1, 2 och 4, med bara tangentbordet, och raden i 390 punkter. Under 30 sekunder. Stegen i `valen-pa-kartan.ts` |

Skärmbilder i 1280 och 390 punkter: de tre valen, ett nytt klipp, ett kort utan klipp och Rundan i steg 4.

## 5. Beroenden och gränser

Inget nytt beroende och ingen ändring i `granser.json`. Delade filer som får några rader: `prov/klick/start.ts`, `prov/klick/LAS-MIG.md`, `ytor/studio/LAS-MIG.md` och stegen i `justera.ts` och `hel-hand.ts`.

## 6. Delar

| Del | Skriver | Beror på |
|---|---|---|
| `grunden` | Kontraktet, regeln, kartans underlag och rutten. Typerna i avsnitt 3 först av allt | |
| `kartan` | Den delade komponenten, försöket och steg 3 | Typerna |
| `steg-fyra` | Rundan, provklippen och klickfallet | Typerna och `Klippval` |

Rutten är omkring 200 rader med prov och rör behörighet. Den granskas för sig.

## Till ledaren

1. **Ingenting skapar ett ogranskat filmklipp utanför versionerna än.** Knapparna för film syns därför bara med `--film`, tills uppladdningen (6.3) eller beställningen (6.4) ger klipp.
2. **Vem som godkände en dockas rörelse sparas inte.** Det saknas kolumner, som i dörrplanen.
3. **Klippen från `--film`** står som nya fast versionen är godkänd. Ska de räknas som granskade behöver `lasDealernsFilmklipp` säga det.
