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
| `klientens-kommandon.test.ts` | Klientens egen kod för kommandon, `@scout/spel-blackjack-klient/kommandon`, mot spelservern. Åtta fall |
| `historiken.test.ts` | En vunnen och en förlorad hand mot det som sidan Historik läser, med webbens egen fil, spelarens kaka och kedjans klocka |

Proven ligger direkt i mappen, som i `prov/databas`. Skapa ingen `prov/` här.

## Kedjan

| Lyssnare | Vad den är |
|---|---|
| Webben | En liten server som gör det `ytor/webb/proxy.ts` gör med ett anrop till spelet, med ingressens `signeradVag` och `signera`. Next startas inte |
| Kanalen | `skapaRealtidskanal`. Dess anslutning till spelserverns https-adress går till spelserverns port på `127.0.0.1`, med samma värd i anropet |
| Spelservern | `skapaSpelserver`, med de riktiga delarna och rollen `spelserver` i databasen |

- **Klockan** går som vanligt från fixturens tid, och ett prov flyttar fram den med `klocka.till`. Ett prov väntar på ett läge, aldrig på en tid: `ram(villkor)` för en ram och `tills(villkor)` för något annat.
- **Ett kommando** skickas som klienten skickar det, till webbens adress. Varje ram kommer genom kanalen.
- **Klientens egen kod** får webbläsarens `fetch(vag, val)`. Den skickar klientens byte som de är, svarar med ett `Response` och kastar när förbindelsen bryts eller klienten avbryter.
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

## Det dolda kortet

`delat-bord.test.ts` läser facit ur databasen när korten är givna: varje kort efter sin plats i skon, också de som inte är dragna. Sedan söks varje ram igenom. Ett kort får bara stå på en plats som skon har dragit, och kortet på den dolda platsen får bara stå i presentationen när alla har spelat.

Kvittot `me.lastSettlement` prövas för sig. Det bär den bokförda rundans kort, också dealerns dolda, och står kvar under nästa runda, som kan dras ur en annan sko. Det jämförs därför med facit för sin egen runda, och får aldrig gälla en runda som pågår.

## Det mappen aldrig gör

- Den når aldrig molnet. Varje server startas på `127.0.0.1`.
- Den prövar inte reglerna eller pengarna för sig: det gör `spel/blackjack`, `grund/planbok` och `grund/spelbord`. Det enda som räknas ut här är det väntade saldot.
