# 6.1-4: riktiga bilder på scenerna, och regeln för 3D i steg 5

**Slutsats:** när en scen läggs ut tar webbläsaren en bild ur 3D-scenen, servern prövar och sparar den, och den hör sedan till den utläggningen för alltid. Tre delar, omkring 700 rader och 700 rader prov (skattat). Ingen databasfil, inget nytt beroende och ingen rad i `granser.json`.

Underlag: [plan-6-1](../../plan-6-1.md) rad 6.1-4 och [dorrar-6](../../dorrar-6.md), dörren `stillbild`.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `innehall/scener/stillbild.ts` (ny) | Bildens id ur scenen och sparningen, och frågan som hittar och låser bilden | A |
| `innehall/scener/lagring.ts`, `format.ts`, `ur-rad.ts` | En ny version får bilden. `Scenpost.last` får `bild` | A |
| `ytor/studio/lagg-ut/stillbild.ts`, `bildlager.ts` (nya) | Prövar och sparar bilden. Studions väg till det publika lagret, eller null | A |
| `ytor/studio/app/api/scener/[scen]/stillbild/{route,rutt}.ts` (nya), `scener/indata.ts`, `scenrutter.ts` | Rutten, kroppen och svaret | A |
| `prov/klick/startprogram/fillagret.ts`, `filerna.ts`, `prov/klick/start.ts` | Startprogrammet tar emot och lämnar ut publika bilder | A |
| `visning/scen3d/stillbild.ts` (ny), en kort rad i `index.ts` och i `typer.ts` | Bilden ur scenen, och frågan om den är tom | B |
| `ytor/studio/app/(studion)/5-lagg-ut/bild.ts` (ny), `scenyta.tsx` (ny), `lagg-ut.tsx`, `page.tsx` | Scenen i 3D, bilden vid trycket, meningen före | B |
| `ytor/studio/sidor.ts`, `texter/lagg-ut.ts` | Raden för 3D i steg 5, och texterna | B |
| `ytor/studio/delar/utkastbild.tsx`, `senaste.ts`, `app/page.tsx`, `bibliotek/scener/` | Bilden på scenens kort | C |
| `ytor/webb/delar/lager.ts`, `spelkort.tsx`, `proxy.ts`, `app/lobby/`, `app/spelbolag/` | Bilden i lobbyn, i *Nytt spel* och i *Ändra spel* | C |

**Lämnas:** bild till scener som redan är utlagda, bild för en dealer med person, städning av bilder som aldrig användes, och bilder i molnet (se 7).

**Avgöranden**

1. **Bildens id räknas ur scenens id och sparningens nummer.** Kolumnen `still_asset_id` måste fyllas när versionen skrivs, och en version ändras aldrig. Nu hittar `sparaScenversion` bilden själv. `frys.ts`, *Lägg ut* och dess kropp är orörda, och ett omförsök ger samma bild.
2. **Bilden räknas inte som en ändring.** Samma innehåll ger ingen ny version, med eller utan ny bild. En ny version får sin egen bild, och den gamla står kvar.
3. **Bilden hindrar aldrig.** Saknas den, är den borttagen eller svarar lagret inte, skrivs versionen utan bild. Webbläsaren väntar högst 8 sekunder på bilden och svaret tillsammans, och lägger sedan ut.
4. **Hellre ingen bild än en halv.** Bilden kan inte rättas efteråt. Kom inte dealern, rummet eller bordet fram tas ingen bild.
5. **Formen är fast:** JPEG, 1280 × 720, högst 1 MB. Kroppen är JSON med bilden som base64, för `skyddad()` läser bara JSON. Servern läser formen ur innehållet med `lasBildform` och bestämmer själv filtyp och sökväg. Servern avkodar inte bilden, så frågan om den är svart eller genomskinlig avgörs i webbläsaren, före skickandet.
6. **Bara en dealer utan person.** Det prövas i rutten, före lagret, och igen när versionen skrivs. `PERSONFILER_OPPNA` läses inte, så grinden öppnar ingen väg.
7. **Rätten är `scen.tilldela`,** samma som *Lägg ut*. Förplanen säger `innehall.skriva`; ledarens ord gäller.
8. **Kortet i studion** visar bilden när scenen inte är ändrad sedan den lades ut. Annars visas ritningen av det som är sparat nu. Ritningen ligger under, så en bild som inte laddar lämnar inget hål. Lobbyn och *Nytt spel* gör likadant.

## 2. Det ägaren ser

`node prov/klick/start.ts --port 4890 --med-spel --docka <mapp> --filer <mapp>`, och logga in med Scouts konto.

1. **`/studio/4-gra-studio`:** välj, spara och gå till steg 5. Scenen står där i 3D, i stället för ritningen.
2. **Steg 5:** tryck *Lägg ut*. Är lagret eller 3D borta står det före trycket: *Scenen läggs ut utan egen bild. På korten visas en ritad bild.*
3. **`/studio/bibliotek/scener`** och studions första sida: scenens kort har bilden.
4. **`/lobby?bolag=scout`** och bolagets *Nytt spel*: samma bild på spelets kort och på dealern.

Skärmbilder i 1280 och 390 punkter av alla fyra.

## 3. Dörrar

```ts
// innehall/scener/stillbild.ts, ut genom '@scout/innehall-scener/lagring'
export const stillbildsId: (sceneId: string, revision: number) => string;
/** Ett nej: saknas, inaktuell (annan sparning) eller nekad (dealern har en person). Läser bara. */
export function kravStillbildsplats(db: Las, p: { sceneId: string; revision: number }): Promise<void>;
// innehall/scener/format.ts: sökvägen i det publika lagret, null utan bild. Nytt fält sist i Scenpost.last
bild: string | null;

// ytor/studio/scenrutter.ts: POST /api/scener/[scen]/stillbild
export type Stillbildsfraga = { revision: number; bild: string };   // base64
export type Stillbildssvar = { sparad: true };
export const STILLBILD = { bredd: 1280, hojd: 720, storst: 999_980 } as const;   // storst i byte: 1 MB med de 20 som servern lägger till

// ytor/studio/lagg-ut/bildlager.ts. null: bilder går inte att spara här
export type Bildlager = { spara(fil: Fil, innehall: Uint8Array): Promise<void>; taBort(fil: Fil): Promise<void> };
export function lasBildlager(miljo?: Miljo): Bildlager | null;

// visning/scen3d
export function arTom(punkter: Uint8ClampedArray): boolean;          // helt svart eller helt genomskinlig
stillbild(matt: { bredd: number; hojd: number }): Promise<Blob | null>;   // ny metod på Uppspelare

// ytor/webb/delar/lager.ts: null utan lager och för en trasig sökväg
export function bildadress(vag: string | null, lager?: Lager | null): string | null;
```

Rutten är `skyddad()` med `redan` (bilden för sparningen finns: svara ja), `forarbete` (formen, `kravStillbildsplats` på ytans pool, sedan lagret) och `gor` (`kravStillbildsplats`, `registreraFil`, `lasOmAktor`). Utan lager: 503 `lagring`. Varje anrop har en egen sökväg: servern lägger 16 slumpade byte i en kommentar i bilden, och avtrycket står i sökvägen. `stada` tar därför bara anropets egen fil, utan att läsa registret. Två bilder samtidigt, också två lika, ger en: den andra får 409 `inaktuell`.

## 4. Prov

Inga fall flyttas ur de gamla repona. Nya, omkring 40 fall:

| Var | Vad |
|---|---|
| `visning/scen3d/prov/stillbild.test.ts` | Ritade bilder: svart, genomskinlig, nästan svart med en ljus fläck, vanlig. Ytans storlek är återställd efteråt |
| `innehall/scener/prov/stillbild.test.ts` | Ny version får bilden, den gamla står kvar, lika innehåll ger ingen ny version, borttagen bild och dealer med person ger version utan bild |
| `ytor/studio/prov/stillbild.test.ts` | PNG, SVG, rörlig bild, fel mått, för stor, trasig base64 och extra fält nekas. Lagret hänger eller svarar fel |
| `scenrutterna.test.ts` i `prov/klick/startat/studion/` | Utan konto, bolagets konto, Chef och Utvecklare. Gammal sparning, dubbel begäran, två olika bilder samtidigt, *Lägg ut* med och utan bild |
| `5-lagg-ut/prov/bild.test.ts` | Ett tryck lägger ut en gång när bilden saknas, är tom, nekas eller hänger |
| Studions `sidor.test.ts`, `proxy.test.ts` | Steg 5 har samma regel som steg 4, och inget mer |
| Korten i studion och webben, webbens `lager.test.ts` och `proxy.test.ts` | Bild eller ritning, adressen, och att bara lagrets värd läggs till, bara för bilder |
| Sista fallet i `gra-studion.test.ts` | 3D-koden släpps i steg 5, konsolen är tom, och kortet i Scouts lobby har en bild som har laddat. Under 30 s, och raden i tabellen i `prov/klick/LAS-MIG.md` rättas. Inget tak höjs |

## 5. Beroenden

Inga nya. Studion når redan `grund/filer`, `innehall/scener` och `visning/scen3d`. Blobklienten laddas bara på servern, i `bildlager.ts`.

## 6. Delarna

- **A, servern:** skriver först av allt dörrarna i avsnitt 3 som är A:s (typerna och signaturerna). B och C läser dem där.
- **B, steg 5:** 3D-bilden, sidan, säkerhetsregeln och klickfallet.
- **C, korten:** studions kort och webben.

## 7. Till ledaren

1. **I molnet blir det ingen bild än, inte heller med lager och nyckel.** Utläggningen går igenom utan bild, och steg 5 säger det före trycket. Be inte ägaren om nyckeln förrän a och b finns. Det som krävs:
   - a. Att steg 5 når dockan och hennes vila. `DOCKFILER` tar bara en väg på den egna adressen, och ingen leverans i planerna ger dem ur lagret än. Ändringen i `ytor/studio/filer.ts` hör till ledet som äger filen.
   - b. Bordets fil (`BORDSFIL`, som får ligga på lagrets värd), och för en scen med ett rum även rummets bild. `RUMSBILDER` tar bara den egna adressen. Dörren `lasStudioval` finns, men studion läser den inte än.
   - c. `FILVARD` och en ny hemlighet hos studion, `STUDIO_PUBLIK_NYCKEL`. Nyckeln kräver ägarens ja. Inget sätts här.
2. **Studions säkerhetsregel på `/` och `/bibliotek/scener`** saknar lagrets värd för bilder. I molnet visas då ritningen. Det som behövs i `ytor/studio/proxy.ts` är `lager` utan `tredimension` på de två sidorna. Ändringen hör till ledet som äger filen.
3. **En dealer med person får ingen bild,** vad grinden än säger. En publik fil kan inte bära en person, en uppladdad bild som aldrig blev använd hittas inte av raderingen, och kopior kan ligga kvar en stund. Regeln behöver ett beslut när en filmdealer går att lägga ut.
4. **Lobbyn visar scenens bild också när bolaget har valt en annan bakgrund eller ett annat bord.** Frågan i `grund/publicering/lagring/lobby.ts` bör då svara null. Mappen är inte vår. Tills dess visar *Nytt spel* samma bild som lobbyn, och raden säger att det bolaget har valt syns först vid spelbordet. Ändras frågan ska `kortbild` i `ytor/webb/app/spelbolag/spelval.ts` ge null igen i samma PR.
5. **En bild vars utläggning sedan föll** ligger kvar med sin rad. Högst en per sparning, omkring 0,3 MB (skattat). Nästa försök använder den.
6. **Delade filer:** `innehall/scener/lagring.ts`, `visning/scen3d/index.ts` och `typer.ts`, och `ytor/studio/prov/miljo.test.ts` ändras också av andra led. Raderna hålls få och står i kvittot.
