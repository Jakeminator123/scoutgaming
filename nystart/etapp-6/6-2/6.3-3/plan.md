# 6.3-3: ta emot en färdig docka

**Slutsats:** omkring 2 700 rader med prov (skattat; förplanen sade 950) i tre delar som byggs samtidigt. Utvecklaren lämnar in en docka i steg 1, får svar i fliken på några sekunder och ser henne stå stilla i steg 2. Ingen databasfil, ingen ny rättighet, inget nytt beroende, inget i molnet. Grinden för verkliga personer är stängd hela tiden.

## 1. Innehåll

| Fil | Gör | Del |
|---|---|---|
| `innehall/dockor/format.ts` | Typerna i avsnitt 3. **Skrivs först av allt** | A |
| `innehall/dockor/kontroll.ts` | `provaDockfil`: hela kontrollen, ren, samma i fliken och i jobbet. Mäter händerna mot `handprofiler.json` | A |
| `innehall/dockor/ta-emot.ts` (ny) | `taEmotDocka`: kontroll, tvätt av namn, två lätta filer och måtten. Filer in, filer ut. 6.7 avslutar med samma | A |
| `innehall/dockor/lagring.ts` | `taEmotDockversion`, `oppenBakning`, `sattDealerperson`, `lasDockor`, `lasDealrarUtanPerson` | A |
| `innehall/rigg/baka.ts` | `skapaBakare` tar en vald handprofil och visar sin `rad` | A |
| `innehall/personer/lagring.ts` | `sparaUnderlag`: en tvättad bild i personens underlag | A |
| `tjanster/dealerworker/jobb/`: `ta-emot-docka.ts`, `tvatta-bild.ts`, `latta-varianter.ts` (nya), `index.ts` | De tre jobben. Raderna i `jobbtyper.ts` finns redan | A |
| `ytor/studio/dockrutter.ts` (ny), `filrutter.ts` | Kontraktet med webbläsaren, och slaget `bevis`. **Skrivs först av allt** | B |
| `ytor/studio/app/api/dockor/`, `api/dealrar/[id]/person/` (nya) | De två rutterna | B |
| `ytor/studio/app/api/filer/` | Beviset: fil och samtycke i samma transaktion | B |
| `1-input/ta-emot.tsx`, `dockforsok.ts` (nya), `ny-dealer.tsx` | Rutan, försöket och raden i listan | C |
| `1-input/bevis.tsx`, `knyt.tsx` (nya), `personkort.tsx`, `personlage.ts`, `page.tsx` | *Lämna beviset* och *Knyt en dealer* på personens kort | C |
| `2-docka/page.tsx`, `dockan.tsx`, `stilla.ts` (nya), `egen-docka.tsx` (bort) | Dockorna, svaret, *Välj handstorlek* och dockan stilla | C |
| `delar/filmottagning.tsx`, `sidor.ts`, `texter/` | Egen knapptext och kontroll före uppladdningen. 3D i steg 2. Beskeden på ett ställe, `texter/dockbesked.ts` | C |
| `prov/klick/startprogram/` | Riggens rad i den egna databasen, annars har en dockversion inget att peka på | C |
| `LAS-MIG.md` i varje mapp som ändras, och prov | Avsnitt 4 | A, B, C |

**Avgöranden**

1. **Facit är tabellen *Ta emot en docka: vad kontrollen säger* i plan-6-2,** ord för ord. Koden svarar med en brist, aldrig en text. Texten står bara i `texter/dockbesked.ts`, som *Prova egen docka* kan läsa.
2. **Jobbet räknar om allt** och litar varken på fliken eller på uppgifter i filen. Ett nej om filen är ett svar och inte ett fel: jobbet blir klart, med bristen i sitt sista framsteg. Annars hade kön försökt tre gånger och bara kunnat säga *Filen går inte att använda*.
3. **En profil passar** när handrygg och längd, omräknade till 1 730 mm, är inom 3 mm på båda händerna. Annars är den närmaste förvald. Valet sparas i versionens `hand_profile`.
4. **Ingen version utan handprofil.** Då står bara svaret *Välj handstorlek* i jobbet. Samma fråga en gång till, med storleken, ger ett nytt jobb som skriver versionen.
5. **`taEmotDockversion` ger numret** under dealerns lås och väljer riggen på namnet. Samma filer och mått igen ger samma nummer. `sparaDockversion`, med eget nummer, ligger kvar för startinnehållet.
6. **Namnen:** med en person skrivs en tvättad källa, och originalet bär personens märke sedan uppladdningen. Utan person finns inget namn att leta efter, men svaret kan vara fel. En led som riggen inte känner får därför alltid ett nummer, redan i källan, och de lätta filerna och bakningen har aldrig namn eller extra uppgifter. Känner riggen alla leder är källan filen som den kom. Knyts dockan till en person i efterhand tvättas källan inte om: den är privat, får personens märke och raderas med personen. En inlämnad fil som ingen version pekar på, till exempel en nekad, läggs då i personens underlag. Så når raderingen varje fil.
7. **Målet är `dealer/<id>/fil/<id>`.** Två tryck ger ett jobb. Rutten läser också ett jobb som är klart, så ett sent omförsök ger samma svar.
8. **Steg 2 läser `?dealer=` och `?fil=`,** så en omladdning visar samma docka också innan versionen finns. Hon ställs bakom bordet i filens grundställning med `visaPose`. Ingen bakning behövs.
9. **Beviset är den enda filen före samtycket.** Tillståndet begärs med slaget `bevis` och kräver grinden och en aktiv person. Slutanropet måste bära textens version och skriver filen och samtycket i ett steg. Utan den gäller den vanliga regeln, och då nekas filen.
10. ***Knyt en dealer* står på personens kort** och når också filmdealrar, som 6.3-5 begärde. En docka vars inlämnade fil ingen har avgjort än nekas med *Gör klart dockan först*: jobbet är öppet, väntar på en handstorlek eller gick inte. En nekad docka går att knyta, också utan version.
11. **Bilder över 4 096 punkter** skalas ned av `tvatta-bild`. JPEG, PNG och WebP tas emot, SVG aldrig.

**Lämnas:** bakningen av rörelser i `ta-emot-docka` (spåren kommer med 5.1 F16), rörelseprovet och godkännandet (6.3-4), *Gör klar* (6.4-1), att ta bort en dealer (6.7-10), en knapp för `latta-varianter` (ingen behöver den än).

**Kan flyttas** om leveransen växer: beviset och de tre bilderna, omkring 450 rader. De syns ändå inte förrän grinden är öppen och samtyckets text är godkänd.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4880`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4880/studio/1-input`.

1. *Färdig docka* → *Ta emot en docka*. Skriv ett påhittat namn och välj en docka ur games utan verklig person. Svaret kommer i rutan: grönt, eller en mening per brist.
2. Svara *Nej* på *Syns en verklig person?* och tryck *Ta emot*. Med *Ja* säger rutan varför det inte går än.
3. Steg 2 öppnas med dockan stilla bakom bordet, och raden säger *Väntar*, *Pågår* och *Klart*. Känns händerna inte igen väljs storleken här.

Allt går med bara tangentbordet och på 390 punkter. Skärmbilder i 1280 och 390: listan, rutan med vald fil, grönt, en brist, handstorleken, dockan stilla.

## 3. Dörrar

```ts
// @scout/innehall-dockor/format
export type Handprofil = 'man' | 'prov70' | 'kvinna';
export type Dockbrist = 'olaslig' | 'ror-sig-inte' | 'ogon-mun' | 'handstorlek' | 'for-tung';
export type Dockprov =
  | { lage: 'nekad'; brist: 'olaslig' | 'ror-sig-inte' | 'for-tung' }
  | { lage: 'mottagen'; brister: readonly ('ogon-mun' | 'handstorlek')[]; profil: Handprofil | null; narmast: Handprofil; kallhojdMm: number };
/** Jobbets sista framsteg. tal: ogonMun, namnBort, version, narmast (platsen i HANDPROFILER) */
export type Docksvar = 'klar' | 'handstorlek' | 'olaslig' | 'ror-sig-inte' | 'for-tung';
export type Mottagen = { id: string; namn: string; medPerson: boolean; version: number | null; telefon: string | null };

// @scout/innehall-dockor/kontroll (ren, också i fliken)
export const STORSTA_DOCKFIL: number;                       // 256 MiB
export function dockfilForStor(bytes: number): boolean;
export function provaDockfil(fil: Uint8Array): Dockprov;    // kastar aldrig

// @scout/innehall-dockor/ta-emot (bara servern)
export function taEmotDocka(val: { fil: Uint8Array; personensNamn: string | null; handprofil: Handprofil | null }): Promise<
  | { lage: 'nekad'; brist: 'olaslig' | 'ror-sig-inte' | 'for-tung' }
  | { lage: 'handstorlek'; narmast: Handprofil; ogonMun: boolean }
  | { lage: 'klar'; tvattad: Uint8Array | null; dator: Uint8Array; telefon: Uint8Array; kallhojdMm: number; rad: Bakrad; ogonMun: boolean; namnBort: boolean }>;

// @scout/innehall-dockor/lagring
taEmotDockversion(tx: Tx, val: { dealerId: string; kalla: string; dator: string; telefon: string; kallhojdMm: number; rad: Bakrad }): Promise<{ version: number; utfall: 'ny' | 'fanns' }>
oppenBakning(tx: Tx, val: { dealerId: string; version: number }): Promise<number>
sattDealerperson: (tx: Tx, val: { dealerId: string; personId: string }) => Promise<void>        // till knytPerson
lasDockor(db: Las): Promise<readonly Mottagen[]>
lasDealrarUtanPerson(db: Las): Promise<readonly { id: string; namn: string; slag: Dealerslag }[]>
// @scout/innehall-personer/lagring
sparaUnderlag(tx: Tx, val: { personId: string; filId: string; slag: 'image' }): Promise<void>
// @scout/innehall-rigg/baka: Docka får handprofil?: { namn: string; version: number }, och Bakare får rad: Bakrad

// ytor/studio/dockrutter.ts (ren)
export type Dockfraga = { id: string; namn: string; fil: string; person: string | null; bilder: readonly string[]; handprofil: Handprofil | null };
export type Docksvaret = { dealer: { id: string }; jobb: { id: string } };
export type Knytfraga = { person: string };
```

| Rutt | Skydd | Nej |
|---|---|---|
| `POST dockor` | `skyddad()`, scout, utvecklare, `innehall.skriva` | 401, 403 (rätten, eller en person med stängd grind), 422 trasig kropp, 409 `personens_namn`. En okänd fil, en annan dealers fil, fel slag och fel person ger samma `saknas` |
| `POST dealrar/[id]/person` | Samma | 401, 403, 422. En okänd dealer och en okänd person ger samma svar. 409 när dealern har en annan person eller inte är klar |

Journalen: `dealer.received`, `dealer.person_denied` vid *Nej*, `dealer.person_linked` och `person.consented`, alla redan i listan. Rutten tar låsen i ordningen person, dealer, filer.

## 4. Prov

**Ur de gamla repona: 2 fall,** de två första i förlagans `glbprov.test.ts` (läsningen av filen, och ansiktets stöd), med egna GLB. De fyra andra provar figurmodellens höjd, händer och ögon, och hör inte hit. `image-signature.mjs` och `dealer-identity.mjs` har inga egna prov (räknat).

| Var | Nya fall | Antal | Del |
|---|---|---:|---|
| `innehall/dockor/prov/` | En GLB per rad i facit och en grön. Gränsen 256 MiB prövas på talet. De tre profilerna och en hand mitt emellan. Ett namn i nod, material och extra uppgifter är borta ur alla tre filerna, och rörelsedelarna som riggen läser är kvar | 9 | A |
| `tjanster/dealerworker/jobb/mottagningen.test.ts` (ny) | Jobben mot en riktig databas: grönt ger en version, ingen profil ger ingen, omförsök och avbrott ger aldrig två, samtycket återkallat under jobbet ger inget, bilden saknar plats, `latta-varianter`, och `oppenBakning` före och efter en låst scen | 7 | A |
| `uppladdningen.test.ts`, stegen i `mottagningen.ts` (ny) | Båda rutterna och beviset: utloggad, bolagskonto, utan rätten, trasig kropp, en annan dealers fil, fel slag, dubbla tryck, stängd grind, och öppen grind i provets egen process med en påhittad person | 7 | B |
| `1-input/prov/`, `2-docka/prov/`, `ytor/studio/prov/` | Försöket, varje brist har sin mening, ställningen bakom bordet, sidlistan och kropparna | 6 | B, C |
| `studion.test.ts`, stegen i `ta-emot.ts` (ny) | Brist, grönt, *Ta emot*, omladdning, dockan stilla, 390 punkter. Väntar på attribut, aldrig på jobbet. Under 10 s | 1 | C |

Fallet om en egen docka i `gra-studion.test.ts` och fallet om de fem stegen ändras: uppladdningen flyttar från steg 2 till steg 1.

## 5. Beroenden och gränser

Inget nytt beroende, så låsfilen är orörd. `granser.json`, två ändringar: `innehall/dockor` läser `studio.scene_versions`, och `innehall/dockor/ta-emot.ts` läggs i `aldrig_i_webblasaren`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: kontrollen och jobben** | `innehall/dockor`, `innehall/rigg/baka.ts` med prov och LAS-MIG, `innehall/personer/lagring.ts` med prov och LAS-MIG, `tjanster/dealerworker/jobb`, dess LAS-MIG, `granser.json` | Inget. Typerna och signaturerna först |
| **B: rutterna** (behörighet, omkring 750 rader) | `ytor/studio/dockrutter.ts`, `filrutter.ts`, `app/api`, `prov/rutter.test.ts`, `prov/klick/startat/studion/uppladdningen.test.ts` och `mottagningen.ts` | A:s lagring. `dockrutter.ts` först |
| **C: sidorna** | `ytor/studio/app/(skapa-dealer)`, `delar`, `texter`, `sidor.ts` och dess prov, `LAS-MIG.md`, `prov/klick` i övrigt | A:s `kontroll.ts` och `format.ts`, B:s kontrakt |

## 7. Till ledaren

1. **Originalet till en tvättad bild ligger kvar** i det privata lagret, med personens märke, och raderas med personen. Dealerworkern får inte begära bort en enskild fil. Dörren som saknas i `grund/filer`: `begarTvattad(tx, { id, personId })` för rollen `dealerworker`.
2. **De lätta filerna är privata.** Spelaren når dem först när *Lägg ut* gör publika kopior. Ingen plan säger vem som bygger det för en egen docka.
3. **Samtyckets text är ett utkast,** så också med öppen grind nekas varje verklig person tills ägaren har godkänt texten.
4. **Uppladdningen tar 250 MB,** kontrollen 256 MiB. Den lägre gäller i studion.
5. **Delade filer:** `granser.json`, `filrutter.ts`, `sidor.ts`, `filmottagning.tsx`, `studion.test.ts`, `gra-studion.test.ts` och `prov/klick/LAS-MIG.md`. Ändringarna är små och ligger sist i sina listor.
