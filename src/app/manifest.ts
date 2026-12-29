import type { MetadataRoute } from "next"
import { connection } from "next/server"
import { customIcon, resolveAppearance } from "@/server/appearance"
import { loadSettings } from "@/server/settings"

const DEFAULT_ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
  { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
  { src: "/icon-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
]

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  await connection()
  const appearance = await resolveAppearance((await loadSettings()).appearance)
  const icon = await customIcon(appearance.favicon)
  return {
    name: appearance.appName,
    short_name: appearance.appName,
    description: "Git diff viewer for reviewing code changes",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#0F1115",
    scope: "/",
    icons: icon ? [{ src: icon.url, sizes: icon.sizes, type: icon.type }] : DEFAULT_ICONS,
  }
}
