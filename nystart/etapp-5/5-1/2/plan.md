# 2: dealern

**Slutsats:** en dockspelare i `visning/scen3d` och scenen *Dealern* på provsidan. Omkring 1 440 rader med prov (skattat). Inget nytt utifrån, ingen ändring i `granser.json`. Beställningen är rad 2 i [plan-5-1.md](../../plan-5-1.md), avsnitt 6.

**Provkört inför planen** på den lätta dockan och de tjugo bakade filerna, med ett löst skript i Node som är borttaget:

| Mätt | Utfall | Följd |
|---|---|---|
| Ställningen i samma ankare, i olika filer | Högst 0,001 grader isär | Ett par som möts spelas rakt av, utan övergång |
| Rak övergång mellan två ankare som inte möts | Handen går **under filten**: vilan till skon 13 mm, vilan till kortet i handen 25 mm, plats 1 till vilan 127 mm | En övergång måste lyfta armen |
| Samma övergångar med armen lyft i axeln, noll i ändarna och mest i mitten | Aldrig under. Lyftet är 1 till 18 grader, också efter ett avbrott mitt i en rörelse. 0,04 till 0,17 s att räkna ut | Så byggs övergången. Den räknas en gång per par |
| Kortet när det landar, mot kortets plats | Högst 0,04 mm bort | Kortlagret kan ta över utan hopp |
| Kortets böjning i handen | Högst 4 mm | Kortlagret ritar platta kort. Böjningen lämnas |
| Vilan | Ingen bakad fil heter vila. Dealerns kort 3 till 7 slutar i den | Vilan är sista rutan i en sådan fil |

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/scen3d/typer.ts` | Dockans typer (avsnitt 3), sist i filen | 45 | 1 |
| `visning/scen3d/dockspelare.ts` | Ren räkning: förloppet av leden, ankarregeln, vilan, kortet i handen och när det är lagt. Varken three eller webbläsare | 140 | 1 |
| `visning/scen3d/index.ts`, `package.json`, `LAS-MIG.md` | `docka()` och `ritning()` på uppspelaren, slingan, beroendet, reglerna | 95 | 1 |
| `visning/scen3d/docka.ts` | Läser dockans 3D-fil, ställer leder och ansikte, mäter handens höjd, städar | 120 | 2 |
| `visning/scen3d/overgang.ts` | Övergången mellan två ställningar med lyftet | 80 | 2 |
| `visning/scen3d/scen.ts` | Trianglar och ritanrop, skuggan medräknad | 10 | 2 |
| `prov/klick/dockmappen.ts` | Läser mappen vid start, gör listan i klartext och lämnar ut filerna på löpnummer | 90 | 3 |
| `prov/klick/provbakning.ts` | Utan mapp: provdockans *Ge ett kort* delad i dra, ge och hem, och en vila, gjorda med `bakningUr` | 55 | 3 |
| `prov/klick/provsida.ts`, `sida/mall.ts`, `LAS-MIG.md` | `--docka`, adresserna, listan och knapparna i sidans HTML, kommandot | 95 | 3 |
| `prov/klick/sida/dealern.ts` | Scenen: hämtar, spelar, pausar, stegar | 130 | 4 |
| `prov/klick/mat-dealern.ts`, `webblasare.ts` | Mäter de tre lägena i Chrome med grafikkort | 70 | 4 |
| `prov/klick/sida/{lista,start,bordet,webbtyper}.ts`, `kontrakt.ts` | En rad eller två var. `bordet.ts` tar läget ur valet när det finns | 30 | 4 |
| Prov | Avsnitt 4 | 480 | alla |

**Regler**

- **Ställningen** kommer alltid ur `stallningVid`. Ingen annan räknar mellan två rutor. Förloppet räknas i rutor, 30 per sekund, och skarvrutan visas en gång.
- **Två led i följd** måste mötas: samma namn och samma version på ankaret. Annars kastar `spela` ett besked i klartext innan något har ändrats, och dealern fortsätter med det hon gjorde.
- **Övergången** används bara från vilan, till vilan, efter ett avbrott och efter ett bortfall. Den tar omkring 0,6 s, är mjuk i båda ändar och håller handen över filten.
- **Bortfall:** ett led utan bakning tar ingen tid. Kortet läggs direkt och dealern står kvar. Sedan går hon med en övergång till nästa. Saknas dockans 3D-fil visas bordet och korten ändå, och sidan säger det. Avbryts en rörelse läggs dess kort direkt.
- **Kortet** följer bakningens kortspår som `losa` till landningen. Från den rutan ligger det i kortlagret. Ett dolt kort har `motiv: null`.
- **Lägena:** Dator och Telefon ritar varje bild på skärmen, med skugga (2048 och 1024). **Enkel** ritar högst 30 bilder i sekunden, utan skugga och med en bildpunkt per punkt. Dockan är densamma i alla tre: 28 772 trianglar mot gränsen 100 000.

**Lämnas till senare:** stillbild när Enkel inte räcker, och en riktig telefon (före 5a). Rörlig vila, vägen från vilan till skon som bakad fil, och `scen.dealer` som styr vilken docka som laddas (5a). Val av variant och kö under spel (6a). Böjda kort, och marker.

**Blir det större än 1 500 rader** går `mat-dealern.ts` ut. Mätningen görs då med ett löst skript utanför repot.

## 2. Det ägaren ser

```
node prov/klick/provsida.ts --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb> --port 4530
```

Öppna `http://127.0.0.1:4530/?scen=dealern`. Dealern står vid bordet i vila. Välj i listan, till exempel *Kort 1 till plats 4, i tre delar* (dra, ge, hem), *Kort 2 till plats 1, i ett svep*, *Dealerns kort 3, med draget* eller *Handen hem från plats 7*. Knapparna är *Spela*, *Pausa*, *En ruta bak* och *En ruta fram*. Dator, Telefon och Enkel är länkar som de andra valen. Utan `--docka` visas provdockan, och sidan säger det.

**Titta på:** (1) går handen mjukt till filten i dealerns kort 3 till 7, (2) går en hand någonsin ner i bordet, (3) håller fingrarna i kortet eller svävar det, (4) syns ett hopp mellan två rörelser eller in i vilan, (5) byter kortet läge när det landar.

## 3. Dörrar

Alla fält är `readonly`. `Bakning`, `Stallning` och `lasBakning` kommer ur `@scout/innehall-rigg/bakfil`.

```ts
// @scout/visning-scen3d
type Dockled = { bakning: Bakning | null; lagger: Bordskort | null };   // null: filen saknas eller är trasig
type Dockval = { fil: string; vila: Bakning | null };                  // vilan är sista rutan. Null: första ledets början
type Docka = {
  spela(led: readonly Dockled[], val?: { bord?: Bordsbild; klar?(): void }): void; // kastar om två led inte möts. Slutar i vilan
  pausa(): void; fortsatt(): void;
  stall(ruta: number): void;                                           // stannar på rutan
  ruta(): number; rutor(): number;                                     // hela förloppet, övergångarna med
  punkt(led: string): Punkt | null;
  handhojd(): number;                                                  // händernas lägsta punkt över filten, i meter
  stang(): void;                                                       // korten ligger kvar
};
// Uppspelare, sist:
docka(val: Dockval): Promise<Docka>;                                   // efter klar. Nekas med en mening som går att visa
ritning(): { trianglar: number; ritanrop: number };                    // en bild, skuggan medräknad

// Inne i visning/scen3d, mellan del 1 och del 2:
type Overgang = (andel: number) => Stallning;
type Figur = Scendel & {
  stall(s: Stallning): void; punkt(led: string): Punkt | null; handhojd(): number;
  overgang(fran: Stallning, till: Stallning): Overgang;
};
type LaddaDocka = (scen: Scene, adress: string) => Promise<Figur>;     // docka.ts
type Forlopp = { rutor: number; vid(ruta: number): { stallning: Stallning; hand: Lostkort | null; lagda: readonly Bordskort[] } };
function skapaForlopp(led: readonly Dockled[], val: {
  fran: { stallning: Stallning; ankare: Ankare | null }; vila: { stallning: Stallning; ankare: Ankare } | null;
  overgang: Figur['overgang'];
}): Forlopp;                                                           // dockspelare.ts

// Inne i prov/klick, mellan del 3 och del 4:
type Dockrad = { namn: string; led: readonly { nr: number; lagger: KortId | null }[] };
type Dockmapp = { rader: readonly Dockrad[]; vila: number | null; trasiga: number;
  docka(): Promise<Uint8Array>; bakad(nr: number): Promise<Uint8Array | null> };
function oppnaDockmapp(mapp: string): Promise<Dockmapp>;  function provmapp(): Promise<Dockmapp>;
// Adresser: /dealer/docka.glb och /dealer/<nr>.bakad. Sidan har samma väg med och utan mapp.
// HTML: #rorelse (select, värdet är radens nummer), #spela, #pausa, #bak, #fram, #rutan. body har data-dealer med rader och vila.
type Dealersida = Provsida & Pick<Docka, 'handhojd' | 'ruta'> & { spela(rad: number): void; ritning: Uppspelare['ritning'] };
```

`--docka` tar en mapp med en 3D-fil och bakade filer. Namnen läses en gång vid start och skrivs aldrig ut, varken i adresser, på sidan eller i fel. Bara löpnummer ur listan svarar, och en länk ut ur mappen nekas.

## 4. Prov

Inget flyttas (0 fall): casinos scen har inga prov. Omkring 34 nya fall. Inget antal ur paketet står i dem.

| Fil | Visar | Fall |
|---|---|---:|
| `visning/scen3d/prov/dockspelare.test.ts` | Skarvrutan en gång. Annat ankarnamn nekas, och samma namn med annan version. Inget har ändrats efter ett nej. Saknad bakning lägger kortet. Avbrott lägger kortet. Kortets fyra hörn och framsida. Kortet byter till lagret i landningens ruta, också mellan två rutor. Slutet i vilan. Inget hopp mellan två närliggande tider | 11 |
| `visning/scen3d/prov/docka.test.ts` | På provdockan i Node: leder med punkt i namnet, okänd led och ansiktsform, rak övergång går under filten men inte vår, ändarna är exakta, trasig fil, `slapp` lämnar allt | 7 |
| `prov/klick/dockmappen.test.ts` | Egen liten mapp: listan i klartext, kedjan bara när ankarna möts, en trasig fil räknas men stoppar inget, länk ut ur mappen, två 3D-filer, okänt nummer, inget filnamn i fel eller lista. Provmappen läses med `lasBakning` | 9 |
| `prov/klick/provsida.test.ts` | Adresserna svarar bara på löpnummer. Flaggan, listan och raden om provdockan | 3 |
| `prov/klick/startat/bordet/dealern.test.ts` | I Chrome, en enda start: står i vilan, rörelsen går klart av sig själv och kortet ligger på sin plats, handen är aldrig under filten i någon ruta, paus och steg, trasig fil och nekat par lämnar bordet helt | 4 |

**CI:** `scenlistan.test.ts` öppnar scenen av sig själv: tre sidor och en omstart. Scenen har därför inga val för filt och bakgrund. Eget prov ligger i `startat/bordet`, som har mer tid kvar. Väntat tillägg i `klick-sidan` är 20 till 40 s (skattat). Hopsättningen mäter och skriver talet.

**Hopsättningen, med mappen och ett riktigt grafikkort.** Talen och svaren skrivs i kvittot:

1. EN rörelse först: kort 1 till plats 4, i tre delar. Därefter resten.
2. `node prov/klick/mat-dealern.ts --docka <mapp> --filer <mapp med bord.glb> --port 4531`: tid per bild, trianglar, ritanrop och minne för Dator, Telefon och Enkel. På dator, och i telefonens format (390 × 844, tre bildpunkter per punkt, processorn bromsad fyra gånger). Tiden att läsa dockan, en bakad fil och att räkna en övergång.
3. Handens lägsta höjd i varje rad i listan, var fjärdedels ruta, med alla övergångar. Kravet är aldrig under filten.
4. Dealerns kort 3 till 7: fingertoppens steg per bild runt de extra rutorna mot stegen intill, och för ögat i halv fart.
5. Greppet: avståndet från tumme, pekfinger och långfinger till kortet vid skon och i luften, och en närbild.
6. Skarven och vilan: det största steget i en led mellan två bilder, mot det största inne i rörelserna.
7. Mappen utan 3D-fil, med en trasig bakad fil, och två rörelser som inte möts.
8. Skärmbilder utanför repot: vilan, handen vid skon, kortet i luften, kortet lagt och handen på väg hem, i tre lägen, i 1366 och 390 punkters bredd.

## 5. Beroenden

- `visning/scen3d/package.json`: `@scout/innehall-rigg`, och `@scout/prov-klick` för proven. `prov/klick/package.json`: `@scout/innehall-rigg` för proven. Samma rader i `package-lock.json`. Det är egna paket i repot, som i 4a.
- `granser.json`: inget. `visning` får redan läsa `innehall`, och `./bakfil` når varken `figur/` eller `baka.ts`, som `ytor/webb` aldrig får nå.

**Till ledaren**

- **Vägen mellan vilan och skon bör bakas.** Övergången håller handen över filten men är räknad, inte inspelad. Paketet har filmerna. Ta dem i 5a, och en rörlig vila.
- Blir `klick-sidan` mer än 20 s längre: flytta `scenlistan.test.ts` till `startat/scenerna` med ett eget jobb `klick-scenerna`. Det kräver `ci.yml` och `verktyg/ci.test.ts`, som den här leveransen inte rör.
- Leveransen ligger nära taket på 1 500 rader. F10 och F14 gick över.
- PR:en kräver att F10 är inne.
- Delade filer med rörelseprovet: `lista.ts`, `mall.ts`, `start.ts`, `webbtyper.ts`, `kontrakt.ts`, `provsida.ts`, `prov/klick/package.json`, låsfilen, `index.ts` och `typer.ts` i `visning/scen3d`. Varje ändrad rad skrivs i kvittot.

## 6. Delarna

| Del | Skriver i |
|---|---|
| 1 `spelaren` | `visning/scen3d/`: `typer.ts`, `dockspelare.ts`, `index.ts`, `package.json`, `LAS-MIG.md`, `prov/dockspelare.test.ts`. `prov/klick/package.json`, `package-lock.json` |
| 2 `figuren` | `visning/scen3d/`: `docka.ts`, `overgang.ts`, `scen.ts`, `prov/docka.test.ts` |
| 3 `mappen` | `prov/klick/`: `dockmappen.ts`, `provbakning.ts`, `provsida.ts`, `sida/mall.ts`, `LAS-MIG.md`, `dockmappen.test.ts`, `provsida.test.ts` |
| 4 `scenen` | `prov/klick/`: `sida/{dealern,lista,start,bordet,webbtyper}.ts`, `kontrakt.ts`, `mat-dealern.ts`, `webblasare.ts`, `startat/bordet/dealern.test.ts` |

Del 1 skriver först av allt beroendena, låsfilen och typerna i avsnitt 3 i `typer.ts`. De andra läser dem där. Del 3 skriver först typerna `Dockrad` och `Dockmapp`, adresserna och HTML-delarnas id:n. Tills de finns gäller signaturerna här.
