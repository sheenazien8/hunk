export const PRESETS = ["default", "github", "nord", "dracula", "gruvbox", "catppuccin", "solarized", "tokyo-night"] as const
export type Preset = (typeof PRESETS)[number]

export const CODE_THEMES = ["auto", "github", "one", "gruvbox", "tokyo-night", "catppuccin", "dracula", "nord", "solarized"] as const
export type CodeTheme = (typeof CODE_THEMES)[number]

export const DENSITIES = ["compact", "normal", "comfortable"] as const
export const CORNERS = ["square", "normal", "round"] as const
export const UI_SCALES = [90, 100, 110, 125] as const
export const LINE_HEIGHTS = ["tight", "normal", "relaxed"] as const
export const CURSORS = ["block", "bar", "underline"] as const

const SPACING = { compact: "0.2rem", normal: null, comfortable: "0.28rem" }
const RADII = { square: ["0", "0", "0", "0"], normal: null, round: ["0.5rem", "0.75rem", "1rem", "1.25rem"] }
const LINE_RATIOS = { tight: 1.4, normal: 5 / 3, relaxed: 2 }

export const TAB_SIZES = [2, 4, 8] as const
export const CODE_SIZE_MIN = 10
export const CODE_SIZE_MAX = 24
export const APP_NAME_MAX = 40
export const DEFAULT_APP_NAME = "Hunk"

export const BUILTIN_FONTS = {
  geist: { name: "Geist", stack: "var(--font-geist-sans)" },
  system: { name: "System UI", stack: "system-ui, sans-serif" },
  jetbrains: { name: "JetBrainsMono Nerd", stack: '"JetBrainsMono Nerd Font Mono", monospace' },
  "geist-mono": { name: "Geist Mono", stack: "var(--font-geist-mono)" },
  "system-mono": { name: "System mono", stack: "ui-monospace, SFMono-Regular, Menlo, monospace" },
} as const

export const FAVICON_COLORS = {
  blue: "#2563eb",
  green: "#16a34a",
  orange: "#ea580c",
  red: "#dc2626",
  purple: "#9333ea",
} as const

export const ASSET_ID = /^(font|icon)-[0-9a-f]{16}-(woff2|ttf|png|svg)$/
const FONT_ID = /^font-[0-9a-f]{16}-(woff2|ttf)$/
const ICON_ID = /^icon-[0-9a-f]{16}-(png|svg)$/

export interface AssetInfo {
  id: string
  name: string
}

export interface Appearance {
  preset: Preset
  codeTheme: CodeTheme
  accent: string | null
  uiFont: string
  codeFont: string
  codeFontSize: number
  tabSize: (typeof TAB_SIZES)[number]
  wrapDiff: boolean
  ligatures: boolean
  appName: string
  favicon: string
  density: (typeof DENSITIES)[number]
  corners: (typeof CORNERS)[number]
  uiScale: (typeof UI_SCALES)[number]
  lineHeight: (typeof LINE_HEIGHTS)[number]
  terminalCursor: (typeof CURSORS)[number]
  reduceMotion: boolean
}

export const DEFAULT_APPEARANCE: Appearance = {
  preset: "default",
  codeTheme: "auto",
  accent: null,
  uiFont: "geist",
  codeFont: "geist-mono",
  codeFontSize: 12,
  tabSize: 2,
  wrapDiff: false,
  ligatures: true,
  appName: DEFAULT_APP_NAME,
  favicon: "default",
  density: "normal",
  corners: "normal",
  uiScale: 100,
  lineHeight: "normal",
  terminalCursor: "block",
  reduceMotion: false,
}

const isBuiltinFont = (id: string): id is keyof typeof BUILTIN_FONTS => Object.hasOwn(BUILTIN_FONTS, id)

const font = (v: unknown, fallback: string) => (typeof v === "string" && (isBuiltinFont(v) || FONT_ID.test(v)) ? v : fallback)

function favicon(v: unknown): string {
  if (typeof v !== "string") return "default"
  const variant = v.startsWith("variant-") && Object.hasOwn(FAVICON_COLORS, v.slice("variant-".length))
  return variant || ICON_ID.test(v) ? v : "default"
}

const pick = <T,>(v: unknown, values: readonly T[], fallback: T): T => (values.includes(v as T) ? (v as T) : fallback)

export function parseAppearance(raw: unknown): Appearance {
  const d = DEFAULT_APPEARANCE
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const size = a.codeFontSize
  const name = typeof a.appName === "string" ? a.appName.replace(/\p{Cc}/gu, "").trim().slice(0, APP_NAME_MAX) : ""
  return {
    preset: PRESETS.includes(a.preset as Preset) ? (a.preset as Preset) : d.preset,
    codeTheme: pick(a.codeTheme, CODE_THEMES, d.codeTheme),
    accent: typeof a.accent === "string" && /^#[0-9a-f]{6}$/i.test(a.accent) ? a.accent.toLowerCase() : null,
    uiFont: font(a.uiFont, d.uiFont),
    codeFont: font(a.codeFont, d.codeFont),
    codeFontSize: typeof size === "number" && Number.isInteger(size) && size >= CODE_SIZE_MIN && size <= CODE_SIZE_MAX ? size : d.codeFontSize,
    tabSize: TAB_SIZES.includes(a.tabSize as 2) ? (a.tabSize as Appearance["tabSize"]) : d.tabSize,
    wrapDiff: typeof a.wrapDiff === "boolean" ? a.wrapDiff : d.wrapDiff,
    ligatures: typeof a.ligatures === "boolean" ? a.ligatures : d.ligatures,
    appName: name || d.appName,
    favicon: favicon(a.favicon),
    density: pick(a.density, DENSITIES, d.density),
    corners: pick(a.corners, CORNERS, d.corners),
    uiScale: pick(a.uiScale, UI_SCALES, d.uiScale),
    lineHeight: pick(a.lineHeight, LINE_HEIGHTS, d.lineHeight),
    terminalCursor: pick(a.terminalCursor, CURSORS, d.terminalCursor),
    reduceMotion: typeof a.reduceMotion === "boolean" ? a.reduceMotion : d.reduceMotion,
  }
}

export function resolveCodeTheme({ codeTheme, preset }: Appearance): Exclude<CodeTheme, "auto"> {
  if (codeTheme !== "auto") return codeTheme
  return preset === "default" ? "github" : preset
}

export function contrastColor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff"
}

const fontStack = (id: string) => (isBuiltinFont(id) ? BUILTIN_FONTS[id].stack : `"hunk-${id}", monospace`)

export function appearanceVars(a: Appearance): Record<string, string> {
  const spacing = SPACING[a.density]
  const radii = RADII[a.corners]
  return {
    ...(spacing && { "--spacing": spacing }),
    ...(radii && { "--radius-sm": radii[0], "--radius-md": radii[1], "--radius-lg": radii[2], "--radius-xl": radii[3] }),
    "--ui-scale": `${a.uiScale}%`,
    "--term-cursor": a.terminalCursor,
    "--code-size": `${a.codeFontSize}px`,
    "--code-line": `${Math.round(a.codeFontSize * LINE_RATIOS[a.lineHeight])}px`,
    "--code-tab": String(a.tabSize),
    "--code-ligatures": a.ligatures ? "normal" : "none",
    "--diff-wrap": a.wrapDiff ? "pre-wrap" : "pre",
    ...(a.uiFont !== DEFAULT_APPEARANCE.uiFont && { "--ui-font": fontStack(a.uiFont) }),
    ...(a.codeFont !== DEFAULT_APPEARANCE.codeFont && { "--code-font": fontStack(a.codeFont) }),
    ...(a.accent && { "--primary": a.accent, "--ring": a.accent, "--primary-foreground": contrastColor(a.accent) }),
  }
}

export function fontFaceCss(a: Appearance): string {
  return [...new Set([a.uiFont, a.codeFont])]
    .filter(id => FONT_ID.test(id))
    .map(id => `@font-face{font-family:"hunk-${id}";src:url("/api/appearance/asset/${id}");font-display:swap}`)
    .join("")
}
