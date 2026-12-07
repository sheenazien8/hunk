import { createContext, useContext, type ReactNode } from "react"

export interface LineAskRequest {
  // What the user typed.
  text: string
  fullPath: string
  start: number
  end: number
  // The selected lines, exactly as the view shows them.
  code: string
}

type LineActions = { askAgent: (request: LineAskRequest) => void }

const LineActionsContext = createContext<LineActions>({ askAgent: () => {} })

export function useLineActions() {
  return useContext(LineActionsContext)
}

// Hands the viewer's line actions a way to reach the agent chat, without
// threading a callback through every view component.
export function LineActionsProvider({ askAgent, children }: LineActions & { children: ReactNode }) {
  return <LineActionsContext.Provider value={{ askAgent }}>{children}</LineActionsContext.Provider>
}
