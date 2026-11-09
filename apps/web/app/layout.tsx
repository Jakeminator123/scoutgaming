import type React from "react"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import { themeModeBootstrap } from "../../../packages/ui/theme-mode.mjs"
import "./globals.css"

const inter = localFont({
  src: "./fonts/Inter-Variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
})

const cormorant = localFont({
  src: "./fonts/CormorantGaramond-Variable.woff2",
  weight: "400 600",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Times New Roman",
  variable: "--font-cormorant",
})

// Rubriker i Big Shoulders och siffror i JetBrains Mono, samma filer och --sg-next-* som Admin och Studio
// (fonts/README.md); Cormorant är kvar bara för de dekorativa spelkorten.
const display = localFont({
  src: "./fonts/big-shoulders-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: false,
  variable: "--sg-next-display",
})

const mono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  variable: "--sg-next-mono",
})

export const metadata: Metadata = {
  title: "Scoutgaming · Live-dealer blackjack",
  description:
    "Scoutgaming bygger live-dealer blackjack för spelbolag: egna dealers, bord och bakgrunder, serverstyrt spel och demokrediter. Inga riktiga pengar.",
}

export const viewport: Viewport = {
  themeColor: "#0a0b0d",
  colorScheme: "dark",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="sv" className={`${inter.variable} ${cormorant.variable} ${display.variable} ${mono.variable} bg-background dark`} suppressHydrationWarning>
      <head>
        {/* Samma lägesval som Admin, partnerportalen och lobbyn (sg-theme). Mörkt är standard; ett
            vanligt skript i <head> byter till light före första målningen, next/script gör det inte. */}
        <script id="sg-theme" dangerouslySetInnerHTML={{ __html: themeModeBootstrap }} />
      </head>
      <body className="font-sans antialiased">
        {children}
      </body>
    </html>
  )
}
