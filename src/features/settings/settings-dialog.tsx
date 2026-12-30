import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { ConfirmRequest } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { NotificationToggle } from "@/features/notifications/notification-settings"
import { api } from "@/lib/api-client"
import type { AgentInfo } from "@/lib/acp/types"
import { clampInt, SHELL_LINES_MAX, SHELL_TIMEOUT_MAX } from "@/lib/settings/types"
import { AppearanceSettings } from "./appearance-settings"
import { Row, Section, Segmented, Switch } from "./controls"
import { KeyboardSettings } from "./keyboard-settings"
import type { SettingsState } from "./use-settings"

// Same wording as the per-session toggle in the agent panel.
export const AUTO_MODE_WARNING = "The agent will run commands and edit files without asking."

// `envValue` = set by an env var: shown read-only.
function NumberField({ id, value, max, envValue, onCommit }: {
  id: string
  value: number
  max: number
  envValue?: number
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const next = clampInt(draft, value, max)
    setDraft(null)
    if (next !== value) onCommit(next)
  }
  if (envValue !== undefined) {
    return (
      <div className="flex items-center gap-2">
        <Input id={id} className="h-8 w-24 text-right" value={envValue} disabled readOnly />
        <span className="text-[10px] text-muted-foreground">set by env</span>
      </div>
    )
  }
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={1}
      max={max}
      className="h-8 w-24 text-right"
      value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === "Enter") commit()
        if (e.key === "Escape" && draft !== null) {
          e.stopPropagation()
          setDraft(null)
        }
      }}
    />
  )
}

function IgnoreEditor({ value, defaults, onSave }: { value: string[] | null; defaults: string[]; onSave: (value: string[] | null) => void }) {
  const current = (value ?? defaults).join("\n")
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    if (draft === null) return
    setDraft(null)
    if (draft === current) return
    const list = draft.split("\n").map(l => l.trim()).filter(Boolean)
    onSave(list.length > 0 ? list : null)
  }
  return (
    <div className="py-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor="settings-ignore" className="text-sm font-medium">Ignore patterns</label>
        {value !== null && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onSave(null)}>Reset to defaults</Button>
        )}
      </div>
      <textarea
        id="settings-ignore"
        rows={7}
        spellCheck={false}
        value={draft ?? current}
        onChange={e => setDraft(e.target.value)}
        onBlur={save}
        className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      />
      <p className="mt-1 text-xs text-muted-foreground">
        One per line, for All Files and Quick Open. <code>name</code> = any path segment, <code>*.ext</code> suffix, <code>name*</code> prefix, <code>a/b</code> path prefix. Per-project patterns from projects.json are added on top.
        {value === null && " Showing the defaults."}
      </p>
    </div>
  )
}

const TABS = [["general", "General"], ["git", "Git"], ["appearance", "Appearance"], ["agent", "Agent"], ["keyboard", "Keyboard"], ["notifications", "Notifications"]] as const

export function SettingsDialog({ open, onOpenChange, state, confirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: SettingsState
  confirm: (request: ConfirmRequest) => Promise<boolean>
}) {
  const { settings, env, ignoreDefaults, update } = state
  const [agents, setAgents] = useState<AgentInfo[]>([])

  useEffect(() => {
    if (!open || agents.length > 0) return
    api.acp.agents().then(setAgents, () => {})
  }, [open, agents.length])

  const setAutoApprove = async (enabled: boolean) => {
    if (enabled && !(await confirm({
      title: "Start new sessions in auto mode?",
      description: `${AUTO_MODE_WARNING} This applies to every new or resumed session, on every device. You can still turn it off per session.`,
      confirmLabel: "Turn on",
      destructive: true,
    }))) return
    void update({ agent: { autoApproveDefault: enabled } })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-dvh max-w-none flex-col gap-0 overflow-hidden p-0 sm:h-[85vh] sm:max-h-[40rem] sm:max-w-3xl">
        <DialogHeader className="border-b border-border px-4 py-3 text-left sm:px-6">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Saved on the server and shared by every device.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="general" orientation="vertical" className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <TabsList aria-label="Settings sections" className="h-auto shrink-0 justify-start overflow-x-auto rounded-none border-b border-border bg-transparent p-2 sm:w-44 sm:flex-col sm:items-stretch sm:border-b-0 sm:border-r">
            {TABS.map(([value, label]) => (
              <TabsTrigger key={value} value={value} className="shrink-0 focus-visible:ring-1 focus-visible:ring-ring data-[state=active]:bg-accent data-[state=active]:shadow-none sm:justify-start">{label}</TabsTrigger>
            ))}
          </TabsList>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <TabsContent value="general" className="mt-0">
            <Section title="Viewer">
              <Row label="Render Markdown" hint="Markdown files open rendered." htmlFor="settings-md">
                <Switch id="settings-md" checked={settings.viewer.renderMarkdown} onChange={v => void update({ viewer: { renderMarkdown: v } })} />
              </Row>
            </Section>

            <Section title="Files">
              <IgnoreEditor value={settings.files.ignore} defaults={ignoreDefaults} onSave={v => void update({ files: { ignore: v } })} />
            </Section>
            </TabsContent>
            <TabsContent value="git" className="mt-0">
            <Section title="Diff">
              <p className="pt-2 text-xs text-muted-foreground">Defaults for newly opened tabs.</p>
              <Row label="Default diff view">
                <Segmented
                  label="Default diff view"
                  value={settings.viewer.defaultDiffView}
                  options={[{ value: "split", label: "Split" }, { value: "unified", label: "Unified" }]}
                  onChange={v => void update({ viewer: { defaultDiffView: v } })}
                />
              </Row>
              <Row label="Diff display" hint="Full file and Gutter show every line.">
                <Segmented
                  label="Diff display"
                  value={settings.viewer.diffMode}
                  options={[{ value: "compact", label: "Compact" }, { value: "full", label: "Full file" }, { value: "gutter", label: "Gutter" }]}
                  onChange={v => void update({ viewer: { diffMode: v } })}
                />
              </Row>
              <Row label="Syntax highlighting" htmlFor="settings-syntax">
                <Switch id="settings-syntax" checked={settings.viewer.syntaxHighlight} onChange={v => void update({ viewer: { syntaxHighlight: v } })} />
              </Row>
              <Row label="Ignore whitespace" htmlFor="settings-whitespace">
                <Switch id="settings-whitespace" checked={settings.viewer.ignoreWhitespace} onChange={v => void update({ viewer: { ignoreWhitespace: v } })} />
              </Row>
              <Row label="Word diff" hint="Highlight changed words." htmlFor="settings-words">
                <Switch id="settings-words" checked={settings.viewer.wordDiff} onChange={v => void update({ viewer: { wordDiff: v } })} />
              </Row>
            </Section>

            <Section title="Git">
              <Row label="Confirm before push" htmlFor="settings-push">
                <Switch id="settings-push" checked={settings.git.confirmPush} onChange={v => void update({ git: { confirmPush: v } })} />
              </Row>
            </Section>
            </TabsContent>
            <TabsContent value="appearance" className="mt-0">
            <AppearanceSettings settings={settings} update={update} />
            </TabsContent>
            <TabsContent value="agent" className="mt-0">
            <Section title="Agent">
              <Row label="Auto mode for new sessions" hint="Sessions start without permission prompts. Questions are still asked." htmlFor="settings-auto">
                <Switch id="settings-auto" checked={settings.agent.autoApproveDefault} onChange={v => void setAutoApprove(v)} />
              </Row>
              <Row label="Default agent" hint="Used when this browser has no last-used agent." htmlFor="settings-agent">
                <select
                  id="settings-agent"
                  value={settings.agent.defaultAgent}
                  onChange={e => void update({ agent: { defaultAgent: e.target.value } })}
                  className="h-8 max-w-44 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="">First configured</option>
                  {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  {settings.agent.defaultAgent && !agents.some(a => a.id === settings.agent.defaultAgent) && (
                    <option value={settings.agent.defaultAgent}>{settings.agent.defaultAgent} (not configured)</option>
                  )}
                </select>
              </Row>
              <Row label="Shell output lines" hint={`Lines kept from a ! command (max ${SHELL_LINES_MAX}).`} htmlFor="settings-lines">
                <NumberField
                  id="settings-lines"
                  value={settings.agent.shellMaxLines}
                  max={SHELL_LINES_MAX}
                  envValue={env.shellMaxLines}
                  onCommit={v => void update({ agent: { shellMaxLines: v } })}
                />
              </Row>
              <Row label="Shell timeout" hint="Seconds before a ! command is stopped." htmlFor="settings-timeout">
                <NumberField
                  id="settings-timeout"
                  value={settings.agent.shellTimeout}
                  max={SHELL_TIMEOUT_MAX}
                  envValue={env.shellTimeout}
                  onCommit={v => void update({ agent: { shellTimeout: v } })}
                />
              </Row>
            </Section>
            </TabsContent>
            <TabsContent value="keyboard" className="mt-0">
            <KeyboardSettings keyboard={settings.keyboard} update={update} />
            </TabsContent>
            <TabsContent value="notifications" className="mt-0">
            <Section title="Notifications">
              <NotificationToggle />
              {([["done", "Task finished"], ["waiting", "Waiting for you"], ["error", "Errors"], ["sound", "Sound"]] as const).map(([key, label]) => (
                <Row key={key} label={label} htmlFor={`settings-notify-${key}`}>
                  <Switch id={`settings-notify-${key}`} checked={settings.notifications[key]} onChange={v => void update({ notifications: { [key]: v } })} />
                </Row>
              ))}
            </Section>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
