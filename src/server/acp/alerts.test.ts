import { describe, expect, it } from "vitest"
import { onAlert, type SessionAlert } from "./alerts"
import { AgentSession } from "./session"

const options = [{ optionId: "yes", name: "Allow", kind: "allow_once" as const }]

function record() {
  const alerts: SessionAlert[] = []
  const stop = onAlert(a => alerts.push(a))
  return { alerts, stop }
}

describe("session alerts", () => {
  it("alerts on finished turns and errors, not on cancel", () => {
    const { alerts, stop } = record()
    const session = new AgentSession("s1", "claude", "/repo")
    session.push({ type: "error", message: "idle agent reaped" })
    session.busy = true
    session.push({ type: "turn_end", stopReason: "end_turn" })
    session.push({ type: "turn_end", stopReason: "cancelled" })
    session.push({ type: "error", message: "boom" })
    session.push({ type: "turn_end", stopReason: "error" })
    stop()
    expect(alerts.map(a => a.kind)).toEqual(["done", "error"])
  })

  it("alerts on a permission request only when a human has to answer", () => {
    const { alerts, stop } = record()
    const session = new AgentSession("s2", "claude", "/repo")
    void session.requestPermission({ toolCallId: "t1" }, options)
    session.autoApprove = true
    void session.requestPermission({ toolCallId: "t2" }, options)
    stop()
    expect(alerts.map(a => a.kind)).toEqual(["waiting"])
  })

  it("reports a subagent's request under its parent", () => {
    const { alerts, stop } = record()
    const child = new AgentSession("child", "claude", "/repo")
    child.parentId = "parent"
    void child.requestPermission({ toolCallId: "t1" }, options)
    stop()
    expect(alerts[0].sessionId).toBe("parent")
  })
})
