import { ArrowRight } from "lucide-react"

// Shared by the still SSR/mobile landing and the enhanced desktop card.
export function CasinoCardFace() {
  return (
    <div className="scout-dark-surface relative flex h-full min-h-[480px] flex-col justify-between overflow-hidden bg-[#102b25] p-7 text-off sm:p-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-4 rounded-[1.4rem] border border-lime/20" />
      <div className="relative">
        <p className="font-mono text-[10px] tracking-[0.25em] text-lime uppercase">Scoutgaming · Live casino</p>
        <p className="mt-3 text-sm text-off/70">Live blackjack</p>
      </div>

      <div aria-hidden="true" className="relative mx-auto my-10 h-48 w-full max-w-64">
        <div className="absolute inset-x-0 top-8 h-36 rounded-[50%] border border-lime/30 bg-[#163d31] shadow-[0_20px_50px_#0005]" />
        <div className="absolute top-2 left-[22%] h-32 w-24 -rotate-12 rounded-lg bg-[#f5f2e8] p-3 font-serif text-3xl text-[#12251f] shadow-xl">A<span className="block text-4xl">♠</span></div>
        <div className="absolute top-5 left-[45%] h-32 w-24 rotate-12 rounded-lg bg-[#f5f2e8] p-3 font-serif text-3xl text-[#a83939] shadow-xl">K<span className="block text-4xl">♥</span></div>
        <div className="absolute right-3 bottom-0 flex h-14 w-14 items-center justify-center rounded-full border-[6px] border-dashed border-[#102b25] bg-lime font-mono text-xs font-bold text-ink shadow-lg">SG</div>
      </div>

      <div className="relative">
        <p className="text-4xl leading-tight font-semibold tracking-tight">Hitta ditt spelbord.</p>
        <p className="mt-3 max-w-64 text-sm leading-relaxed text-off/75">Välj bolag, hitta ett spelbord och möt din dealer.</p>
        {/* Outline, so the page keeps one filled primary action ("Välj bolag"). */}
        <span className="mt-6 inline-flex min-h-11 items-center gap-3 rounded-full border border-lime px-5 py-3 text-sm font-semibold text-lime">
          Öppna lobbyn <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="mt-4 font-mono text-[10px] text-off/60">18+ · Demo utan riktiga pengar</p>
      </div>
    </div>
  )
}
