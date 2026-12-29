# Facit: dagens skyddsprov körda på den gamla koden

**Slutsats.** Alla 200 provfiler är gröna på commit `09a3002b` när de körs som i CI: 0 röda, 0 hoppade filer, 0 ostadiga. Ett enskilt fall som CI alltid hoppar över är rött när det körs på riktigt. De 82 körningarna med fasta frön är gröna och gav exakt samma utfall två gånger.

Allt per fil och per frö står i [resultat.json](resultat.json).

| Vad | Filer | Utfall | Tid |
|---|--:|---|--:|
| Vanliga prov (`node --test`, Windows, Node 24.22.3) | 186 | gröna, två varv | 6 min 15 s per varv |
| Rigg: delat bord, plånbok, utkorg (PostgreSQL 16.16, Linux) | 5 | gröna, 50 kontroller, två varv | 34 s |
| Rigg: publicering av spel | 1 | grön, 13 kontroller, två varv | 14 till 35 s |
| Rigg: bolagets team | 1 | grön, 11 kontroller, två varv | 3 till 4 min |
| Rigg: riktig motor över HTTP med TLS | 7 | gröna, 15 prov, en gång i Linux och en gång i Windows | 4 min |
| Fasta frön | 82 körningar | gröna, identiska två gånger | 6 min |

Totalt cirka 20 minuter, plus cirka 3 minuter för `npm ci`. Tiderna är mätta på en dator med 16 kärnor, delvis med andra körningar i gång samtidigt.

## Vilka filer som är med
Skyddsnätet anger antalen 63 och 70 men har ingen lista med filnamn. Jag tog därför med alla filer i någon av tre grupper: IN efter etapp 1, IN efter slutdomarna, eller nämnda vid namn i `skyddsnat.md`. Det blev 200 av repots provfiler. De övriga är inte körda.

## Kör om allt
Skripten, databasen och Linux-versionen av Node ligger i arbetskopian, i den ignorerade mappen `.cache/facit/`.
**Tas arbetskopian bort försvinner de utan varning från Git.** Skripten är därför sparade i [skript/](skript/) (tillagt av ledaren). Kopiera dem till `.cache/facit/` i en arbetskopia på `09a3002b` för att köra om. Databasen och Linux-versionen av Node hämtas på nytt. Den lagade kopian av persistensprovet är inte sparad.

```bash
cd C:/Users/jakem/dev/scoutgaming-arbete/facit-09a3002b
npm --prefix apps/admin ci
for d in services/game apps/speech apps/web apps/studio; do npm --prefix $d ci --ignore-scripts; done
node .cache/facit/kor.mjs --ut varv3            # 186 filer; --bara <regex> väljer ut några
wsl -- bash /mnt/c/Users/jakem/dev/scoutgaming-arbete/facit-09a3002b/.cache/facit/riggar.sh varv3   # i Git Bash: MSYS_NO_PATHCONV=1 först
node .cache/facit/fron.mjs --ut fron-ny.json    # alla fasta frön
```

- Utfall per enskilt prov, med provets namn, ligger i `.cache/facit/utfall/varv1/*.ndjson`. Jämför på dem i etapp 4.
- `riggar.sh` tar även delar: `bord`, `spel`, `studio`, `motor`, `persistens`, `sigterm`.
- Motorriggen går också i Windows: `node tools/run-engine-qa.mjs --postgres-bin <arbetskopian>/.cache/facit/pg-win/native/bin <provfil>`.
- PostgreSQL kom som npm-paket (`@embedded-postgres`) och startas tillfälligt av riggarna. Inget är installerat på datorn. CI använder GitHubs egen PostgreSQL 16.

## De sju databasfilerna som ser gröna ut
Mätt: körs de direkt med `node --test` rapporterar sex av dem "1 pass" utan att prova något. Den sjunde, `partner-team-postgres.mjs`, rapporterar "1 skipped". Så här provas de på riktigt:

| Rigg | Filer |
|---|---|
| `tools/run-shared-table-qa.mjs` (`bord`) | `shared-wallet-sql-checks`, `postgres-shared-table`, `postgres-presentation-receiver`, `postgres-presentation-flow`, `postgres-shared-command` |
| `tools/run-room-game-config-qa.mjs` (`spel`) | `room-game-config-sql-checks` |
| `tools/studio-isolated-qa.mjs` (`studio`) | `partner-team-postgres` |

De tre riggarna kräver Linux. Tiden i `resultat.json` gäller hela riggen, inte filen.

## Fasta frön
| Prov | Frön | Så sätts fröet |
|---|---|---|
| Regelkärnan `core.mjs`, 300 rundor per frö (nytt, skrivet för facit) | `facit-1` till `facit-20` | `deterministicRandom(frö)` ger kort och id; valen är sha256 av `val:<frö>:<nummer>` |
| `fuzz-blackjack.mjs`, 3 000 rundor | 20260822 (förval) och 1 till 20 | miljövariablerna `FUZZ_SEED` och `FUZZ_ROUNDS` |
| `split-rules.mjs`, 50 000 rundor | 20260823 (förval) och 1 till 20 | `node test/blackjack/split-rules.mjs <frö>` |
| Slumpgeneratorns självtest | `facit-1` till `facit-20` | `node tools/rng-sample.mjs --self-test --seed <frö> --scale 0.25` |

- **Kör regelkärnan mot den nya koden:** `node .cache/facit/fron.mjs --bara karna --karna <ny core> --slump <ny deterministic-random> --ut ny.json`. Fältet `spar` är en kontrollsumma över kort, val, pengar och utfall i varje steg; `slutsko` är korten som är kvar.
- Byter den nya koden till hela ören, fältnamn eller antal slumpdrag ändras `spar` utan att reglerna är fel. Jämför då `steg`, `skor` och `saldo` först och räkna om beloppen.
- Fuzz-provet går genom solobordet, som raderas. Dess `spar` räknas i en kopia av provet; provfilen är orörd.
- Övriga prov har fröet fast i koden och tar inget utifrån. `blackjack-presentation.mjs` kör till exempel 300 egna frön varje gång.

## Rött redan i dag
- **`test/storage/postgres-persistence.mjs:318`** hoppas alltid över i CI. Mot egen PostgreSQL faller det med `origins is not defined` (rad 340). Med bara den variabeln tillagd i en kopia faller det igen på rad 361, "Partner launch is unavailable".
- **Följd:** kravet B6, att en stängd spelare inte kan öppnas igen, står sist i det fallet och nås därför aldrig. Jag hittade inget annat serverprov av det. Det måste skrivas nytt.

## Kördes inte, eller bara delvis
- Tre avstängningsfall i `ops/cloud/test/shutdown.test.mjs` hoppas över i Windows. De är körda i Linux och gröna.
- Ingen av de 200 filerna krävde moln eller nycklar. Nycklar rensades ur miljön, och varv 2 loggade 0 anslutningsförsök utanför datorn. Riggarna kördes utan den loggen.
- De 186 vanliga filerna är körda i Windows, medan CI kör dem i Linux. Den skillnaden är inte mätt.
- Att proven faller när skyddet tas bort är inte provat.
