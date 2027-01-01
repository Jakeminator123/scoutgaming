# 6.6-1: finlir, titta och prova

**Slutsats:** på ett godkänt klipp i steg 3 öppnas *Justera*. Ägaren drar i en hand eller i blicken, ser direkt vad det blev, ångrar, spelar skarven och jämför med förut. Inget sparas. Tre delar, omkring 1 950 rader med prov (skattat, förplanen sa 950). Det mesta av skillnaden är att webbläsaren i dag bara har bakade filer, och ett spår behövs för att räkna om.

## 1. Innehåll

`3-rorelser/` är `ytor/studio/app/(studion)/3-rorelser/`.

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/rorelser/justera.ts` | Nya exporter: `frihet`, hur fri varje hand och blicken är, ruta för ruta, och `strackt`, om armen är sträckt så långt den får | 20 | underlaget |
| `innehall/rigg/baka.ts` | `Bakare` får `ruta` och `mat`. `bakad` räknar som förut, `KODVERSION` är oförändrad | 60 | underlaget |
| `prov/klick/provbakning.ts` | Provdockans rörelser också som spår, i en egen tabell bredvid `provfiler()` | 90 | underlaget |
| `prov/klick/startprogram/filerna.ts` | Lämnar ut `<filnamn>.spar` och `figur.glb` för provdockan | 35 | underlaget |
| `ytor/studio/filer.ts`, `3-rorelser/page.tsx`, `prov/klick/start.ts` och `startprogram/studion.ts` | Inställningen `DOCKSPAR`: namnen på rörelserna som har ett spår | 25 | rättningen |
| Prov och `LAS-MIG.md` i de två paketen, `filerna.test.ts` | Avsnitt 4 | 190 | underlaget |
| `3-rorelser/justering.ts` | Ny, ren: vem som får läget, draget, historiken, stoppen, tiderna | 190 | reglerna |
| `3-rorelser/justerscen.ts` | Ny, utan React: hämtar, räknar om och visar | 330 | reglerna |
| `3-rorelser/prov/{justering,justerscen}.test.ts` | Avsnitt 4 | 430 | reglerna |
| `3-rorelser/justera.tsx`, `justerlinje.tsx` | Nya: läget, handtagen och tidslinjen | 330 | skärmen |
| `3-rorelser/hogerruta.tsx`, `kartan.tsx` | Knappen, läget, och en bredare högerspalt medan det är öppet | 25 | skärmen |
| `ytor/studio/texter/justera.ts` | Alla nya ord | 70 | skärmen |
| `prov/klick/startat/studion/justera.ts`, en rad i `studion.test.ts` | Klickfallet | 150 | skärmen |
| `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Filerna, adresserna och raden i tabellen för `klick-studion-1` | 35 | skärmen |

**Avgöranden**
- **Källans spår hämtas som fil**, bredvid de bakade: `<filnamn>.spar` är JSON, `{ docka, rorelse }`, där `docka` är figurfilens SHA-256. `figur.glb` är 3D-filen som figurmodellen läser. Ingen rutt och inget nytt i fillagret. Sidan får namnen på rörelserna som har ett spår i `DOCKSPAR`. På de andra säger knappen *Justera* *Kommer*, så att ingen öppnar ett läge som inte har något att räkna ur.
- **Grannarna räknas som klippet.** Figurmodellens ställning skiljer sig från provdockans bakade filer med 6 till 26 grader i ytterrutorna (mätt). En granne med spår räknas därför ur spåret, annars skulle skarven se trasig ut utan att vara det.
- **Ett drag går bara där handen är fri.** I skon, vid handbytet och från landningen tills handen släppt är handtaget låst, med en mening. Annars skulle *Armen når inte längre* visas för en hand som ligger still för kortets skull (mätt: 3 cm gav 18 procent, utan att armen var i vägen). Raden har en knapp till närmaste tid där handen är fri. Är allt låst i hela rörelsen, som i ett klipp under omkring en halv sekund, står *Rörelsen är för kort för att justera*.
- **Ett nytt drag på samma ställe** slås ihop med det förra och börjar från det som blev. *Ångra* tar det senaste draget, i flera steg.
- **Ett drag som gör något sämre läggs inte på.** Regeln är `samre` ur mätningen: handleden, filten eller kortet. Receptet är då oförändrat.
- ***Armen når inte längre* står bara när armen är sträckt.** Det är en avvikelse från förplanen, som säger det om allt under hälften. Drar man handen ned i bordet är armen böjd, och meningen sa fel orsak. Då står i stället *Något tar emot*. Båda säger hur långt det blev av det man drog.
- **Ångra stänger *Jämför med förut*.** Annars försvann drag utan att något syntes.
- **Räkningen delas.** Under draget räknas bara den synliga rutan, och bara det senaste läget. Vid släpp mäts utfallet. Vid *Spela* bakas klippet i webbläsaren, 0,3 till 0,8 s på provdockan (mätt).
- ***Spara som ny variant* visas som *Kommer*** och går inte att trycka på. Visningen har redan lärt ägaren det märket.

**Lämnas till senare**

| Vad | Var |
|---|---|
| Spara, baka på servern, tillbaka till en tidigare version | 6.6-2 |
| *Armbåge*. Ordet finns varken i valen eller i texterna | 6.6-3 |
| Ägarens egen docka i *Justera* | Till ledaren 1 |
| Skärmen *Filma om*, och att flytta ett snitt. Här står bara meningen | Senare led |

## 2. Det ägaren ser

`node prov/klick/start.ts --port 4820`, logga in med Scouts provkonto ur utskriften och öppna `/studio/3-rorelser`. Välj *Kort 1 till plats 4* och tryck *Justera*. Provdockan visas.

1. Dealern vid bordet, tidslinjen, och valet *Hand* eller *Blick*. Överst står att inget sparas.
2. Ett drag i handen, med musen eller pilarna (Skift ger större steg). Talet säger vad som blev: *Handen flyttades 3 cm*, eller *10,1 av 14,7 cm* när det blev mindre än man drog.
3. Vänster hand långt åt höger: *Armen når inte längre*. Högra handen neråt mot filten: *Något tar emot*. Högra handen långt uppåt åt vänster: draget stoppas, för handleden blir för vriden.
4. *Ångra*. *Spela*, med rörelsen före och efter. *Jämför med förut*.
5. *Blick*, med *huvudet följer med* förvalt.
6. Under 768 px: *Öppna på en dator*, och bara *Spela* och *Jämför med förut*.

Dra tidslinjen till början: händerna är låsta, och *Till närmaste fria tid* går dit en av dem går att flytta. Ett klipp utan spår, som *Dra ett kort ur skon*, säger *Justera Kommer*.

Ett hål och ett bortvalt klipp har ingen knapp. En film säger *Flytta snittet* eller *Filma om*.

## 3. Dörrar

```ts
// @scout/innehall-rorelser/justera
/** Hur mycket av en ändring som får verka i varje ruta, 0 till 1. Samma tal som `justera` räknar med. */
export function frihet(kalla: Rorelse, matt: Bordsmatt): Readonly<Record<'R' | 'L' | 'blick', readonly number[]>>;
/** Sant när axeln har följt med hela vägen den får i någon ruta. */
export function strackt(kalla: Rorelse, ny: Rorelse, sida: 'R' | 'L'): boolean;

// @scout/innehall-rigg/baka
export type Bakare = {
  bakad(rorelse: Rorelse): Promise<{ bakning: Bakning; rad: Bakrad; matt: Matt }>;
  /** En ruta, ställd precis som `bakad` ställer den: med personens tillägg och lyftet över filten. */
  ruta(rorelse: Rorelse, nr: number): Stallning;
  /** `matJustering` på samma docka, med samma tillägg. */
  mat(fore: Rorelse, efter: Rorelse): Utfall[];
};

// prov/klick/provbakning.ts, intern för startprogrammet och proven
export function provsparen(): ReadonlyMap<string, () => Rorelse>;   // samma namn som provfiler()
```

`ruta` tar också en rörelse som inte är bakad, och kräver därför inte bakningens nyckel som id. Dockan nollställs före varje ruta, för figurmodellen minns armens vridning från rutan före. På en påhittad giv med 71 rutor gav det ingen skillnad mot rutorna i följd (mätt). `visning/scen3d` ändras inte: `visaPose`, `punkt`, `lagg` och `docka` räcker.

Inom `3-rorelser` skriver `reglerna` de här typerna först av allt, och `skärmen` läser dem:

```ts
// justering.ts
export type Del = 'hand' | 'blick';
export type Drag = { readonly del: Del; readonly sida: 'R' | 'L' | null; readonly tid: number; readonly flytt: Tre; readonly huvud: boolean };
export type Besked = { readonly slag: 'kallan' | 'blev' | 'nar-inte' | 'tar-emot' | 'stoppat' | 'last'; readonly cm: number; readonly begart: number; readonly regel: Samre['regel'] | null; readonly del: Del | null };
export function farJusteras(klipp: Klipp | null): 'ja' | 'film' | 'nej';
// justerscen.ts
export type Justerlage =
  | { readonly slag: 'hamtar' } | { readonly slag: 'saknas' } | { readonly slag: 'fel' }
  | { readonly slag: 'klar'; readonly tid: number; readonly langd: number; readonly spelar: boolean; readonly forut: boolean;
      readonly gickInte: boolean; readonly steg: number; readonly besked: Besked; readonly handtag: Readonly<Record<'R' | 'L' | 'blick', Handtag | null>>;
      readonly friTid: Readonly<Record<'R' | 'L' | 'blick', number | null>> };
export type Handtag = { readonly x: number; readonly y: number; readonly fri: boolean };
export type Justerscen = {
  tid(sekunder: number): void; dra(del: Del, sida: 'R' | 'L' | null, dx: number, dy: number, huvud: boolean): void;
  slapp(): void; angra(): void; spela(): Promise<void>; forut(pa: boolean): void; stang(): void;
};
```

## 4. Prov

Inget prov flyttas: casinos prov på editorn bygger på riktiga dealerspår. Alla är nya.

| Prov | Faller om |
|---|---|
| `frihet` är 0 i första och sista rutan, handbytet och landningen, och en ruta med 0 är källans efter `justera` | Skärmen och räkningen är oense |
| `ruta` ger samma ställning som `bakad` i varje ruta ur källan, på den neutrala dockan och på en person | Draget visar något annat än *Spela* |
| `mat` svarar som `matJustering` med samma tillägg. `bakad` ger samma byte som förut | Bakningen har ändrats |
| Varje provspår klarar `provaRorelse` och har sin bakade fils namn, antal rutor och landning. Med `--docka` svarar `.spar` och `figur.glb` 404 | Provdockan visar två olika rörelser |
| Ett rutnät av drag (sida, tid, riktning, storlek) genom skärmens egen funktion: `provaRorelse` är tom, och ytterrutor, handbyte och landning är källans tal för tal | Skarven rör sig |
| Den frysta källan är orörd efter drag, ångra och jämförelse. Ångra i fyra steg ger källan själv | Källan ändras |
| Ett stoppat drag lämnar receptet och historiken orörda. Ett låst handtag ger *last*, inte *når inte* | Fel besked |
| Armen som är sträckt ger *nar-inte* och filten *tar-emot*, och orden säger det som blev av det man drog | Fel orsak, eller ett draget tal som ser ut som det som blev |
| Ångra medan källan visas går tillbaka till det justerade | Drag försvinner utan att det syns |
| Närmaste fria tid, och ingen tid för en rörelse på 13 rutor | Ägaren letar efter en tid som inte finns |
| `DOCKSPAR` når studion med provdockans namn, och är tom med `--docka` | Knappen leder till ett läge utan innehåll |
| Film, hål och bortvalt klipp får inte läget. *Armbåge* finns inte i val eller texter | Något ur ett senare led syns |
| Scenen med påhittad uppspelare: inget hämtas före läget, bara det senaste draget räknas, saknad fil, hängande hämtning och trasigt spår ger var sitt läge, `stang` stänger | Läget låser sig |
| *Spela* ger grannen före, klippet och grannen efter. Saknas en granne spelas resten | Skarven syns inte |
| Klickfallet, under 30 s: öppna med bara tangentbordet, flytta handen, läs talet, ångra, stäng och få tillbaka fokus. Bara `GET` har gått, och ingen till en ny rutt | Något sparas, eller läget kräver mus |

Inget prov väntar på att en rörelse spelas klart. Skärmbilder i 1280 och 390: läget öppet, ett drag med det som blev, *Armen når inte längre*, jämförelsen och telefonens besked.

**Körs lokalt:** `npm run typer`, `npm run lint`, `npm run granser`, `npm run form`, `node verktyg/repo.ts`, och `node verktyg/prov.ts` för `innehall/rorelser`, `innehall/rigg`, `innehall/dockor`, `ytor/studio`, `prov/klick/startprogram/filerna.test.ts`, `prov/klick/dockmappen.test.ts` och `prov/klick/startat/studion/studion.test.ts`. Resten lämnas till CI.

## 5. Beroenden och gränser

Inga nya beroenden, och ingen ändring i `granser.json`, `package.json` eller låsfilen. Delade filer som får några rader: `studion.test.ts` och `prov/klick/LAS-MIG.md`.

**Till ledaren**
1. **Ägarens egen docka går inte att justera än.** Den lätta dockan är packad på ett sätt som figurmodellen inte läser, och spåren finns bara i rörelsepaketet. Två vägar: flaggor i startprogrammet för paketet och basdockan (omkring 120 rader), eller spåren i fillagret (5.1 F16), som 6.6-2 ändå behöver. Förslag: den andra, före 6.6-2.
2. **I molnet går läget inte att öppna än.** *Justera* säger *Kommer* på varje klipp tills spåren finns där och sidan får deras namn. Dockan visas inte heller i molnet än: `DOCKFILER` går bara att sätta till den egna adressen.
3. Gränsen för hur långt axeln följer med, 8 cm, är skattad. Ägaren prövar den först med sin egen docka.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `underlaget` | `innehall/rorelser`, `innehall/rigg`, `prov/klick/provbakning.ts`, `prov/klick/startprogram` | Inget. Skriver först av allt signaturerna för `frihet`, `ruta` och `mat` |
| `reglerna` | `justering.ts`, `justerscen.ts` och deras prov | Signaturerna. Skriver först av allt typerna i avsnitt 3. Proven gör sitt eget spår |
| `skarmen` | `justera.tsx`, `justerlinje.tsx`, `hogerruta.tsx`, `kartan.tsx`, texterna, klickfallet, `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Typerna i `justering.ts` och `justerscen.ts`. Klickfallet körs när de andra två är klara |

**Går det mot 2 500 rader** stryks i ordning: den bredare högerspalten, dragen med musen i tidslinjen (reglaget räcker), grannen efter i *Spela*.
