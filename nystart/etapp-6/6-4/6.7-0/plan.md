# 6.7-0: klickbar visning av studion

**Slutsats:** ägaren trycker på en ruta på kartan och ser högerrutan i alla lägen, och går från *Ny dealer* till en godkänd dealer. Allt ligger i webbläsarens minne. Tre delar, omkring 1 450 tillagda rader med prov och 200 borttagna (skattat). Förplanen skattade 500.

Källor, med radnummer: `plan-6-1.md` (**A**), `plan-6-2.md` (**B**), `plan-6-4.md` (**C**).

## 1. Innehåll

Allt ligger i `ytor/webb/app/visning/studio/`, utom texterna.

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `hogerruta.ts` | Ny. Lägena, knapparna per läge, följderna av *Radera*, vilka rutor som passar | 170 | regler |
| `skapa.ts` | Ny. Skärmarna i *Skapa dealer*, deras ordning per sätt och vad som stoppar den fyllda knappen | 150 | regler |
| `pahittat.ts` | Ny. Alla påhittade uppgifter. `exempelkort` flyttar hit ur `karta.ts` | 110 | regler |
| `minne.tsx`, `layout.tsx` | Ny. Håller läget medan man går mellan stegen, och driver förloppen | 65 | regler |
| `texter/visning/studio.ts` | Alla nya ord | 190 | regler |
| `prov/hogerruta.test.ts`, `prov/skapa.test.ts` | Nya. `prov/karta.test.ts` byter en import | 180 | regler |
| `karta.tsx`, `karta.ts` | Rutorna visar *Ny* och *Görs*. Rutor som passar lyser vid flytt. Panelen `Valt` flyttar ut | 40 | kartan |
| `hogerruta.tsx`, `klippbild.tsx` | Nya. Panelen, och klippet som en ritad rörelse vid *Spela* | 190 | kartan |
| `direktiv.tsx`, `bestall.tsx` | Nya. Direktivet. *Beställ* och *Beställ variant* | 120 | kartan |
| `input.tsx`, `dealrar.tsx` | Steg 1 skrivs om. Dealrarna, och *Ny dealer* som en lista av sätt | 110 | skapa |
| `underlag.tsx` | Ny. Kameran, *Välj fil* och bästa bild per vinkel | 125 | skapa |
| `docka.tsx`, `bygge.tsx`, `kop.tsx`, `dockbild.tsx` | Steg 2 skrivs om. Köp, bygge, granska, klar. Dockbilden får ett utsnitt per närbild | 190 | skapa |

**Går det mot 1 500 rader** stryks i ordning: *Fler val* i direktivet, köpet av figuren (köpet av bilder visar samma ruta), rörelsen i `klippbild.tsx`.

### Högerrutans lägen

*Klickad* betyder provad i webbläsaren i hopsättningen, i 1366 och 390 px.

| Nr | Läge | Syns och går att trycka på | Fylld knapp | Källa | Klickad |
|---:|---|---|---|---|---|
| 1 | Hål, rörelsen finns | Namn, direktiv | *Gör klar* | A85, B33, B92 | Ja |
| 2 | Hål, rörelsen saknas | Namn, direktiv | *Beställ* | A85, B33 | Ja |
| 3 | Beställ | Bara vägar som ger något: *Räkna fram ur ett annat kort*, *Ladda upp en rörelse*, *Filma dockan*. Köpt film är *Kommer*. Första vägen är förvald, resten ifyllt | *Beställ* | B33, B93–99 | Ja |
| 4 | Görs | Förlopp i ord och stapel, *Avbryt* | – | B65 | Ja |
| 5 | Stannade | En mening om varför, *Ta bort* | *Försök igen* | B65 | Ja |
| 6 | Nytt klipp | *Ny, inte granskad*, *Spela*, *Underkänn*. Mer: *Gör om* | *Godkänn* | A86, A55 | Ja |
| 7 | Godkänt klipp | *Förval*, *Variant*, *Välj bort* som ett val, direktivet, *Ångra*. Mer: *Beställ variant*, *Justera* (*Kommer*, 6.6-1), *Flytta till …*, *Radera* eller *Dra tillbaka* | – | A87, A28 | Ja |
| 8 | Direktivet | *Så här gör dealern*, *Stämning*, *Hur ofta*. Fler val: *Lugn*, *Får styras*, slutordet. Finns också på ett hål | *Spara* | A29, A57, A76 | Ja |
| 9 | Beställ variant | *Vad ska skilja?*, ifyllt ur direktivet, och samma vägar | *Beställ variant* | B35 | Ja |
| 10 | Flytta till … | Rutor som passar lyser. En som inte passar säger varför | – | A30, A77 | Ja |
| 11 | Radera | Följderna först: nytt förval, eller att kortet blir ett hål | *Radera* (fara) | A31, A52, A78 | Ja |
| 12 | Dra tillbaka | Klippet används: vilka spel det gäller | *Dra tillbaka* | A31, A44 | Ja |
| 13 | Väntar på radering | Märkt i listan, och en knapp ovanför kartan som visar dem | – | A56 | Ja |
| 14 | Passar inte längre | Vad som har bytts. Mer: *Radera*. Efter trycket är klippet *Ny, inte granskad*, och valet följer med när det godkänns | *Flytta över valen* | A88 | Ja |

### Skärmarna i Skapa dealer

| Nr | Steg | Skärm | Syns och går att trycka på | Källa | Klickad |
|---:|---:|---|---|---|---|
| 1 | 1 | Dealrarna | Bild och läge. *Ta ur listan*, *Ta tillbaka*, *Radera dealern* (låst med spelens namn). Fylld: *Ny dealer* | C28, C110–111 | Ja |
| 2 | 1 | Ny dealer | *Kamera*, *Film*, *Bilder*. Under *Har du redan något färdigt?*: *Färdig figur*, *Färdig docka* | C137–140, B29 | Ja |
| 3 | 1 | Lämna filen | *Syns en verklig person?* med *Ja* förvalt och en person vald. En person utan samtycke stoppar och säger varför | B45, B26 | Ja |
| 4 | 1 | Kameran | Ritad bild, en vinkel i taget av fem, *Ta bilden*, *Ta om* | C140 | Ja |
| 5 | 1 | Bästa bild per vinkel | Förvald. Rött bara där en saknas (sättet *Bilder*). *Byt bild* | C33, C139 | Ja |
| 6 | 2 | Köp bilder, sedan figuren | Väntat och högsta pris i USD, krediter i liten text, vad som skickas och till vem, kvar i dag, ett kryss. *Beställ för högst 5 USD*. Efter: *Ser det rätt ut?* | C34, C143, B385–395 | Ja |
| 7 | 2 | Bygget | Fyra steg med förlopp, *Avbryt*. Med *Färdig figur* stannar ett steg en gång: *Ta om steget* | C31, C141 | Ja |
| 8 | 2 | Granska | Tre närbilder, tre bockar, handens storlek i tre val (ett byte tömmer bockarna), *Bygg om*, *Godkänn inte*. *Godkänn dealern* | C32, C142 | Ja |
| 9 | 2 | Klar | Dealern med namn. Den ligger nu först i Dealrarna. Vidare till *Rörelser* | C28 | Ja |

*Färdig figur* går från skärm 3 till 7. *Färdig docka* går från 3 till 8. Öppnas steg 2 direkt visas bygget av en färdig figur. Öppnas det mitt i steg 1 står det att steg 1 inte är klart, och inget försvinner.

**Efter granskningen:** kartan, *Beställ*, steg 4 och steg 5 visar den dealer som senast godkändes, och på kartan går det att byta tillbaka till Dealer A. En ruta (*Betalar plats 7*) är ett hål som inte går att beställa.

**Lämnas till senare, och skrivs till ledaren:** personerna med samtycke och *Radera allt om personen* (6.3-1, 6.3-2), filmdealern (6.3-5), *Beställningar och kostnad* och *Köp är avstängt* (6.4-5), *Justera* (6.6-1), att dra ett klipp med musen (6.2-3), nekad kamera (6.7-5), samma tre val i steg 4 (6.2-1), jämförelsen med förra bygget och närbilderna i rörelse (6.7-2, 6.3-4), valet av kvalitet när figuren köps (6.7-7), förloppet *Rörelserna görs klara* för en ny dealer (6.4-1) och den nya dealern hos bolaget i *Nytt spel*.

## 2. Det ägaren ser

`npm ci`, sedan `npm run dev --workspace @scout/ytor-webb -- --port 4610`, och öppna `http://localhost:4610/visning/studio`. Telefonens bredd: gör fönstret smalt.

1. *Rörelser*: tryck på en fylld ruta. Byt *Förval*, tryck *Ångra*.
2. En streckad ruta: *Beställ*, se förloppet, *Godkänn*.
3. Skriv ett direktiv.
4. *Mer*, *Flytta till …*: tryck på en ruta som lyser, och på en som inte gör det.
5. *Mer*, *Radera*: läs följderna. Ett klipp som används heter *Dra tillbaka*.
6. *Input*: *Ny dealer*, *Bilder*, byt bilden som saknas.
7. *Docka*: kryssa i ja:et, beställ, se bygget, bocka av tre saker, *Godkänn dealern*.

Frågorna: *Är ordningen rätt? Vad är för mycket?* Raden om att allt är påhittat och att inget sparas står redan överst på varje sida, med prov.

**Regler för utseendet**

- En fylld knapp per läge, resten under *Mer*. Högst en mening förklaring. Tryckyta 44 px. Lime bara för valt och nästa steg.
- På dator ligger rutan fast till höger. Under `lg` rullar ett tryck på en ruta fram panelen, med *Till kartan* överst. Vid *Flytta till …* rullar kartan fram.
- När ett läge byts får rubriken fokus, som i `lagg-ut.tsx`. Besked ges med `useKvitto`, frågor med `Bekrafta`.
- Varje klipp och dealer har en bild, aldrig bara en textknapp. Inga nya ikoner: en som saknas ritas i filen.
- Textprovet fäller *paket*, *version*, *moment* och *rigg*, också i en funktion.

## 3. Dörrar

Typerna nedan är som de var när delarna skrevs. Rättningen lade till några fält och händelser, och då gäller koden.

Inga utåt. Gränsen mellan delarna:

```ts
// hogerruta.ts
export type Klipplage = 'gors' | 'stannade' | 'nytt' | 'godkant' | 'passar-inte' | 'vantar';
export type Val = 'forval' | 'variant' | 'bort';
export type Vag = 'gor-klar' | 'rakna-fram' | 'ladda-upp' | 'filma-dockan';
export type Klipp = { id: string; namn: string; lage: Klipplage; val: Val; vag: Vag; andel: number; sekunder: number; spel: readonly string[] };
export type Direktiv = { text: string; stamning: 'lugn' | 'glad' | 'spand' | null; ofta: 'sallan' | 'ibland' | 'ofta'; lugn: boolean; styras: boolean; slutord: string };
export type Kort = Klippkort & { id: string; vagar: readonly Vag[]; klipp: readonly Klipp[]; direktiv: Direktiv };
export type Ruta = 'kortet' | 'direktiv' | 'bestall' | 'variant' | 'flytta';
export type Kartlage = { kort: readonly Kort[]; valt: string; klipp: string | null; ruta: Ruta; nej: Nej | null; innan: readonly Kort[] | null };
export type Knapp = 'gor-klar' | 'bestall' | 'avbryt' | 'forsok-igen' | 'ta-bort' | 'godkann' | 'underkann' | 'gor-om'
  | 'bestall-variant' | 'justera' | 'flytta' | 'radera' | 'dra-tillbaka' | 'flytta-over';
export type Nej = 'borjar' | 'slutar' | 'slag';
export type Karthandelse =
  | { gor: 'valj-kort'; kort: string } | { gor: 'valj-klipp'; klipp: string } | { gor: 'oppna'; ruta: Ruta }
  | { gor: 'val'; val: Val } | { gor: 'direktiv'; direktiv: Direktiv } | { gor: 'bestall'; vag: Vag; skilja?: string } | { gor: 'flytta'; till: string }
  | { gor: 'godkann' | 'underkann' | 'gor-om' | 'avbryt' | 'forsok-igen' | 'ta-bort' | 'flytta-over' | 'radera' | 'angra' | 'tick' };
export function stegaKarta(lage: Kartlage, handelse: Karthandelse): Kartlage;
export function knappar(kort: Kort, klipp: Klipp | null): { fylld: Knapp | null; bredvid: Knapp | null; mer: readonly Knapp[] };
export function foljder(kort: Kort, klipp: Klipp): { spel: readonly string[]; nyttForval: string | null; blirHal: boolean };
export function passar(fran: Kort, till: Kort): Nej | null;

// skapa.ts
export type Satt = 'kamera' | 'film' | 'bilder' | 'figur' | 'docka';
export type Skarm = 'dealrar' | 'ny' | 'fil' | 'kamera' | 'underlag' | 'kop-bilder' | 'kop-figur' | 'bygge' | 'granska' | 'klar';
export type Vinkel = 'fram' | 'hoger' | 'langt-hoger' | 'vanster' | 'langt-vanster';
export type Hand = 'liten' | 'mellan' | 'stor';
export type Dealer = { id: string; namn: string; lage: 'klar' | 'ur-listan'; spel: readonly string[] };
export type Skapalage = { skarm: Skarm; satt: Satt; verklig: boolean; person: string | null; vinkel: number; bilder: Record<Vinkel, number | null>;
  ja: boolean; bestallt: boolean; steg: number; andel: number; stannade: boolean; harStannat: boolean; hand: Hand;
  bockar: Record<Del, boolean>; namn: string; dealrar: readonly Dealer[] };
export type Skapahandelse =
  | { gor: 'ny'; satt: Satt } | { gor: 'person'; verklig: boolean; person: string | null } | { gor: 'bild'; vinkel: Vinkel; bild: number }
  | { gor: 'ja'; ja: boolean } | { gor: 'bocka'; del: Del; ja: boolean } | { gor: 'hand'; hand: Hand } | { gor: 'namn'; namn: string }
  | { gor: 'ur-listan' | 'ta-tillbaka' | 'radera'; dealer: string }
  | { gor: 'valj-satt' | 'ta-bilden' | 'ta-om' | 'bestall' | 'vidare' | 'tillbaka' | 'avbryt' | 'ta-om-steget' | 'bygg-om' | 'tick' };
export type Stopp = 'samtycke' | 'bild' | 'ja' | 'bockar' | 'namn' | 'arbetar';
export function stegaSkapa(lage: Skapalage, handelse: Skapahandelse): Skapalage;
export function stopp(lage: Skapalage): Stopp | null;
export const VAGAR: Record<Satt, readonly Skarm[]>;
export const stegFor: (skarm: Skarm) => '1-input' | '2-docka';

// minne.tsx, i layouten runt studions sidor
export function Minne({ children }: { children: ReactNode }): ReactNode;
export function useKarta(): readonly [Kartlage, (handelse: Karthandelse) => void];
export function useSkapa(): readonly [Skapalage, (handelse: Skapahandelse) => void];
```

- `finns` och `varianter` på ett `Kort` räknas om ur `klipp` efter varje händelse. Då stämmer `summera` och `rutnat` utan ändring.
- `Del` flyttar till `skapa.ts`, eftersom ett prov inte kan läsa `dockbild.tsx`. `dockbild.tsx` hämtar typen därifrån.
- Menyn är vanliga länkar och laddar om sidan, och då töms minnet. `Minne` fångar därför klick på länkar till `/visning/studio/` och byter sida med Nexts `useRouter`, med samma villkor som `lamnarSidan` i `delar/osparat.ts`.
- `tick` går bara medan något görs. Ett förlopp tar omkring fyra sekunder.

## 4. Prov

Inget flyttas ur de gamla repona (0 fall). Nya, 17 fall (skattat):

| Fil | Fall som kan falla |
|---|---|
| `prov/hogerruta.test.ts` (10) | Varje läge har rätt fylld knapp och aldrig två. Exemplet når alla sex klipplägen och båda slagen av hål. Nytt förval gör det förra till variant. Raderat förval ger den första godkända varianten, annars ett hål. Ett klipp som används dras tillbaka och ligger kvar. Flytt till en ruta som inte passar ändrar inget och ger rätt skäl. *Ångra* ger tillbaka valet, flytten och direktivet, men aldrig ett raderat klipp. Beställning går till *nytt* och aldrig direkt till *godkänt*. *Avbryt* ger hålet tillbaka. Summan på kartan följer med |
| `prov/skapa.test.ts` (7) | Varje sätt går från *ny* till *klar* i sin ordning. Varje `Stopp` håller kvar skärmen. Köpet kräver ett nytt ja andra gången. Byte av hand tömmer bockarna. *Ta om steget* börjar om samma steg och inte från början. En dealer med spel går inte att radera. Den godkända ligger i listan |

`visning.test.ts` (inget nät, inget sparas) och `texter.test.ts` (tekniska ord) täcker redan det nya. `pahittat.ts` ligger utanför `texter/`, så `prov/hogerruta.test.ts` kör `hittaForbjudnaOrd` på den.

Inget klickprov öppnar visningen i dag, så inget läggs till. Hopsättningen klickar igenom båda tabellerna i 1366 och 390 px, med tom konsol.

## 5. Beroenden och gränser

Inga nya beroenden, ingen ändring i `granser.json`, `sidor.ts` eller vakten. I `ytor/webb/delar/scenbild.tsx` får `dealer` också vara ett utseende, så att den nya dealern syns i steg 4 och 5. En rad ändras i en delad fil till: `ytor/webb/LAS-MIG.md`, avsnittet *Förhandsvisningen*, säger att studions påhittade uppgifter ligger i `app/visning/studio/pahittat.ts`. Hopsättningen gör det.

**Till ledaren**

- Listan *Lämnas till senare* i avsnitt 1.
- Ett klickprov för visningen saknas i `prov/klick`. Det är mer än en rad. Förslag: de riktiga sidorna får det (6.1-F5).
- `plan-6-2.md` rad 99 har ordet *rörelsepaket* i en text på skärmen. Ordlistan fäller det, så 6.4-2 behöver en annan mening.
- Webbens sidor nekar kameran (`Permissions-Policy` i `next.config.ts`). 6.7-5 behöver den tillåten i studion.

## 6. Delarna

| Del | Skriver | Beror på |
|---|---|---|
| `regler` | `hogerruta.ts`, `skapa.ts`, `pahittat.ts`, `minne.tsx`, `layout.tsx`, `prov/`, `texter/visning/studio.ts` | Inget. **Skriver först av allt typerna, `pahittat.ts`, texterna och `minne.tsx`**, sedan reglerna och proven |
| `kartan` | `karta.tsx`, `karta.ts`, `hogerruta.tsx`, `klippbild.tsx`, `direktiv.tsx`, `bestall.tsx` | Typerna i avsnitt 3, och texterna |
| `skapa` | `input.tsx`, `dealrar.tsx`, `underlag.tsx`, `docka.tsx`, `bygge.tsx`, `kop.tsx`, `dockbild.tsx` | Samma |

- **Texterna har en ägare, `regler`.** Den skriver ett ord för varje knapp, läge och stopp i tabellerna, i nycklarna `karta`, `input` och `docka`. Saknas ett ord skriver delen det i sitt kvitto, och hopsättningen för in det.
- `regler` låter `exempelkort` stå kvar i `karta.ts` tills `pahittat.ts` finns. `kartan` stryker det gamla.
- `scen.franDockan` blir *Godkänd dealer*.
