# Vilka av kamerans bilder som har ersatts av en nyare.
# Speglad ur games (motor/omtag.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

from collections import Counter, defaultdict


def bildposter(man):
    bilder = man.get("bilder", [])
    ersatta = {b["sha256"] for b in bilder if b.get("ersatt") and b.get("sha256")}
    steg = defaultdict(list)
    utpekade = Counter()
    for s in man.get("steg") or []:
        steg[s.get("id")].append(s)
        if isinstance(s.get("poster"), list):
            utpekade.update(i for i in s["poster"] if isinstance(i, str))
    antal = Counter(p["id"] for p in [*bilder, *man.get("filmer", [])] if isinstance(p.get("id"), str))
    filer = Counter(b["fil"] for b in bilder if b.get("fil"))

    def stegfel(b):
        namn, id_ = b.get("steg") or "", b.get("id")
        rader = steg.get(namn, [])
        if not any("poster" in s for s in rader):
            if isinstance(id_, str) and utpekade[id_]:
                return "bilden pekas ut av ett annat steg"
            return None
        if len(rader) != 1:
            return "flera steg med samma namn"
        ids = rader[0]["poster"]
        if not isinstance(ids, list) or not isinstance(id_, str) or not id_ or id_ not in ids:
            return "bilden saknas i stegets postlista"
        if antal[id_] != 1 or utpekade[id_] != 1:
            return "bildens id är tvetydigt i skanningens steg"
        if filer[b.get("fil")] != 1 or not b.get("sha256"):
            return "stegets bild saknar entydig fil eller kontrollsumma"
        if b.get("ospeglad") is False:
            return "spegelvänd"
        if (namn == "rakt_fram" or namn.startswith(("mimik_", "blick_"))) and len(ids) != 1:
            return "steget pekar inte ut en enda bild"
        if namn == "vridning" and b.get("delsteg") and any(
                p is not b and p.get("steg") == namn and p.get("delsteg") == b["delsteg"]
                and p.get("id") in ids and not p.get("ersatt") for p in bilder):
            return "två utpekade bilder i samma vridningsfack"
        return None

    for b in bilder:
        if b.get("ersatt"):
            yield b, "ersatt av en senare bild"
        elif b.get("sha256") in ersatta:
            yield b, "samma byte som en bild som personen har ersatt"
        else:
            yield b, stegfel(b)
