"use client"

import { createContext, useContext, useMemo, useState, type ReactNode } from "react"

export type SiteMode = "casino" | "fantasy" | "live"

interface SiteModeValue {
  /** What the page shows right now: a hovered nav item, otherwise the casino. */
  mode: SiteMode
  hover: SiteMode | null
  fantasy: boolean
  setHover: (mode: SiteMode | null) => void
}

const SiteModeContext = createContext<SiteModeValue>({
  mode: "casino",
  hover: null,
  fantasy: false,
  setHover: () => {},
})

export function FantasyModeProvider({ children }: { children: ReactNode }) {
  const [hover, setHover] = useState<SiteMode | null>(null)
  const mode: SiteMode = hover ?? "casino"

  const value = useMemo<SiteModeValue>(
    () => ({ mode, hover, fantasy: mode === "fantasy", setHover }),
    [mode, hover],
  )

  return (
    <SiteModeContext.Provider value={value}>
      <div data-mode={mode} className="contents">
        {children}
      </div>
    </SiteModeContext.Provider>
  )
}

export function useFantasyMode() {
  return useContext(SiteModeContext)
}
