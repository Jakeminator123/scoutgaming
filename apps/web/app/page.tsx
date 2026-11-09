import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FantasyModeProvider } from "@/components/landing/fantasy-mode"
import { SiteNav } from "@/components/landing/site-nav"

import { LandingExperience, LandingEffects, LandingHero } from "@/components/landing/landing-experience"

export default function Home() {
  return (
    <FantasyModeProvider>
      <LandingExperience>
        <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-background via-card to-secondary text-off">
          <LandingEffects />

          <SiteNav />

          <main className="relative z-10 flex flex-col items-center gap-12 px-6 pt-8 pb-32 md:px-16 lg:flex-row lg:items-center lg:justify-between lg:pt-12">
            <div className="max-w-2xl">
              <p className="mb-5 font-mono text-xs tracking-[0.25em] text-lime uppercase">
                {"// Live-dealer blackjack för spelbolag"}
              </p>
              <h1 className="mb-6 text-[clamp(2.25rem,9vw,3rem)] leading-[1.02] font-semibold tracking-normal text-off md:text-6xl lg:text-7xl">
                {/* Only what the lobby offers: the page has no signal for a published roulette spelbord. */}
                Live blackjack
                <br />
                <span className="text-lime">med din egen dealer.</span>
              </h1>
              <p className="mb-10 max-w-xl text-base leading-relaxed text-off/75 md:text-lg">
                Sätt dig vid ett bord och spela mot en dealer som delar korten och svarar i chatten. Spelbolag väljer och publicerar
                egna dealers, bord och miljöer. Du spelar med demokrediter, inga riktiga pengar.
              </p>

              {/* One primary action; creating a dealer is a secondary outline link. */}
              <div className="flex flex-wrap items-center gap-4">
                <Button
                  asChild
                  size="lg"
                  className="min-h-11 rounded-full bg-lime px-8 text-sm font-semibold tracking-wide text-ink uppercase transition-all duration-300 hover:bg-lime2 hover:shadow-[0_0_20px_var(--scout-lime),0_0_40px_var(--scout-lime2)]"
                >
                  <a href="/lobby">
                    Spela blackjack <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="min-h-11 rounded-full border border-off/40 bg-transparent px-6 text-sm font-medium text-off transition-colors duration-300 hover:border-lime hover:bg-transparent hover:text-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
                >
                  <a href="/snabb">Skapa din egen dealer</a>
                </Button>
              </div>
            </div>

            <LandingHero />
          </main>

          <p className="absolute right-6 bottom-8 left-6 z-10 font-mono text-[10px] tracking-[0.2em] text-muted-foreground uppercase md:right-16 md:bottom-12 md:left-auto">
            {"// 18+ · Demo utan riktiga pengar · © Scout Gaming Group"}
          </p>
        </div>
      </LandingExperience>
    </FantasyModeProvider>
  )
}
