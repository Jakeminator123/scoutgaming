import type React from "react"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import Script from "next/script"
import { Analytics } from "@vercel/analytics/next"
import { themeModeBootstrap } from "../../studio/lib/theme-mode.mjs"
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

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-geist-mono",
})

export const metadata: Metadata = {
  title: "Scoutgaming · Live-dealer blackjack och roulette",
  description:
    "Scoutgaming bygger live-dealer blackjack och roulette för spelbolag: egna dealers, bord och bakgrunder, serverstyrt spel och demokrediter. Inga riktiga pengar.",
}

export const viewport: Viewport = {
  themeColor: "#0a0b0d",
  colorScheme: "dark light",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="sv" className={`${inter.variable} ${cormorant.variable} ${geistMono.variable} bg-background dark`} suppressHydrationWarning>
      <head>
        {/* Samma lägesval som Admin, partnerportalen och lobbyn (sg-theme). Mörkt är standard; ett
            vanligt skript i <head> byter till light före första målningen, next/script gör det inte. */}
        <script id="sg-theme" dangerouslySetInnerHTML={{ __html: themeModeBootstrap }} />
      </head>
      <body className="font-sans antialiased">
        {children}
        <Analytics />
        <Script src="/studio/assistant-widget.js" strategy="afterInteractive" />
      </body>
    </html>
  )
}
