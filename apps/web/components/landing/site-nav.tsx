"use client"

import Link from "next/link"
import { ArrowRight, ArrowUpRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFantasyMode, type SiteMode } from "./fantasy-mode"
import { LandingLogo } from "./landing-experience"

// Plain text links. "Spela" below is an outline shortcut; the page's one filled primary is in the hero (R1).
const PRIMARY: { label: string; href: string; mode: SiteMode; external?: boolean }[] = [
  { label: "Scout Gaming", href: "https://scoutgaminggroup.com/", mode: "fantasy", external: true },
  { label: "Blackjack", href: "/lobby", mode: "live" },
]

const glow = "transition-all duration-300 hover:text-lime hover:drop-shadow-[0_0_8px_var(--scout-lime)]"

export function SiteNav() {
  const { mode, setHover } = useFantasyMode()

  return (
    <header className="relative z-10 px-6 py-6 md:px-16 md:py-8">
      <nav aria-label="Huvudmeny" className="flex flex-wrap items-center justify-between gap-3 lg:flex-nowrap lg:gap-6">
        <LandingLogo />

        <div className="hidden items-center gap-8 lg:flex lg:gap-10">
          <ul className="flex items-center gap-8 lg:gap-10">
            {PRIMARY.map((item) => (
              <li key={item.label} className="relative">
                <a
                  href={item.href}
                  {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-1 text-base font-bold tracking-[0.15em] text-off uppercase ${glow} ${
                    mode === item.mode ? "text-lime drop-shadow-[0_0_8px_var(--scout-lime)]" : ""
                  }`}
                  onPointerEnter={() => setHover(item.mode)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(item.mode)}
                  onBlur={() => setHover(null)}
                >
                  {item.label}
                  {item.external && <>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only"> (annan webbplats, öppnas i en ny flik)</span>
                  </>}
                </a>
              </li>
            ))}
            <li><a href="/snabb" className={`text-base font-bold tracking-[0.15em] text-off uppercase ${glow}`}>Skapa dealer</a></li>
            <li><Link href="/about" className={`text-base font-bold tracking-[0.15em] text-off uppercase ${glow}`}>Om oss</Link></li>
          </ul>

        </div>

        <Button
          asChild
          size="sm"
          variant="outline"
          className="min-h-11 shrink-0 rounded-md border border-lime bg-transparent px-4 font-semibold text-lime transition-all duration-300 hover:bg-off/10 hover:text-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
        >
          <a href="/lobby">
            Spela <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </Button>
      </nav>
      <div className="mt-4 flex justify-end gap-6 lg:hidden">
        <a href="/snabb" className="inline-flex min-h-11 items-center text-sm text-off/80 hover:text-lime">Skapa dealer</a>
        <Link href="/about" className="inline-flex min-h-11 items-center text-sm text-off/80 hover:text-lime">Om oss</Link>
      </div>
    </header>
  )
}
