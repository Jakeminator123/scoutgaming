import { ArrowRight } from "lucide-react"

// Shared by the still SSR/mobile landing and the enhanced desktop card. The picture is a real dealer at the
// standard table, composed from her filmed rest take, so the card shows the product and not a drawing of it.
export function CasinoCardFace() {
  return (
    <div className="scout-dark-surface relative flex h-full min-h-[480px] flex-col justify-end overflow-hidden bg-[#102b25] text-off">
      <img src="/images/hero-dealer.webp" alt="Dealern Vera vid ett blackjackbord" width={880} height={1386} decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-top" />
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[36%] bg-gradient-to-t from-ink via-ink/80 to-transparent" />
      <div className="relative p-7 sm:p-8">
        <p className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">Möt din dealer.</p>
        {/* Outline, so the page keeps one filled primary action ("Spela blackjack"). */}
        <span className="mt-4 inline-flex min-h-11 items-center gap-3 rounded-full border border-lime px-5 py-3 text-sm font-semibold text-lime">
          Öppna lobbyn <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="mt-3 font-mono text-[10px] text-off/60">18+ · Demo utan riktiga pengar</p>
      </div>
    </div>
  )
}
