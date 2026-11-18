// Personal demo links (John G.'s demo-site spec, 5 Nov, section 05; Kevin via Support 18 Nov): sales makes one link per
// prospect, /d/<slug>. Every field is optional; a link with no fields is the standard demo. The slug resolves here to a
// stored config, because a logo cannot travel in a URL. Stored as JSON beside studio-tables.json (the demo's data dir).
//   company   header pill "Prepared for {Company}"
//   name      start-page kicker "HI {NAME} —"
//   logo      the company's logo (a PNG/JPEG/WebP data URL, like a Table Studio logo): start cards, builder preview, felt
//   lang      the interface language it opens in (they can still change it)
// Opens are counted per slug (spec: "nice to have: log opens ... so sales can see who actually tested the demo").
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";

export const LINK_LANGS = Object.freeze(["en", "sv", "es", "pt"]);
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const LINK_LOGO_MAX = 400000;
const SLUG = /^[a-z0-9-]{3,48}$/;

// Text a prospect will see on the page: one line, no markup characters, trimmed to a length.
const line = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const base = s => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 32).replace(/^-|-$/g, "");

export function createDemoLinks(file, { now = () => new Date() } = {}) {
  let links = {};
  try { links = JSON.parse(readFileSync(file, "utf8")); } catch {}
  const persist = () => { writeFileSync(file + ".tmp", JSON.stringify(links)); renameSync(file + ".tmp", file); };

  /** A new link from the internal tool. Throws with a message a person can act on. */
  function create(input = {}, owner = null) {
    const company = line(input.company, 40), name = line(input.name, 24);
    const lang = LINK_LANGS.includes(input.lang) ? input.lang : "en";
    let logo = null;
    if (input.logo != null && input.logo !== "") {
      if (typeof input.logo !== "string" || input.logo.length > LINK_LOGO_MAX || !LOGO.test(input.logo)) throw new Error("Logo must be a PNG, JPEG or WebP image under 300 KB");
      logo = input.logo;
    }
    // A readable slug from the company (or "demo"), with a random tail so links cannot be guessed from a name.
    let slug;
    do slug = `${base(company) || "demo"}-${randomBytes(3).toString("hex")}`; while (links[slug]);
    links[slug] = { slug, company, name, lang, logo, created: now().toISOString(), opens: 0, lastOpen: null, ...(owner ? { owner } : {}) };
    persist();
    return links[slug];
  }
  const get = slug => (typeof slug === "string" && SLUG.test(slug) && Object.hasOwn(links, slug) ? links[slug] : null);
  /** What the page may show: never the owner. */
  const pub = l => (l ? { slug: l.slug, company: l.company, name: l.name, lang: l.lang, logo: l.logo } : null);
  function opened(slug) { const l = get(slug); if (!l) return; l.opens++; l.lastOpen = now().toISOString(); try { persist(); } catch {} }
  const ownedBy = owner => Object.values(links).filter(l => owner && l.owner === owner).sort((a, b) => b.created.localeCompare(a.created));
  function remove(slug, owner) { const l = get(slug); if (!l || l.owner !== owner) return false; delete links[slug]; persist(); return true; }
  return { create, get, pub, opened, ownedBy, remove };
}
