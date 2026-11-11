// "No more bets" när satsningen stänger (Emil 3 nov: "Astrid måste alltid säga No more bets"). Gjord en gång i förväg
// (mockups/26_…/gor-utrop.mjs): rösten (Cartesia Freja) och munnen (rouletteens läppsynk) på ett bestämt lugnt idle-klipp
// från ruta 0, så att den finns även när ingen GPU är varm. Spelet lägger klippet så att rösten börjar vid stängningen
// (spel.mjs), rösten startar på klippets egen klocka (ljudFore in i klippet) och lappen ritas för den kroppsruta som syns:
// munnen kan aldrig hamna ur synk med rösten, och utan klippet på skärmen hörs ingen röst.
// Varje runda snurrar (Emil 10 nov), så det sägs alltid i det lugna klippet efter kastet (de sena varianterna i kastklippet
// behövs inte längre).
//   cfg (katalogens dealer.utrop): { mapp, klipp, nomorebets: [id, …] }
//   filer: <id>.json, <id>[.q1|.q2].bin, <id>.m4a
import { decode, lipsSupported } from "./lappar.mjs";

/** Var munnen rör sig i utropet, ms in i dess klipp: [första lappen, efter sista], eller null. Rutorna utan lapp är tystnad
 *  (före rösten och efter den): där får en replik höras (Emil 3 nov kväll). Även servern (roulette-lipsync.mjs). */
export function talSpann(meta, fps = 24) {
  const r = (meta?.delar ?? []).flatMap((d) => d.rutor ?? []).map((x) => x?.ruta).filter((x) => Number.isFinite(x));
  return r.length ? [Math.round((Math.min(...r) * 1000) / fps), Math.round(((Math.max(...r) + 1) * 1000) / fps)] : null;
}

export function skapaUtrop({ cfg, niva = () => 0, volym = () => 1, horbar = (a) => a }) {
  if (!cfg?.nomorebets?.length || !lipsSupported()) return null;
  const take = cfg.klipp.replace(/\.mp4$/, "");
  let aktiv = null;                     // { id, nr, meta, rutor: Map(ruta -> {bitmap, rect}), ljud, spelad, klar }

  async function ladda(a) {
    const meta = await (await fetch(`${cfg.mapp}${a.id}.json`)).json();
    const q = Math.min(2, Math.max(0, niva() | 0)), bitar = q && meta.nivaer?.[q] ? meta.nivaer[q] : meta.delar;
    const bin = new Uint8Array(await (await fetch(`${cfg.mapp}${a.id}${q && meta.nivaer?.[q] ? `.q${q}` : ""}.bin`)).arrayBuffer());
    a.meta = meta;
    a.ljud = new Audio(`${cfg.mapp}${meta.ljud}`); a.ljud.preload = "auto";
    for (const [i, d] of meta.delar.entries()) {
      const b = bitar[i], bm = await decode(bin.subarray(b.off, b.off + b.len));
      bm.forEach((bitmap, j) => {
        const tag = d.rutor?.[j];
        if (aktiv !== a || !tag) { bitmap.close(); return; }
        a.rutor.set(tag.ruta, { bitmap, rect: tag.rect, key: `${a.id}:${tag.ruta}` });
      });
    }
    a.klar = true;
  }
  const slapp = () => { if (!aktiv) return; for (const r of aktiv.rutor.values()) r.bitmap.close(); aktiv.ljud?.pause(); aktiv = null; };

  return {
    klipp: cfg.klipp,
    /** Rundan nr stänger snart: varianten (ur rundans seed) laddas och avkodas. → { id, ljudFore (s), dur (s) } när klar */
    forbered(nr, seed) {
      const id = cfg.nomorebets[seed % cfg.nomorebets.length];
      if (aktiv?.nr === nr && aktiv.id === id) return aktiv;
      slapp();
      aktiv = { id, nr, rutor: new Map(), spelad: false, klar: false, take, fil: cfg.klipp };
      const a = aktiv;
      ladda(a).catch((e) => { console.warn("No more bets laddas inte:", e.message); if (aktiv === a) aktiv = null; });
      return a;
    },
    get aktiv() { return aktiv; },
    /** Lappen för det som visas (klippets tagning och ruta), eller null. */
    at(tagning, ruta) { return aktiv?.klar && tagning === aktiv.take ? aktiv.rutor.get(ruta) ?? null : null; },
    /**
     * Varje bildruta: klippet som visas och dess tid. Rösten startar när klippet når ljudFore (sent högst 0,25 s: då från
     * samma ställe i rösten), en gång. ok: rundans utropsklipp syns (annars ingen röst). → true när rösten startade nu
     */
    styr(fil, tid, ok) {
      const a = aktiv;
      if (!a?.klar || a.spelad || !ok || fil !== a.fil || tid == null) return false;
      const fore = a.meta.ljudFore ?? 0.22;
      if (tid < fore - 0.03) return false;
      a.spelad = true;
      if (tid - fore > 0.25) { console.warn("No more bets: klippet kom för sent, ingen röst"); return false; }
      a.ljud.volume = Math.min(1, volym());
      a.ljud.currentTime = Math.max(0, tid - fore);
      horbar(a.ljud).play().catch((e) => console.warn("No more bets spelas inte:", e.message));
      return true;
    },
    /** Rösten är slut (eller startade aldrig): kastet får börja. */
    klarMedRosten() { const a = aktiv; return !a || !a.spelad || a.ljud.ended || a.ljud.paused; },
    slapp,
  };
}
