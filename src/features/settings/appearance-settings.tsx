import { type ChangeEvent, type ReactNode, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api-client"
import {
  APP_NAME_MAX, type AssetInfo, BUILTIN_FONTS, CODE_SIZE_MAX, CODE_SIZE_MIN, CORNERS, CURSORS, DEFAULT_APPEARANCE, DENSITIES,
  FAVICON_COLORS, LINE_HEIGHTS, CODE_THEMES, PRESETS, TAB_SIZES, UI_SCALES,
} from "@/lib/settings/appearance"
import type { Settings, SettingsPatch } from "@/lib/settings/types"
import { Row, Section, Segmented, Switch } from "./controls"

const selectCls = "h-8 max-w-44 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"

function Select({ id, value, onChange, children }: { id: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} className={selectCls}>
      {children}
    </select>
  )
}

const title = (s: string) => (s[0].toUpperCase() + s.slice(1)).replace("-", " ")

const options = <T extends string | number>(values: readonly T[], label: (v: T) => string = v => title(String(v))) =>
  values.map(v => ({ value: String(v), label: label(v) }))

function Draft({ id, type, value, className, onCommit, ...props }: {
  id: string
  type: "text" | "color" | "number"
  value: string
  className: string
  onCommit: (value: string) => void
  min?: number
  max?: number
  maxLength?: number
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    setDraft(null)
    if (draft !== null && draft !== value) onCommit(draft)
  }
  return (
    <Input
      {...props}
      id={id}
      type={type}
      className={className}
      value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === "Enter") commit()
      }}
    />
  )
}

export function AppearanceSettings({ settings, update }: { settings: Settings; update: (patch: SettingsPatch) => unknown }) {
  const a = settings.appearance
  const [assets, setAssets] = useState<AssetInfo[]>([])
  const [error, setError] = useState("")
  const set = (patch: Partial<Settings["appearance"]>) => void update({ appearance: patch })
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e))

  useEffect(() => {
    api.assets.list().then(setAssets, fail)
  }, [])

  const upload = async (kind: "font" | "icon", key: "uiFont" | "codeFont" | "favicon", e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    setError("")
    try {
      const asset = await api.assets.upload(kind, file)
      setAssets(list => [...list, asset])
      set({ [key]: asset.id })
    } catch (err) {
      fail(err)
    }
  }

  const remove = async (key: "uiFont" | "codeFont" | "favicon", id: string) => {
    setError("")
    try {
      await api.assets.remove(id)
      setAssets(list => list.filter(x => x.id !== id))
      set({ [key]: DEFAULT_APPEARANCE[key] })
    } catch (err) {
      fail(err)
    }
  }

  const assetActions = (kind: "font" | "icon", key: "uiFont" | "codeFont" | "favicon") => (
    <>
      <label className="cursor-pointer rounded-md border border-input px-2 py-1 text-xs hover:bg-accent focus-within:ring-2 focus-within:ring-ring">
        Upload
        <input type="file" className="sr-only" accept={kind === "font" ? ".woff2,.ttf" : ".png,.svg"} onChange={e => void upload(kind, key, e)} />
      </label>
      {assets.some(x => x.id === a[key]) && (
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void remove(key, a[key])}>Delete</Button>
      )}
    </>
  )

  const fontRow = (label: string, key: "uiFont" | "codeFont") => (
    <Row label={label} htmlFor={`settings-${key}`}>
      <div className="flex items-center gap-1.5">
        <Select id={`settings-${key}`} value={a[key]} onChange={v => set({ [key]: v })}>
          {Object.entries(BUILTIN_FONTS).map(([id, f]) => <option key={id} value={id}>{f.name}</option>)}
          {assets.filter(x => x.id.startsWith("font-")).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        {assetActions("font", key)}
      </div>
    </Row>
  )

  return (
    <Section title="Appearance">
      <Row label="Theme">
        <Segmented
          label="Theme"
          value={settings.theme}
          options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]}
          onChange={v => void update({ theme: v })}
        />
      </Row>
      <Row label="Preset" htmlFor="settings-preset">
        <Select id="settings-preset" value={a.preset} onChange={v => set({ preset: v as Settings["appearance"]["preset"] })}>
          {PRESETS.map(p => <option key={p} value={p}>{title(p)}</option>)}
        </Select>
      </Row>
      <Row label="Syntax theme" hint="Auto follows the preset." htmlFor="settings-code-theme">
        <Select id="settings-code-theme" value={a.codeTheme} onChange={v => set({ codeTheme: v as Settings["appearance"]["codeTheme"] })}>
          {CODE_THEMES.map(t => <option key={t} value={t}>{title(t)}</option>)}
        </Select>
      </Row>
      <Row label="Accent colour" htmlFor="settings-accent">
        <div className="flex items-center gap-1.5">
          {a.accent && <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => set({ accent: null })}>Clear</Button>}
          <Draft id="settings-accent" type="color" className="h-8 w-14 p-1" value={a.accent ?? "#808080"} onCommit={v => set({ accent: v })} />
        </div>
      </Row>
      <Row label="Density">
        <Segmented label="Density" value={a.density} options={options(DENSITIES)} onChange={v => set({ density: v as Settings["appearance"]["density"] })} />
      </Row>
      <Row label="Corners">
        <Segmented label="Corners" value={a.corners} options={options(CORNERS)} onChange={v => set({ corners: v as Settings["appearance"]["corners"] })} />
      </Row>
      <Row label="Interface size">
        <Segmented label="Interface size" value={String(a.uiScale)} options={options(UI_SCALES, v => `${v}%`)} onChange={v => set({ uiScale: Number(v) as Settings["appearance"]["uiScale"] })} />
      </Row>
      {fontRow("Interface font", "uiFont")}
      {fontRow("Code font", "codeFont")}
      <Row label="Code font size" hint={`${CODE_SIZE_MIN}–${CODE_SIZE_MAX} px`} htmlFor="settings-code-size">
        <Draft
          id="settings-code-size"
          type="number"
          min={CODE_SIZE_MIN}
          max={CODE_SIZE_MAX}
          className="h-8 w-24 text-right"
          value={String(a.codeFontSize)}
          onCommit={v => set({ codeFontSize: Math.min(CODE_SIZE_MAX, Math.max(CODE_SIZE_MIN, Math.round(Number(v)) || a.codeFontSize)) })}
        />
      </Row>
      <Row label="Line height">
        <Segmented label="Line height" value={a.lineHeight} options={options(LINE_HEIGHTS)} onChange={v => set({ lineHeight: v as Settings["appearance"]["lineHeight"] })} />
      </Row>
      <Row label="Tab size">
        <Segmented
          label="Tab size"
          value={String(a.tabSize)}
          options={TAB_SIZES.map(n => ({ value: String(n), label: String(n) }))}
          onChange={v => set({ tabSize: Number(v) as Settings["appearance"]["tabSize"] })}
        />
      </Row>
      <Row label="Wrap long lines in diffs" htmlFor="settings-wrap">
        <Switch id="settings-wrap" checked={a.wrapDiff} onChange={v => set({ wrapDiff: v })} />
      </Row>
      <Row label="Ligatures" htmlFor="settings-ligatures">
        <Switch id="settings-ligatures" checked={a.ligatures} onChange={v => set({ ligatures: v })} />
      </Row>
      <pre aria-label="Code preview" className="code-text my-2 overflow-x-auto rounded-md border border-border bg-muted/30 p-3">
        <span className="hljs-comment">{"// preview"}</span>{"\n"}
        <span className="hljs-keyword">const</span> <span className="hljs-title">add</span>{" = (a, b) => a !== b\n\t"}
        <span className="hljs-keyword">return</span> <span className="hljs-built_in">String</span>(a) + <span className="hljs-string">{'"px"'}</span> + <span className="hljs-number">0</span>
      </pre>
      <Row label="Terminal cursor">
        <Segmented label="Terminal cursor" value={a.terminalCursor} options={options(CURSORS)} onChange={v => set({ terminalCursor: v as Settings["appearance"]["terminalCursor"] })} />
      </Row>
      <Row label="Reduce motion" htmlFor="settings-motion">
        <Switch id="settings-motion" checked={a.reduceMotion} onChange={v => set({ reduceMotion: v })} />
      </Row>
      <Row label="App name" htmlFor="settings-app-name">
        <Draft id="settings-app-name" type="text" maxLength={APP_NAME_MAX} className="h-8 w-44" value={a.appName} onCommit={v => set({ appName: v })} />
      </Row>
      <Row label="Favicon" hint="Applies after a reload." htmlFor="settings-favicon">
        <div className="flex items-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" className="h-6 w-6" src={a.favicon === "default" ? "/favicon.svg" : `/api/appearance/asset/${a.favicon}`} />
          <Select id="settings-favicon" value={a.favicon} onChange={v => set({ favicon: v })}>
            <option value="default">Default</option>
            {Object.keys(FAVICON_COLORS).map(c => <option key={c} value={`variant-${c}`}>{title(c)}</option>)}
            {assets.filter(x => x.id.startsWith("icon-")).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          {assetActions("icon", "favicon")}
        </div>
      </Row>
      {error && <p role="alert" className="py-2 text-xs text-destructive">{error}</p>}
      <div className="py-2.5">
        <Button variant="outline" size="sm" onClick={() => set(DEFAULT_APPEARANCE)}>Reset appearance</Button>
      </div>
    </Section>
  )
}
