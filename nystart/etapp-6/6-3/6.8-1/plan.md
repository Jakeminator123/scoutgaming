# 6.8-1: rörelseprovet

**Slutsats:** scenen *Gammalt och nytt* på provsidan visar samma giv ur två lokala mappar, med samma ruta på båda sidor och avståndet mellan hand och kort i millimeter. Omkring 980 rader med prov (skattat; planens rad säger 320). Inget nytt beroende, ingen ändring i `granser.json` eller `visning/scen3d`.

**Provräknat på riktiga källor innan bygget (mätt):**

| Giv, från skon | Rutor gammal / ny | Landar i ruta | Avstånd till och med landningen, minst / medel / störst | Största skillnad i händernas läge |
|---|---|---|---|---|
| Plats 2, kort 1 | 58 / 58, båda 30 i sekunden | 38 / 38 | 4,6 / 7,2 / 13,9 mm i båda | **0 mm i varje ruta** |
| Dealerns kort 3 | 74 / 74, båda 30 i sekunden | 34 / 34 | 1,4 / 7,1 / 13,9 mm i båda | **190 mm, på vägen hem till vilan** |

- **Given till en plats har samma spår i gammal och ny.** Det är alltså inte rörelsen som skiljer, utan bilden: dockan, kameran och bordets kanter. Skillnaden i spåren sitter i vilan och på vägen till och från den.
- **Filmerna har olika kamera.** Den gamla är tagen längre ifrån. Utan samma skala jämför ögat fel sak, så scenen klipper ut lika många centimeter av bordet på båda sidor.

## 1. Innehåll

| Fil i `prov/klick` | Gör | Rader | Del |
|---|---|---:|---|
| `kontrakt.ts` | Typerna i avsnitt 3, sist i filen | 40 | 2 |
| `gammalt.ts` | Läser den gamla mappens register, slår upp filmer och spår på avtryck | 90 | 1 |
| `given.ts` | Parar ihop samma giv ur båda och räknar landningen | 80 | 1 |
| `paketet.ts` | Uppslaget av en fil (mapp, länk, avtryck) blir en egen funktion som `gammalt.ts` också använder | 10 | 1 |
| `provsida.ts` | `--gammal`, adressen `/giv/<kort>.json`, och gamla filmer på `/film/` | 35 | 1 |
| `sida/avstand.ts` | Ren räkning: avståndet, samma ruta på båda sidor, utsnittet i kamerans bild | 110 | 2 |
| `sida/ritad-giv.ts` | Två små spår i kod, med olika avstånd och olika många rutor | 50 | 2 |
| `sida/jamfor.ts` | Scenen: två bilder i en rityta, knapparna och talen | 190 | 2 |
| `sida/lista.ts`, `start.ts`, `mall.ts`, `webbtyper.ts` | En rad, en rad, knapparna och raden om källorna, och det pennan saknar | 70 | 2 |
| Prov (avsnitt 4) och `LAS-MIG.md` | | 305 | båda |

**Reglerna**

- **Källorna:** ny är paketet genom `lasSpar` och listan. Gammal är den äldre frysningen av games, som har färdiga filmer och spår och ett register med avtryck på båda. Ingen kod ur mapparna körs.
- **Samma giv hittas utan id:n:** draget ur skon följt av given. Draget är listans `dra-kort`. Den gamla motsvarigheten går mellan samma ställningar, och dess kort landar inom 1 mm från samma kortplats. Hittas ingen säger felet det.
- **Avståndet** är från närmaste fingertopp på någon hand till kortets yta, i spåret. Punkten sitter mitt i fingret, så en kontakt är några millimeter, inte noll. Från landningen mäts det mot kortet där det ligger, eftersom spåret då har bytt till nästa kort. Sidan säger vilken hand det är.
- **Samma ruta:** varje led börjar samtidigt på båda sidor. Är det kortare på en sida väntar den i sin sista ruta. Skiljer takten räknas rutan om i tid, efter den högre takten.
- **Spelningen** ritar bara när båda filmerna visar samma ruta. Den som ligger före väntar in den andra. Fyra `videohuvud`, ett per led och sida, så att skarven inte hackar. Scenen står still från början.
- **Skalan:** varje sida har sin egen kamera. Den gamla läses ur mappen och är flyttad bakåt, så punkten flyttas lika långt framåt innan `tillBild`.
- **Servern** lämnar bara ut filmer ur sina två listor och givar ur `sida/lista.ts`. Spåren läses en gång, i bakgrunden från starten, eftersom paketet tog 29 s att läsa på en fullastad dator. Sidan står på *Laddar* så länge.

**Lämnas till senare:** en kurva över hela given, reglage att dra i, fler givar än de två (en rad i listan per giv), en annan kropp, och mätning mot dockans riktiga fingrar. Det sista kräver dockan (6.6).

## 2. Det ägaren ser

```
node prov/klick/provsida.ts --paket <mapp med uppackat paket> --gammal <mapp med äldre games> --port 4520
```

Öppna `http://127.0.0.1:4520/?scen=jamfor`. Gammal till vänster och ny till höger. I telefonens bredd ligger de över varandra.

- **Val:** *Giv* (*Plats 2, kort 1* eller *Dealerns kort 3*) och *Visa* (*Nära handen* eller *Hela bordet*).
- **Knappar:** *Spela* och *Pausa*, *En ruta bakåt*, *En ruta framåt*.
- **Tal:** ruta av hela given, avståndet och handen för gammal och ny, och hur mycket händernas läge skiljer.
- **I bilden:** ett streck från fingertoppen till kortet, där avståndet mäts.

Utan båda mapparna visas ritade bilder, och sidan säger det. `--gammal` utan `--paket` ger ett fel med hela kommandot.

**Fem saker att titta på:** greppet i luften, tummen när kortet landar, om kortet ligger rakt och på sin plats när det landar (ruta 38 och 34), handens väg hem för dealerns kort 3, och bordets och skons utseende.

Skärmbilder till granskaren, utanför repot: vid skon, kortet i luften, kortet lagt och handen på väg hem, i 1366 och 390 punkters bredd.

## 3. Dörrar

Inget paket får en ny dörr. Allt är inne i `prov/klick`, och alla fält är `readonly`.

```ts
// kontrakt.ts
type Givruta = {
  hoger: readonly Punkt[]; vanster: readonly Punkt[];             // handens 21 punkter, handleden först
  kort: { mitt: Punkt; lang: Punkt; fram: Punkt } | null;
};
type Givsida = {
  bilderPerSekund: number;
  kamera: Kamera & { bakat: number };                             // meter bakåt längs siktlinjen
  led: readonly { avtryck: string; rutor: number }[];             // de tolv tecknen
  rutor: readonly Givruta[];                                      // leden i följd, skarvrutan en gång
  landning: number;
};
type Givpar = { gammal: Givsida; ny: Givsida };
type Matning = { mm: number; hand: 'höger' | 'vänster' };
type Jamforsida = Omit<Provsida, 'stall'> & {
  stall(ruta: number): void | Promise<void>;
  spela(): void; pausa(): void;
  matt: readonly { gammal: Matning; ny: Matning; skiljer: number }[]; // en per ruta på sidan, i mm
  visar(): { gammal: number; ny: number };                        // rutan i given som varje sida visar nu
};

// sida/avstand.ts
type Lage = { led: number; iFilmen: number; iGiven: number };
function mat(sida: Givsida, ruta: number): Matning;
function samkor(par: Givpar): { rutor: number; takt: number; plats(ruta: number): { gammal: Lage; ny: Lage } };
function utsnitt(kamera: Givsida['kamera'], mitt: Punkt, meter: number): { x: number; y: number; bredd: number; hojd: number };

// sida/mall.ts
const GIVADRESS = '/giv/';                                        // sedan kortets id och .json
// sidansHtml får `gammal: boolean`, och body har data-gammal="ja" när servern har båda mapparna

// gammalt.ts, given.ts och provsida.ts
type Gammalt = { film: Filmpaket; giv(kort: KortId, drag: Rad, givar: readonly Rad[]): Promise<{ sida: Givsida; ny: Rad }> };
function oppnaGammalt(mapp: string): Promise<Gammalt>;
type Jamforelse = { film: Filmpaket; giv(kort: string): Promise<Givpar | null> };
function skapaSvar(filer: string | undefined, paket: Filmpaket | null, jamforelse?: Jamforelse | null): RequestListener;
```

## 4. Prov

Inget flyttas. Omkring 21 nya fall. Alla källor i proven är påhittade och byggs i kod.

| Fil | Visar | Fall |
|---|---|---:|
| `gammalt.test.ts` | Rätt film på avtrycket. `..`, absolut sökväg, länk ut, okänt avtryck och ändrade byte nekas, för film och spår. En mapp utan färdiga filmer nekas. Inget fel bär ett filnamn | 6 |
| `given.test.ts` | Rätt giv hittas på ställningar och kortplats fast en annan ligger före. Skarvrutan en gång. Ingen motsvarighet ger ett fel | 3 |
| `provsida.test.ts` | `/giv/` svarar bara för givar i listan, `--gammal` utan `--paket` nekas, och raden om ritade bilder | 3 |
| `sida/avstand.test.ts` | Känt avstånd vid kortets kant, hörn och yta, rätt hand, landat kort när spåret bytt kort, olika många rutor, olika takt, och samma meter i två kameror | 6 |
| `startat/sidan/jamfor.test.ts` | I Chrome: stegning framåt och bakåt med talen på sidan, spelning där båda sidor alltid visar samma ruta, och paus på samma ruta | 3 |

`scenlistan.test.ts` öppnar scenen av sig själv: tre adresser, och två starter i provet som startar om. Scenen är ren 2D, så tillägget till `klick-sidan` är omkring 5 till 8 s (skattat). Sidan mäter det.

**Bara med mapparna, på egna datorn:** talen i tabellen överst räknas om ur sidans `matt` och skrivs ruta för ruta i kvittot, och filmens ruta kontrolleras mot spåret vid landningen.

## 5. Beroenden

`package.json`, `package-lock.json` och `granser.json`: inget. `@scout/innehall-rorelser` finns redan, och `paket/spar` läses bara av servern.

**Till ledaren**

- **Frysningen närmast före paketet (4819a13) går inte att visa.** Den har bara kod och register, varken filmer eller spår, och ingen kod ur mapparna får köras. Den äldre (ef1210e) har båda och används. Registret över källspår är lika i de två. Det som skiljer är främst dockans kod, vilan, gesterna och armbågslyftet.
- **Svaret till ägaren blir delvis nej:** provet kan inte säga att den nya given till en plats är bättre i avstånd, för spåret är detsamma. Så är det för alla 91 givar till platserna (mätt). Ska greppet bli bättre måste källspåret göras om.
- **Avståndet är spårets, inte dockans.** Dockans fingrar anpassas efter spåret när filmen görs. Ett glapp som syns men inte mäts beror på det.
- Planen frågar om handledens väg håller på en annan kropp. Båda filmerna är av grunddockan, så det besvaras inte här.
- Registrets fasta sökväg i den gamla mappen måste stå i `gammalt.ts`, som manifestets i `paketet.ts`. Inget filmnamn eller id gör det.

## 6. Delarna

| Del | Skriver i `prov/klick` |
|---|---|
| 1 `kallorna` | `gammalt.ts`, `given.ts`, `paketet.ts`, `provsida.ts`, `gammalt.test.ts`, `given.test.ts`, `provsida.test.ts`, `LAS-MIG.md` |
| 2 `sidan` | `kontrakt.ts`, `sida/{avstand,ritad-giv,jamfor,lista,start,mall,webbtyper}.ts`, `sida/avstand.test.ts`, `startat/sidan/jamfor.test.ts` |

Del 2 skriver först av allt typerna i `kontrakt.ts`, raderna i `lista.ts`, och `GIVADRESS` och `gammal` i `mall.ts`. Del 1 läser dem där. Tills de finns gäller signaturerna här.
