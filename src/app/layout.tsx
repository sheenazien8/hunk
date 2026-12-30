import type { Metadata } from "next"
import { connection } from "next/server"
import { Geist, Geist_Mono } from "next/font/google"
import "./globals.css"
import { appearanceVars, fontFaceCss, resolveCodeTheme } from "@/lib/settings/appearance"
import { customIcon, resolveAppearance } from "@/server/appearance"
import { loadSettings } from "@/server/settings"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

async function loadAppearance() {
  await connection()
  return resolveAppearance((await loadSettings()).appearance)
}

export async function generateMetadata(): Promise<Metadata> {
  const { appName, favicon } = await loadAppearance()
  const icon = await customIcon(favicon)
  return {
    title: appName,
    description: "Git diff viewer for reviewing code changes",
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: appName,
    },
    icons: {
      apple: icon?.type === "image/png" ? icon.url : "/apple-touch-icon.png",
      icon: icon
        ? [{ url: icon.url, type: icon.type }]
        : [
            { url: "/favicon.svg", type: "image/svg+xml" },
            { url: "/favicon.ico", sizes: "48x48" },
            { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
            { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
            { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
            { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
          ],
    },
  }
}

const themeScript = `
;(function () {
  try {
    // One-time move of pre-rebrand "git-review-*" keys (theme, tabs, sidebar, agent).
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var key = localStorage.key(i)
      if (!key || key.indexOf("git-review-") !== 0) continue
      var next = "hunk-" + key.slice("git-review-".length)
      if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key))
      localStorage.removeItem(key)
    }
    var stored = localStorage.getItem("hunk-dark")
    var dark = stored !== null ? stored === "true" : window.matchMedia("(prefers-color-scheme: dark)").matches
    if (dark) document.documentElement.classList.add("dark")
  } catch (e) {}
})()
`

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const appearance = await loadAppearance()
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} data-theme={appearance.preset} data-code-theme={resolveCodeTheme(appearance)} data-reduce-motion={appearance.reduceMotion ? "" : undefined} style={appearanceVars(appearance)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <style id="hunk-fonts">{fontFaceCss(appearance)}</style>
      </head>
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  )
}
