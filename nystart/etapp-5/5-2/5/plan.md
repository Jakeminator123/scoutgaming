# 5.2 PR 5: profil och historik

**Slutsats:** spelaren ser saldo och rundor, byter visningsnamn och språk och loggar ut. Tre delar, omkring 1 250 rader med prov (skattat; förplanen sa 600, och skillnaden är proven och språket i lobbyn). En ny rutt. Ingen ändring i `grund/` och ingen databasfil. Går det över 1 500 flyttas klickprovets mått i tre bredder till nästa leverans, aldrig proven av pengar eller behörighet.

## 1. Innehåll

`W` = `ytor/webb`.

| Fil | Vad | Del |
|---|---|---|
| `W/delar/spelare.ts` | Huvudet bär också profilens språk. `sprakHos` väljer sidans språk | `historik` |
| `W/delar/spelarhuvud.tsx` | `har` märker sidan man är på i menyn | `historik` |
| `W/delar/spelarsida.tsx` (ny) | Ramen för båda sidorna: huvudet, rubriken, *Till lobbyn*, sidfoten och språket | `historik` |
| `W/app/profil/spelaruppgifter.ts` (ny) | Läser spelarens namn, språk, saldo och bolag i sidans egen läsning | `historik` |
| `W/app/historik/historiken.ts` (ny) | Läser summor, rundor och spelens namn, och gör dem till rader. Ren kod utom läsningen | `historik` |
| `W/app/historik/page.tsx`, `W/texter/spelare/historik.ts` (nya) | Sidan och orden | `historik` |
| `W/sidor.ts` | `kommer` tas bort på `/profil` och `/historik`. Menyn visar dem då av sig själv | `historik` |
| `W/app/lobby/page.tsx`, `W/app/lobby/lobbyskal.tsx`, `W/app/[bolag]/page.tsx` | Lobbyn följer profilens språk | `historik` |
| `W/app/profil/page.tsx`, `formular.tsx`, `spara.ts`, `W/texter/spelare/profil.ts` (nya) | Formuläret. Det som händer bakom *Spara* ligger i `spara.ts`, utan React | `profil` |
| `W/app/api/spelare/profil/route.ts`, `rutt.ts` (nya) | `PUT`, `skyddad()` för spelare | `profil` |
| `prov/hand/historiken.test.ts` (ny) | Den spelade handen mot historiken | `proven` |
| `prov/klick/startat/sidan/uppgifterna.test.ts`, `spelaren.ts` (nya), `start.test.ts` | Läsningarna och rutten mot en databas, och klickprovet | `proven` |

**Regler**

- **Pengar:** varje belopp kommer ur `spelarhistorik`, `spelarrundor` och `spelarkonto` med spelarens eget bevis, allt i sidans egen läsning, så att saldo och rundor är ur samma ögonblick. Webben räknar inget: den väljer bara ordet *Vinst*, *Förlust* eller *Lika* efter tecknet på `netto`. Oläsbart blir ett streck. Varje rad har sin egen valuta. Är summorna `null` står *Kunde inte läsas*, aldrig 0.
- **Namn:** ett spel som saknas i svaret från `lasSpelnamn` heter *Borttaget spel*. Raden och beloppen står kvar.
- **Behörighet:** ingen av läsningarna tar en spelares id. Rutten tar exakt `visningsnamn` och `sprak`. Ett id eller ett saldo i kroppen är ett nej.
- **Spara:** ett anrop per klick. Samma sparning två gånger ger samma sak, så efter ett oklart svar står *Vi vet inte om det sparades. Tryck Spara igen.* och knappen är öppen. Namnet prövas med `lasProfil` före anropet. Osparat ger en fråga före en länk och före *Logga ut*, som på chefens sidor.
- **Språket:** profilen, sedan webbläsaren, sedan svenska (förplan 5.0). Sidan ritar `lang` på innehållet och `Sidsprak` med profilens språk, som sätter `<html lang>` efter layoutens. Fliken läser samma språk.
- **Hemmet:** en spelare hos ett bolag har bolagets namn i huvudet, och *Till lobbyn* och *Logga ut* leder till `/<bolag>`. Scouts egna spelare får `/lobby` och `/`. Är bolaget inte öppet gäller Scouts.

**Avvikelser från förplanen**

| Avvikelse | Skäl |
|---|---|
| `spelarsida.tsx` ligger i `delar/`, inte i `app/profil/` | Två sidor delar den |
| Saldot står bara i huvudet, inte en gång till i *Historik* eller *Profil* | Huvudet syns redan där. Ändrat efter granskningen: *Totalt* tog plats från rundorna |
| På en telefon står bara *Spelade rundor* och *Resultat* före listan. Resten av *Totalt* ligger bakom *Visa mer* | Ägaren öppnar sidan för att se handen, och den ska synas utan att man bläddrar. Efter granskningen |
| Menyn är tre synliga val, ingen meny att öppna | Så är huvudet byggt. *Historik* är då ett tryck bort, inte två |
| Rundorna är en lista, inte en tabell | Utseendet har ingen tabell, och listan ryms på en telefon |
| Lobbyns tre filer ändras | Annars byter lobbyn inte språk, och valet i *Profil* ser trasigt ut |

**Lämnas:** äldre rundor än de 50 senaste (sidan säger det, och summorna gäller alla), byte av lösenord, och profilens språk på startsidan, felsidorna och bordets nej. *Profil* och *Historik* under *Mer* vid bordet hör till 4b.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4860`, sedan `http://localhost:4860/provbolaget` (alltid `localhost`).

1. *Skapa konto*, öppna *Kvällsbordet* och spela en hand. *Lämna bordet*, *Till lobbyn*.
2. *Historik*: handen står överst med spelets namn, tid, insats, tillbaka och resultat. Summorna stämmer med handen, och saldot står i huvudet.
3. *Profil*: byt namn och välj *English*, *Spara*. Namnet i huvudet och alla ord byts direkt, och lobbyn är också på engelska.
4. *Log out*. Öppna `/historik`: inloggningen kommer, och sedan historiken.

Skärmbilder av båda sidorna, tom historik och ett fel i formuläret, i 1280 och 390 px, utanför repot.

## 3. Dörrar

```ts
// delar/spelare.ts. Nytt fält sprak, och två nya funktioner
export type Spelaren = { namn: string; sprak: Sprak; saldo: number | null; valuta: string | null };
export type Huvudlage = { lage: 'utloggad' | 'fel' } | ({ lage: 'inne' } & Spelaren);
export function lasHuvudet(tx: Tx, aktor: SpelarAktor): Promise<Spelaren & { bolagId: string | null }>;
export function sprakHos(spelare: Huvudlage, huvuden: Headers): Sprak;
// delar/spelarhuvud.tsx: nytt frivilligt fält har?: Menyvag, som ger aria-current="page"
// delar/spelarsida.tsx
export function Spelarsida(p: { har: Menyvag; rubrik: string; ingress?: string; uppgifter: Spelaruppgifter; children: ReactNode }): ReactElement;
// app/profil/spelaruppgifter.ts. bolag är null för Scouts egna spelare och när bolaget inte är öppet
export type Spelaruppgifter = { spelare: Spelaren; bolag: { slug: string; namn: string } | null };
export function lasSpelaruppgifter(tx: Tx, aktor: SpelarAktor): Promise<Spelaruppgifter>;
export function hemmet(bolag: Spelaruppgifter['bolag']): { lobby: string; efterUtloggning: string };
// app/historik/historiken.ts
export type Historiken = Spelaruppgifter & { summor: Spelarhistorik | null; rundor: readonly Spelarrunda[]; namn: ReadonlyMap<string, string> };
export function lasHistoriken(tx: Tx, aktor: SpelarAktor): Promise<Historiken>;
export type Rundrad = { nyckel: string; spel: string; nar: string; insats: string; ater: string; netto: string; utfall: 'vinst' | 'forlust' | 'lika' | null };
export type Summa = { namn: string; varde: string; forst: boolean };
export type Historikbild = { summor: readonly Summa[] | null; rader: readonly Rundrad[]; fler: boolean };
export function visaHistoriken(h: Pick<Historiken, 'summor' | 'rundor' | 'namn'>, sprak: Sprak): Historikbild;
// app/profil/spara.ts
export type Sparlage = { laddar: boolean; brist: boolean; sparat: boolean; fel: Extract<Utfall<never>, { ok: false }> | null };
export function skapaSparning(p: { visa(l: Sparlage): void; klar(p: Profil): void; hamta?: typeof fetch }): { spara(p: Profil): Promise<void> };
// PUT /api/spelare/profil: { visningsnamn, sprak } in, samma två städade ut. 401, 403, 422 som andra rutter
```

**Orden som klickprovet läser** (svenska, engelska): rubrikerna *Profil*, *Profile* och *Historik*, *History*. Fälten *Visningsnamn*, *Display name* och *Språk*, *Language* med valen *Svenska* och *English*. *Spara*, *Save*. *Sparat*, *Saved*. *Till lobbyn*, *To the lobby*. Listan heter *Rundor*, *Rounds*. Raden är spelets namn, tiden (svensk tid), *Insats*, *Tillbaka* och *Vinst*, *Förlust* eller *Lika* med beloppet. Tomt: *Inga rundor än*.

## 4. Prov

**S** = ses falla en gång. Kvittot säger vad som bröts.

| Provfil | Flyttat | Nytt |
|---|---|---|
| `W/prov/spelaruppgifter.test.ts` | 4 av 9 ur `player-area.mjs`: namn, saldo och länkar, tom historik, två valutor och utfallet, noll rundor | **S** oläsbart belopp blir ett streck. **S** `null` i summorna är aldrig 0. **S** två valutor står var för sig. Saknat namn ger *Borttaget spel* med samma belopp. Hemmet för bolagets, Scouts och ett stängt bolags spelare |
| `W/prov/profil.test.ts` | 1 av 4 ur `player-profile.mjs`: formulärets fält, och saldot går inte att skriva i | **S** två tryck i samma ögonblick ger ett anrop. Fel namn skickas inte. Oklart svar öppnar knappen och säger aldrig *Sparat*. Ett svar med fel form är oklart. `/profil` och `/historik` är giltiga återvägar för en spelare och ingen annan |
| `W/prov/spelare.test.ts` | – | Ändras: språket. Profilens språk går före webbläsarens, och utloggad eller fel ger webbläsarens |
| `prov/klick/startat/sidan/uppgifterna.test.ts` | 2 av 9 ur `player-area.mjs`: utloggad, och ett Scoutkonto som är som ingen inloggning | Mot en databas med rollen `webb`, utan webb och Chrome, som `bolagsskrivning.test.ts`. Se nedan |
| `prov/hand/historiken.test.ts` | – | **S** en vunnen och en förlorad hand genom spelservern: rundans id, spelets namn, insats, åter, netto och ordning är kvittots och plånbokens, och summan av netto är saldots ändring. En hand som pågår står inte där. Medspelaren som inte satsade har en tom historik |

Resten: ett fall är redan täckt (fel utan serverns text, `spelare.test.ts`), ett täcks av `rutter.test.ts`, och fyra stryks (kontotyp, gammal katalogväg, profil utan kolumner, sparade val i webbläsaren).

**`uppgifterna.test.ts`:** rader för A1, A2, B1 (EUR) och en Scoutspelare i bolag A:s spel, med ett borttaget spel. Databasen låser rundans valuta till spelarens och spelets. **S** var och en får bara sina egna, i ordning. Rutten: rätt spelare ändrar bara sin rad. Dubbla tryck med samma och med olika uppgifter ger 200 och en hel sparning. **S** en annan spelares id, saldo, valuta eller bolag i kroppen ger 422. Scouts konto, bolagets konto och utloggad ger 401, och ett avtryck av `identity.accounts`, `play.players` och `play.ledger` är oförändrat efter varje nej.

**Klickprovet** (ett nytt fall, högst 10 s, sist under *Bordet*): kontot som vann i provet av en hel hand öppnar `/historik` utloggat, loggar in och är tillbaka där. Handen står med 50,00 in, 100,00 tillbaka och 50,00 i vinst. *Till lobbyn*, *Historik* och *Profil* i menyn, byt namn och språk, ladda om, lobbyn på engelska, *Log out*. `brister` i 320, 390 och 1280 på båda sidorna. Tom konsol. Lobbyns gamla fall ändras: menyn har nu länkarna till `/profil` och `/historik`.

## 5. Beroenden

Inget nytt yttre paket och ingen ändring i `granser.json`. `prov/hand/package.json` får `@scout/grund-konton` sist, och låsfilen samma rad.

**Till ledaren**

| Nr | Vad | Varför |
|---:|---|---|
| 1 | Den nya raden i `start.test.ts` använder kontot `hand.telefon` | Den ska ligga efter provet av en hel hand, i samma fil, också efter delningen |
| 2 | `uppgifterna.test.ts` sorteras efter `start.test.ts` med flit | Då byter `start.test.ts` inte klickjobb. Räkna om när filen är delad |
| 3 | Delade filer: `sidor.ts` (2 rader), `start.test.ts`, `prov/klick/LAS-MIG.md`, `prov/hand/LAS-MIG.md`, `prov/hand/package.json`, `package-lock.json` | 4b kan röra de fem sista. Kvittot listar varje rad |
| 4 | Lobbyns tre filer ligger utanför leveransens mappar | Se avvikelserna. Bara språket ändras |
| 5 | `dorrar-5.md` rad 75 och 126 säger att `lasSpelnamn` saknas | Den är inne |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `historik` | `W/delar/`, `W/app/historik/`, `W/app/profil/spelaruppgifter.ts`, `W/app/lobby/`, `W/app/[bolag]/page.tsx`, `W/sidor.ts`, `W/texter/spelare/historik.ts`, `W/LAS-MIG.md`, `W/prov/spelare.test.ts`, `W/prov/spelaruppgifter.test.ts` | 520 |
| `profil` | `W/app/profil/` utom `spelaruppgifter.ts`, `W/app/api/spelare/`, `W/texter/spelare/profil.ts`, `W/prov/profil.test.ts` | 330 |
| `proven` | `prov/hand/`, `prov/klick/`, `package-lock.json` | 400 |

Först av allt skriver `historik` typerna i avsnitt 3 och `Spelarsida`, och tar bort `kommer`. De andra läser dörrarna därifrån. `sidor.test.ts` är röd tills båda sidorna finns. `proven` börjar med `prov/hand` och `uppgifterna.test.ts`, som inte behöver Chrome, och tar klickprovet när de två andra är klara. Bara `proven` startar servrar.
