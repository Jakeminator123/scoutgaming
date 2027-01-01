# En hel hand

Prov som spelar en hel hand genom hela kedjan: webbens signering, realtidskanalen, spelservern och en riktig databas. Paketet ligger utanför lagren, läses av ingen och släpper inte ut något.

| Kommando i roten | Gör |
|---|---|
| `node prov/databas/kor.ts prov/hand` | Kör proven mot provklustret |

| Fil | Innehåll |
|---|---|
| `kedja.ts` | `nyKedja`: tre lyssnare på `127.0.0.1` mot en egen provdatabas med fixturen, och webbläsare som bara känner den publika adressen |
| `genom-kanalen.test.ts` | Ett kommando i den ena anslutningen syns i den andra, genom alla tre lyssnarna. Sju fall |
| `delat-bord.test.ts` | Två spelare vid samma bord, från plats till saldo efter avräkningen, och ett skobyte |
| `klientens-kommandon.test.ts` | Klientens egen kod mot spelservern: åtta fall för kommandona, `@scout/spel-blackjack-klient/kommandon`, och fyra som trycker på hela bordet: dubbla och dela, försäkra, sidoinsats, och *Ångra* efter *Rensa* och en omladdning |
| `fullt-bord.test.ts` | Två spelare fyller bordet, en tredje väntar och får en ruta efter rundan. Ett fall |
| `historiken.test.ts` | En vunnen och en förlorad hand mot det som sidan Historik läser, med webbens egen fil, spelarens kaka och kedjans klocka |
| `pausen.test.ts` | Bolaget pausar spelet mitt i en runda och öppnar det igen: nekat val, stängd anslutning, en enda avräkning och ingen ny runda under pausen. Ett fall |
| `rapporten.test.ts` | En vunnen, en förlorad och en lika hand hos Bolag A och en hand hos Bolag B, mot bolagets rapport, chefens rapport och översikten: samma tal som i `play.settlements` och `play.ledger`. En pågående hand räknas inte |
| `rorelsen.test.ts` | *En rörelse ändrar aldrig pengar*: samma sko tre gånger, utan scen, med en hel och med en som kastar och hänger. Sedan med en hel och med en trasig film. Saldo, journal, avräkning och kvitton är samma rader |
| `sparren.test.ts` | En spelare spärras mitt i en hand, och en gång till med bara insatsen lagd: klockan spelar klart, handen avgörs en gång och nya insatser nekas |
| `stangningen.test.ts` | Chefen pausar spelet, stänger bolaget eller tar bort ett av dem mitt i en given hand: draget nekas, klockan avgör handen en gång, och varken en insats eller en hand håller kontot kvar. Läser bordets rad i databasen, för ingen släpps in för att titta på ett stängt spel |

Proven ligger direkt i mappen, som i `prov/databas`. Skapa ingen `prov/` här.

## Kedjan

| Lyssnare | Vad den är |
|---|---|
| Webben | En liten server som gör det `ytor/webb/proxy.ts` gör med ett anrop till spelet, med ingressens `signeradVag` och `signera`. Next startas inte |
| Kanalen | `skapaRealtidskanal`. Dess anslutning till spelserverns https-adress går till spelserverns port på `127.0.0.1`, med samma värd i anropet |
| Spelservern | `skapaSpelserver`, med de riktiga delarna och rollen `spelserver` i databasen |

- **Klockan** går som vanligt från fixturens tid, och ett prov flyttar fram den med `klocka.till`. Ett prov väntar på ett läge, aldrig på en tid: `ram(villkor)` för en ram och `tills(villkor)` för något annat.
- **Ett kommando** skickas som klienten skickar det, till webbens adress. Varje ram kommer genom kanalen.
- **Klientens egen kod** får webbläsarens `fetch(vag, val)`. Den skickar klientens byte som de är, svarar med ett `Response` och kastar när förbindelsen bryts eller klienten avbryter. `anrop` är allt som har gått den vägen, och `tappa(antal)` tappar svaren på de nästa.
- **Hela bordet:** `oppnaBordet()` öppnar klientens bord som sidan gör det, med kommandona genom webben och ramarna genom kanalen. Klientens timrar går efter kedjans klocka: flyttar provet fram den går de som då är sena genast.
- **Korten:** `laggSko` lägger skons nästa kort i den ordning de dras: ruta 6 först och ruta 0 sist, dealerns öppna, ett varv till och dealerns dolda.
- **Stopp och start:** `stoppaTjansten`, `stoppaSpelservern`, `startaSpelservern`, `stangKanalen` och `startaKanalen`. `tappaNastaSvar` låter webben tappa ett svar som spelservern redan har gett.
- **Efter provet** stängs varje anslutning och server, också när provet har fallit, och plånbokens böcker prövas med `kontrolleraBocker`.

## Ett tryck, ett kvitto

`klientens-kommandon.test.ts` räknar i databasen efter varje fall: ett kvitto per `commandId` och en reservation per insats. Svaret till klienten räcker inte som bevis.

| Fall | Så blir det |
|---|---|
| Svaret försvinner efter att servern sparat | `tappaNastaSvar`. Klienten frågar igen med samma nummer och samma byte |
| 503 innan något är sparat | `stoppaTjansten` |
| 503 efter att kommandot är sparat | Rollen `spelserver` får inte skriva i `play.table_presence`, som skrivs efter kommandot |
| Kommandot väntar längre än klientens gräns | Provet låser spelarens rad i databasen och släpper den efteråt |
| Två svar i rad försvinner, och spelservern startas om mitt i rundan | `tappa(2)` och `startaSpelservern`. Samma knapp trycks igen hela vägen, också när nästa hand kan spela, och trycket görs om med samma nummer |

- **Försäkringen:** beloppet i frågan räknar klienten själv. Efter svaret står det i spelarens eget läge, `me.insurance`, per ruta. Provet kräver att båda är exakt den reservation som servern gör, och att ingen ram till den andra bär svaret förrän han har svarat. Då står det på handen, i `insured`, för båda.
- **En omladdning** är `stang()` och ett nytt `oppnaBordet()` med samma webbläsare. Klienten är då ny och minns inget, så det som syns kommer ur läget.

## Fullt bord

Fixturen har två spelare hos Bolag A, så `fullt-bord.test.ts` lägger till en tredje. Väntan förnyas var tionde sekund på kedjans klocka. Provet räknar den tredjes väntor, och kräver att de som sitter inte får en enda ram av dem.

**Hoppar klockan 10 sekunder** mitt i ett av bordens varv räknar spelservern varvet som hängt, och svarar 503 `inte_igang` tills det är klart. Med en riktig klocka händer det bara när varvet verkligen har hängt. Räkna därför kommandon efter numret, aldrig efter antalet anrop: klienten skickar samma byte igen efter ett 503.

## Det dolda kortet

`delat-bord.test.ts` läser facit ur databasen när korten är givna: varje kort efter sin plats i skon, också de som inte är dragna. Sedan söks varje ram igenom. Ett kort får bara stå på en plats som skon har dragit, och kortet på den dolda platsen får bara stå i presentationen när alla har spelat.

Kvittot `me.lastSettlement` prövas för sig. Det bär den bokförda rundans kort, också dealerns dolda, och står kvar under nästa runda, som kan dras ur en annan sko. Det jämförs därför med facit för sin egen runda, och får aldrig gälla en runda som pågår.

## Scenen och pengarna

`rorelsen.test.ts` spelar samma hand, med en dubbling och en delning, mot var sin databas. Scenspelaren är klientens riktiga och hör till samma bord som trycken. Ritytan, dockan, filmdealern och filerna är påhittade i provet, för 3D-koden går inte att köra utan webbläsare.

- **Det som jämförs** är hela rader ur `play.players`, `play.ledger`, `play.settlements`, `play.wallet_reservations` och `play.table_receipts`. Bara id:n, tider och avtryck är borttagna. Får en tabell en ny kolumn är den med av sig själv: är den ny varje gång läggs den till bland de borttagna.
- **Varje tryck** ska skickas i samma stund som det görs, vad scenen än håller på med.
- **Sett falla:** när klientens `tryck` väntade på att dealern skulle synas kom det första trycket aldrig i väg i den trasiga scenen. Filmens prov föll när scenspelaren släppte ut filmens fel i stället för att stänga scenen.

Så spelar ägaren samma sak själv: [Spela vid Dealerbordet](../klick/LAS-MIG.md#spela-vid-dealerbordet).

## Det mappen aldrig gör

- Den når aldrig molnet. Varje server startas på `127.0.0.1`.
- Den prövar inte reglerna eller pengarna för sig: det gör `spel/blackjack`, `grund/planbok` och `grund/spelbord`. Det enda som räknas ut här är det väntade saldot.
