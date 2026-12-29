import "server-only"
import os from "os"
import path from "path"
import { randomBytes } from "crypto"
import { access, mkdir, readdir, readFile, unlink, writeFile } from "fs/promises"
import { type Appearance, type AssetInfo, ASSET_ID, DEFAULT_APPEARANCE, FAVICON_COLORS } from "@/lib/settings/appearance"
import { HttpError } from "./http"

export const FONT_MAX_BYTES = 5 * 1024 * 1024
export const ICON_MAX_BYTES = 512 * 1024

const TYPES: Record<string, string> = { woff2: "font/woff2", ttf: "font/ttf", png: "image/png", svg: "image/svg+xml" }

const assetsDir = () => process.env.HUNK_ASSETS_DIR || path.join(os.homedir(), ".hunk", "assets")

function assetPath(id: string): string {
  if (!ASSET_ID.test(id)) throw new HttpError(400, "Invalid asset id")
  return path.join(assetsDir(), id)
}

function sniff(data: Buffer): string | null {
  const head = data.subarray(0, 8).toString("latin1")
  if (head.startsWith("wOF2")) return "woff2"
  if (head.startsWith("\x00\x01\x00\x00") || head.startsWith("true")) return "ttf"
  if (head === "\x89PNG\r\n\x1a\n") return "png"
  const text = data.toString("utf-8").replace(/^\uFEFF/, "").trimStart()
  return /^<(\?xml|!--|!DOCTYPE svg|svg)/i.test(text) && /<svg[\s>]/i.test(text) ? "svg" : null
}

export async function saveAsset(kind: string, name: string, data: Buffer): Promise<AssetInfo> {
  if (kind !== "font" && kind !== "icon") throw new HttpError(400, "Unknown asset kind")
  const max = kind === "font" ? FONT_MAX_BYTES : ICON_MAX_BYTES
  if (data.length > max) throw new HttpError(413, `File is larger than ${max / 1024} KB`)
  const ext = sniff(data)
  const allowed = kind === "font" ? ["woff2", "ttf"] : ["png", "svg"]
  if (!ext || !allowed.includes(ext)) throw new HttpError(400, `Expected a ${allowed.join(" or ")} file`)
  const id = `${kind}-${randomBytes(8).toString("hex")}-${ext}`
  const label = name.replace(/\p{Cc}/gu, "").slice(0, 80) || id
  await mkdir(assetsDir(), { recursive: true })
  await writeFile(assetPath(id), data)
  await writeFile(`${assetPath(id)}.name`, label)
  return { id, name: label }
}

export async function listAssets(): Promise<AssetInfo[]> {
  const files = await readdir(assetsDir()).catch(() => [])
  return Promise.all(
    files.filter(f => ASSET_ID.test(f)).map(async id => ({ id, name: await readFile(`${assetPath(id)}.name`, "utf-8").catch(() => id) })),
  )
}

export async function removeAsset(id: string): Promise<void> {
  const file = assetPath(id)
  await unlink(file).catch(() => {})
  await unlink(`${file}.name`).catch(() => {})
}

const exists = (id: string) => access(assetPath(id)).then(() => true, () => false)

function variantSvg(color: string): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="512" height="512"><g transform="translate(-23.3 -27.14) scale(1.182)" fill="${color}"><rect x="40" y="24" width="56" height="176" rx="3"/><rect x="160" y="56" width="56" height="176" rx="3"/><rect x="96" y="104" width="64" height="40" rx="3"/></g></svg>`,
  )
}

export async function readAsset(id: string): Promise<{ data: Buffer; type: string }> {
  const color = Object.entries(FAVICON_COLORS).find(([name]) => id === `variant-${name}`)?.[1]
  if (color) return { data: variantSvg(color), type: TYPES.svg }
  const data = await readFile(assetPath(id)).catch(() => {
    throw new HttpError(404, "Asset not found")
  })
  return { data, type: TYPES[id.slice(id.lastIndexOf("-") + 1)] }
}

export async function resolveAppearance(a: Appearance): Promise<Appearance> {
  const keep = async (id: string, fallback: string) => (!ASSET_ID.test(id) || (await exists(id)) ? id : fallback)
  return {
    ...a,
    uiFont: await keep(a.uiFont, DEFAULT_APPEARANCE.uiFont),
    codeFont: await keep(a.codeFont, DEFAULT_APPEARANCE.codeFont),
    favicon: await keep(a.favicon, DEFAULT_APPEARANCE.favicon),
  }
}

export async function customIcon(favicon: string): Promise<{ url: string; type: string; sizes: string } | null> {
  if (favicon === "default") return null
  const { data, type } = await readAsset(favicon)
  const sizes = type === TYPES.png && data.length >= 24 ? `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}` : "any"
  return { url: `/api/appearance/asset/${favicon}`, type, sizes }
}
